import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

type ExpoPushMessage = {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sound?: "default";
};

@Injectable()
export class PushNotificationsService {
  private readonly logger = new Logger(PushNotificationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async registerDevice(userId: string, token: string, platform: string) {
    return this.prisma.pushDevice.upsert({
      where: { token },
      create: { userId, token, platform },
      update: { userId, platform, disabledAt: null, lastSeenAt: new Date() },
    });
  }

  async unregisterDevice(userId: string, token: string) {
    await this.prisma.pushDevice.updateMany({
      where: { userId, token },
      data: { disabledAt: new Date() },
    });
    return { removed: true };
  }

  async sendToUsers(
    userIds: string[],
    title: string,
    body: string,
    data?: Record<string, unknown>,
  ): Promise<void> {
    const uniqueIds = [...new Set(userIds)];
    if (uniqueIds.length === 0) return;
    const devices = await this.prisma.pushDevice.findMany({
      where: { userId: { in: uniqueIds }, disabledAt: null },
      select: { token: true },
    });
    const messages: ExpoPushMessage[] = devices.map((device) => ({
      to: device.token,
      title,
      body,
      data,
      sound: "default",
    }));

    for (let index = 0; index < messages.length; index += 100) {
      const chunk = messages.slice(index, index + 100);
      try {
        const response = await fetch("https://exp.host/--/api/v2/push/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(chunk),
        });
        if (!response.ok) {
          this.logger.warn(`Expo push failed with HTTP ${response.status}`);
          continue;
        }
        const result = (await response.json()) as {
          data?: { status: string; details?: { error?: string } }[];
        };
        result.data?.forEach((ticket, ticketIndex) => {
          if (ticket.details?.error === "DeviceNotRegistered") {
            const token = chunk[ticketIndex]?.to;
            if (token) {
              void this.prisma.pushDevice.updateMany({
                where: { token },
                data: { disabledAt: new Date() },
              });
            }
          }
        });
      } catch (error) {
        this.logger.warn(
          `Expo push delivery failed: ${error instanceof Error ? error.message : "unknown error"}`,
        );
      }
    }
  }
}
