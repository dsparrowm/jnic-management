import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { CouncilActionStatus, Prisma, Role as DbRole } from "@repo/database";
import { Role } from "@repo/types";
import type { AuthUser } from "../common/auth.types";
import { regionalSeatId } from "../common/scope-seats";
import { PrismaService } from "../prisma/prisma.service";
import type { CreateCouncilActionDto, UpdateCouncilActionDto, UpsertCouncilMinutesDto } from "./dto/council.dto";

const actionInclude = {
  owner: { select: { id: true, name: true, role: true } },
  createdBy: { select: { id: true, name: true } },
  completedBy: { select: { id: true, name: true } },
} satisfies Prisma.CouncilActionInclude;

type ActionRow = Prisma.CouncilActionGetPayload<{ include: typeof actionInclude }>;

@Injectable()
export class CouncilService {
  constructor(private readonly prisma: PrismaService) {}

  canView(user: AuthUser): boolean {
    return (
      user.role === Role.SENIOR_PASTOR ||
      user.role === Role.RESIDENT_PASTOR ||
      Boolean(regionalSeatId(user)) ||
      user.directorate?.office === "DIRECTOR"
    );
  }

  async canManage(user: AuthUser): Promise<boolean> {
    if (user.role === Role.SENIOR_PASTOR || user.role === Role.RESIDENT_PASTOR) return true;
    const seat = await this.prisma.directorateAssignment.findFirst({
      where: {
        userId: user.id,
        isActive: true,
        office: { in: ["DIRECTOR", "SECRETARY"] },
        directorate: { key: "administration" },
      },
      select: { id: true },
    });
    return Boolean(seat);
  }

  private assertView(user: AuthUser) {
    if (!this.canView(user)) throw new ForbiddenException("Insufficient council permissions");
  }

  private async assertManage(user: AuthUser) {
    if (!(await this.canManage(user))) {
      throw new ForbiddenException("Only HQ or the Administration secretariat can record council business");
    }
  }

  private validateQuarter(quarter: number) {
    if (quarter < 1 || quarter > 4) throw new BadRequestException("Quarter must be 1–4");
  }

