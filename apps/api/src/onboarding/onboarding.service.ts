import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { User, UserStatus } from "@repo/database";
import { ONBOARDABLE_ROLES } from "@repo/types";
import * as bcrypt from "bcrypt";
import { randomBytes } from "crypto";
import { AuthService } from "../auth/auth.service";
import { hashToken } from "../common/hash-token";
import { sanitizeOnboardingToken } from "../common/onboarding-token";
import { sanitizeUser } from "../common/user.mapper";
import { EmailService } from "../email/email.service";
import { getWebAppUrl } from "../common/web-origin";
import { resolveAndValidateOrgAssignment } from "../common/org-assignment";
import { PrismaService } from "../prisma/prisma.service";
import { CompleteOnboardingDto, CreateOnboardingUserDto } from "./dto/onboarding.dto";

const ONBOARDING_HOURS = 48;

@Injectable()
export class OnboardingService {
  private readonly logger = new Logger(OnboardingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
    private readonly authService: AuthService,
  ) {}

  async createUser(adminId: string, dto: CreateOnboardingUserDto) {
    if (!ONBOARDABLE_ROLES.includes(dto.role)) {
      throw new BadRequestException("Invalid role");
    }

    const existing = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (existing) {
      throw new ConflictException("Email already in use");
    }

    const org = await resolveAndValidateOrgAssignment(this.prisma, dto.role, {
      regionId: dto.regionId,
      stateId: dto.stateId,
      zoneId: dto.zoneId,
      districtId: dto.districtId,
      branchId: dto.branchId,
    });

    let deskId: string | null = null;
    if (dto.directorateId) {
      const directorate = await this.prisma.directorate.findUnique({
        where: { id: dto.directorateId },
      });
      if (!directorate) {
        throw new BadRequestException("Directorate not found");
      }
      if (dto.deskId) {
        const desk = await this.prisma.desk.findUnique({ where: { id: dto.deskId } });
        if (!desk || desk.directorateId !== directorate.id) {
          throw new BadRequestException("Desk is not in the selected directorate");
        }
        deskId = desk.id;
      }
    } else if (dto.deskId) {
      throw new BadRequestException("Directorate is required when a desk is assigned");
    }

    if (dto.serviceUnitId) {
      const unit = await this.prisma.serviceUnit.findUnique({
        where: { id: dto.serviceUnitId },
        include: {
          unitType: true,
          branch: { include: { zone: true, district: true, state: true } },
        },
      });
      if (!unit) {
        throw new BadRequestException("Service unit not found");
      }
      if (dto.directorateId && unit.unitType.directorateId !== dto.directorateId) {
        throw new BadRequestException(
          "Service unit does not belong to the selected directorate",
        );
      }
      if (dto.branchId && unit.branchId !== org.branchId) {
        throw new BadRequestException("Service unit is not in the selected branch");
      }
      if (!org.branchId) {
        // Pin the member's whole chain to the unit's branch.
        org.branchId = unit.branchId;
        org.districtId = unit.branch.districtId;
        org.zoneId = unit.branch.district?.zoneId ?? unit.branch.zoneId;
        org.stateId = unit.branch.stateId;
        org.regionId = unit.branch.state?.regionId ?? null;
      }
    }

    const token = randomBytes(32).toString("hex");
    const expiry = new Date(Date.now() + ONBOARDING_HOURS * 60 * 60 * 1000);

    const user = await this.prisma.user.create({
      data: {
        name: dto.name,
        email: dto.email,
        phone: dto.phone,
        role: dto.role,
        title: dto.title ?? null,
        status: UserStatus.PENDING,
        regionId: org.regionId,
        stateId: org.stateId,
        zoneId: org.zoneId,
        districtId: org.districtId,
        branchId: org.branchId,
        onboardingToken: hashToken(token),
        onboardingTokenExpiry: expiry,
        createdById: adminId,
        ...(dto.directorateId
          ? {
              directorateAssignment: {
                create: {
                  directorateId: dto.directorateId,
                  deskId,
                  office: dto.office ?? "MEMBER",
                },
              },
            }
          : {}),
      },
      include: {
        region: true,
        state: true,
        zone: true,
        district: true,
        branch: true,
        directorateAssignment: {
          include: {
            directorate: { select: { name: true } },
            desk: { select: { name: true } },
          },
        },
      },
    });

    if (dto.serviceUnitId) {
      await this.prisma.serviceUnit.update({
        where: { id: dto.serviceUnitId },
        data: { coordinatorId: user.id },
      });
    }

    await this.sendOnboardingEmail(user, token);
    return sanitizeUser(user);
  }

  async resend(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException("User not found");
    }
    if (user.status !== UserStatus.PENDING) {
      throw new BadRequestException("User is not pending onboarding");
    }

    const token = randomBytes(32).toString("hex");
    const expiry = new Date(Date.now() + ONBOARDING_HOURS * 60 * 60 * 1000);

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { onboardingToken: hashToken(token), onboardingTokenExpiry: expiry },
    });

    await this.sendOnboardingEmail(updated, token);
    return sanitizeUser(updated);
  }

  async validateToken(token: string) {
    const user = await this.findByToken(token);
    return {
      valid: true,
      email: user.email,
      name: user.name,
      expiresAt: user.onboardingTokenExpiry,
    };
  }

  async complete(dto: CompleteOnboardingDto) {
    const user = await this.findByToken(dto.token);
    const passwordHash = await bcrypt.hash(dto.password, 12);

    const activated = await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        status: UserStatus.ACTIVE,
        onboardingToken: null,
        onboardingTokenExpiry: null,
      },
    });
    await this.prisma.refreshToken.deleteMany({ where: { userId: user.id } });

    return this.authService.issueTokens(activated);
  }

  private async findByToken(token: string): Promise<User> {
    const normalized = sanitizeOnboardingToken(token);
    if (!normalized) {
      throw new NotFoundException("Invalid onboarding link");
    }

    const hashed = hashToken(normalized);
    const user =
      (await this.prisma.user.findUnique({ where: { onboardingToken: hashed } })) ??
      (await this.prisma.user.findUnique({ where: { onboardingToken: normalized } }));

    if (!user || !user.onboardingTokenExpiry) {
      throw new NotFoundException("Invalid onboarding link");
    }
    if (user.onboardingTokenExpiry < new Date()) {
      throw new BadRequestException("Onboarding link has expired");
    }
    return user;
  }

  private async sendOnboardingEmail(user: User, token: string) {
    const webOrigin = getWebAppUrl();
    const link = `${webOrigin}/onboard/${encodeURIComponent(token)}`;
    this.logger.log(`Sending onboarding invite to ${user.email} (link base: ${webOrigin})`);
    await this.emailService.sendOnboardingEmail(user.email, user.name, link);
  }
}
