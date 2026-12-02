import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { User } from "@repo/database";
import * as bcrypt from "bcrypt";
import { randomBytes } from "crypto";
import { hashToken } from "../common/hash-token";
import { PrismaService } from "../prisma/prisma.service";
import { EmailService } from "../email/email.service";
import { getWebAppUrl } from "../common/web-origin";
import { AuthResponse, AuthUser, TokenPair } from "../common/auth.types";
import { toAuthUser } from "../common/user.mapper";
import {
  hrAccessFlags,
  isHrPersonnel,
} from "../common/guards/hr-personnel.guard";

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly emailService: EmailService,
  ) {}

  async login(email: string, password: string): Promise<AuthResponse> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user?.passwordHash) {
      throw new Error("INVALID_CREDENTIALS");
    }
    if (user.status === "DEACTIVATED") {
      throw new Error("ACCOUNT_DEACTIVATED");
    }
    if (user.status === "PENDING") {
      throw new Error("ACCOUNT_PENDING");
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      throw new Error("INVALID_CREDENTIALS");
    }

    return this.issueTokens(user);
  }

  async refresh(refreshToken: string): Promise<AuthResponse> {
    const tokenHash = hashToken(refreshToken);
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!stored || stored.expiresAt < new Date()) {
      if (stored) {
        await this.prisma.refreshToken.delete({ where: { id: stored.id } });
      }
      throw new Error("INVALID_REFRESH");
    }

    if (stored.user.status === "DEACTIVATED") {
      throw new Error("ACCOUNT_DEACTIVATED");
    }

    await this.prisma.refreshToken.delete({ where: { id: stored.id } });
    return this.issueTokens(stored.user);
  }

  async forgotPassword(email: string): Promise<{ accepted: true }> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.status === "DEACTIVATED") {
      return { accepted: true };
    }

    const token = randomBytes(32).toString("hex");
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        onboardingToken: hashToken(token),
        onboardingTokenExpiry: new Date(Date.now() + 2 * 60 * 60 * 1000),
      },
    });

    const link = `${getWebAppUrl()}/reset-password/${encodeURIComponent(token)}`;
    await this.emailService.sendPasswordResetEmail(user.email, user.name, link);
    return { accepted: true };
  }

  async logout(refreshToken: string): Promise<void> {
    const tokenHash = hashToken(refreshToken);
    await this.prisma.refreshToken.deleteMany({ where: { tokenHash } });
  }

  async issueTokens(user: User): Promise<AuthResponse> {
    const withOrg = await this.prisma.user.findUnique({
      where: { id: user.id },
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
    const authUser: AuthUser = {
      ...toAuthUser(withOrg ?? user),
      hrPersonnel: await isHrPersonnel(this.prisma, user.id),
      hrAccess: await hrAccessFlags(this.prisma, user.id),
    };
    const accessToken = await this.jwtService.signAsync(
      { sub: user.id, email: user.email, role: user.role },
      {
        secret: this.config.getOrThrow<string>("JWT_ACCESS_SECRET"),
        expiresIn: this.config.get(
          "JWT_ACCESS_EXPIRY",
          "1h",
        ) as `${number}${"s" | "m" | "h" | "d"}`,
      },
    );

    const refreshToken = randomBytes(48).toString("hex");
    const refreshExpiry = this.parseExpiry(
      this.config.get<string>("JWT_REFRESH_EXPIRY", "90d"),
    );

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(refreshToken),
        expiresAt: refreshExpiry,
      },
    });

    return { accessToken, refreshToken, user: authUser };
  }

  private parseExpiry(value: string): Date {
    const match = /^(\d+)([smhd])$/.exec(value);
    if (!match) {
      return new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
    }
    const amount = Number(match[1]);
    const unit = match[2];
    const multipliers: Record<string, number> = {
      s: 1000,
      m: 60 * 1000,
      h: 60 * 60 * 1000,
      d: 24 * 60 * 60 * 1000,
    };
    return new Date(Date.now() + amount * multipliers[unit]!);
  }
}