  private mapAction(row: ActionRow, user: AuthUser, canManage: boolean) {
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      details: row.details,
      owner: row.owner,
      dueDate: row.dueDate.toISOString(),
      status: row.status,
      completionNote: row.completionNote,
      completedByName: row.completedBy?.name ?? null,
      completedAt: row.completedAt?.toISOString() ?? null,
      createdByName: row.createdBy.name,
      createdAt: row.createdAt.toISOString(),
      canUpdate: canManage || row.ownerId === user.id,
    };
  }

  async get(user: AuthUser, quarter: number, year: number) {
    this.assertView(user);
    this.validateQuarter(quarter);
    const [meeting, manage] = await Promise.all([
      this.prisma.councilMeeting.findUnique({
        where: { quarter_year: { quarter, year } },
        include: {
          createdBy: { select: { id: true, name: true } },
          actions: { include: actionInclude, orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }] },
        },
      }),
      this.canManage(user),
    ]);
    return {
      quarter,
      year,
      canManage: manage,
      meeting: meeting
        ? {
            id: meeting.id,
            minutes: meeting.minutes,
            createdByName: meeting.createdBy.name,
            updatedAt: meeting.updatedAt.toISOString(),
          }
        : null,
      actions: (meeting?.actions ?? [])
        .sort((a, b) => {
          const rank = (status: CouncilActionStatus) =>
            status === CouncilActionStatus.COMPLETED ? 2 : status === CouncilActionStatus.IN_PROGRESS ? 1 : 0;
          return rank(a.status) - rank(b.status) || a.dueDate.getTime() - b.dueDate.getTime();
        })
        .map((row) => this.mapAction(row, user, manage)),
    };
  }

  private async ensureMeeting(quarter: number, year: number, userId: string) {
    this.validateQuarter(quarter);
    return this.prisma.councilMeeting.upsert({
      where: { quarter_year: { quarter, year } },
      update: {},
      create: { quarter, year, createdById: userId },
    });
  }

  async upsertMinutes(user: AuthUser, dto: UpsertCouncilMinutesDto) {
    await this.assertManage(user);
    const meeting = await this.ensureMeeting(dto.quarter, dto.year, user.id);
    await this.prisma.councilMeeting.update({
      where: { id: meeting.id },
      data: { minutes: dto.minutes.trim() || null },
    });
    return this.get(user, dto.quarter, dto.year);
  }

  async createAction(user: AuthUser, dto: CreateCouncilActionDto) {
    await this.assertManage(user);
    const meeting = await this.ensureMeeting(dto.quarter, dto.year, user.id);
    const owner = await this.prisma.user.findFirst({
      where: { id: dto.ownerId, status: "ACTIVE" },
      select: { id: true },
    });
    if (!owner) throw new BadRequestException("Choose an active council action owner");
    const dueDate = new Date(dto.dueDate);
    if (Number.isNaN(dueDate.getTime())) throw new BadRequestException("Choose a valid deadline");
    await this.prisma.councilAction.create({
      data: {
        meetingId: meeting.id,
        kind: dto.kind,
        title: dto.title.trim(),
        details: dto.details?.trim() || null,
        ownerId: dto.ownerId,
        dueDate,
        createdById: user.id,
      },
    });
    return this.get(user, dto.quarter, dto.year);
  }

  async updateAction(user: AuthUser, id: string, dto: UpdateCouncilActionDto) {
    const row = await this.prisma.councilAction.findUnique({
      where: { id },
      include: { meeting: true },
    });
    if (!row) throw new NotFoundException("Council action not found");
    const manage = await this.canManage(user);
    const isOwner = row.ownerId === user.id;
    if (!manage && !isOwner) throw new ForbiddenException("Only the owner or council secretariat can update this action");

    const ownerOnlyStatusChange = !manage && isOwner;
    if (ownerOnlyStatusChange && (dto.kind || dto.title || dto.details !== undefined || dto.ownerId || dto.dueDate)) {
      throw new ForbiddenException("Only the council secretariat can edit action details");
    }
    if (dto.status === CouncilActionStatus.COMPLETED && !dto.completionNote?.trim() && !row.completionNote?.trim()) {
      throw new BadRequestException("Completion note is required");
    }
    if (dto.ownerId) {
      const owner = await this.prisma.user.findFirst({ where: { id: dto.ownerId, status: "ACTIVE" }, select: { id: true } });
      if (!owner) throw new BadRequestException("Choose an active council action owner");
    }

    const completing = dto.status === CouncilActionStatus.COMPLETED && row.status !== CouncilActionStatus.COMPLETED;
    const reopening = dto.status && dto.status !== CouncilActionStatus.COMPLETED && row.status === CouncilActionStatus.COMPLETED;
    if (reopening && !manage) throw new ForbiddenException("Only the council secretariat can reopen a completed action");

    await this.prisma.councilAction.update({
      where: { id },
      data: {
        ...(manage && dto.kind ? { kind: dto.kind } : {}),
        ...(manage && dto.title ? { title: dto.title.trim() } : {}),
        ...(manage && dto.details !== undefined ? { details: dto.details.trim() || null } : {}),
        ...(manage && dto.ownerId ? { ownerId: dto.ownerId } : {}),
        ...(manage && dto.dueDate ? { dueDate: new Date(dto.dueDate) } : {}),
        ...(dto.status ? { status: dto.status as CouncilActionStatus } : {}),
        ...(dto.completionNote !== undefined ? { completionNote: dto.completionNote.trim() || null } : {}),
        ...(completing ? { completedById: user.id, completedAt: new Date() } : {}),
        ...(reopening ? { completedById: null, completedAt: null } : {}),
      },
    });
    return this.get(user, row.meeting.quarter, row.meeting.year);
  }

  async listOwners(user: AuthUser) {
    this.assertView(user);
    const users = await this.prisma.user.findMany({
      where: {
        status: "ACTIVE",
        OR: [
          { role: { in: [DbRole.SENIOR_PASTOR, DbRole.RESIDENT_PASTOR, DbRole.REGIONAL_PASTOR] } },
          { directorateAssignment: { isActive: true, office: "DIRECTOR" } },
        ],
      },
      select: {
        id: true,
        name: true,
        role: true,
        directorateAssignment: { select: { office: true, directorate: { select: { name: true } } } },
      },
      orderBy: { name: "asc" },
    });
    return {
      items: users.map((userRow) => ({
        id: userRow.id,
        name: userRow.name,
        role: userRow.role,
        office: userRow.directorateAssignment?.office ?? null,
        directorateName: userRow.directorateAssignment?.directorate.name ?? null,
      })),
    };
  }
}
