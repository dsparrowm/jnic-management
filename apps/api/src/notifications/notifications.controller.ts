import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { AuthUser } from "../common/auth.types";
import { NotificationsService } from "./notifications.service";
import { PushNotificationsService } from "./push-notifications.service";

@Controller("notifications")
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(
    private readonly notificationsService: NotificationsService,
    private readonly pushService: PushNotificationsService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.notificationsService.listForUser(user.id);
  }

  @Post("devices")
  registerDevice(
    @CurrentUser() user: AuthUser,
    @Body() body: { token?: string; platform?: string },
  ) {
    const token = String(body.token ?? "").trim();
    if (!token) {
      throw new BadRequestException("Push token is required");
    }
    return this.pushService.registerDevice(
      user.id,
      token,
      String(body.platform ?? "unknown"),
    );
  }

  @Delete("devices/:token")
  unregisterDevice(@CurrentUser() user: AuthUser, @Param("token") token: string) {
    return this.pushService.unregisterDevice(user.id, token);
  }

  @Patch(":id/read")
  markRead(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.notificationsService.markRead(user.id, id);
  }
}
