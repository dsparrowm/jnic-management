import { Body, Controller, Get, Param, Post, Query, UseGuards } from "@nestjs/common";
import type { AuthUser } from "../common/auth.types";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { EscalationsService } from "./escalations.service";
import {
  CloseEscalationDto,
  EscalateEscalationDto,
  ListEscalationsDto,
  ResolveEscalationDto,
} from "./dto/escalations.dto";

@Controller("escalations")
@UseGuards(JwtAuthGuard)
export class EscalationsController {
  constructor(private readonly escalationsService: EscalationsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListEscalationsDto) {
    return this.escalationsService.list(user, query);
  }

  @Get(":id")
  get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.escalationsService.get(user, id);
  }

  @Post(":id/acknowledge")
  acknowledge(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.escalationsService.acknowledge(user, id);
  }

  @Post(":id/resolve")
  resolve(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: ResolveEscalationDto,
  ) {
    return this.escalationsService.resolve(user, id, dto.resolutionNote);
  }

  @Post(":id/close")
  close(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: CloseEscalationDto,
  ) {
    return this.escalationsService.close(user, id, dto.closureNote);
  }

  @Post(":id/escalate")
  escalate(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: EscalateEscalationDto,
  ) {
    return this.escalationsService.escalate(user, id, dto.escalationNote);
  }
}
