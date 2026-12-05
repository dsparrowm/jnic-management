import { Body, Controller, Get, Param, Post, Query, UseGuards } from "@nestjs/common";
import type { AuthUser } from "../common/auth.types";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { ReportingFollowupsService } from "./reporting-followups.service";
import {
  CloseReportingFollowupDto,
  EscalateReportingFollowupDto,
  ListReportingFollowupsDto,
} from "./dto/reporting-followups.dto";

@Controller("reporting-followups")
@UseGuards(JwtAuthGuard)
export class ReportingFollowupsController {
  constructor(private readonly followups: ReportingFollowupsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListReportingFollowupsDto) {
    return this.followups.list(user, query);
  }

  @Get(":id")
  get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.followups.get(user, id);
  }

  @Post(":id/acknowledge")
  acknowledge(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.followups.acknowledge(user, id);
  }

  @Post(":id/escalate")
  escalate(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: EscalateReportingFollowupDto,
  ) {
    return this.followups.escalate(user, id, dto.escalationNote);
  }

  @Post(":id/close")
  close(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: CloseReportingFollowupDto,
  ) {
    return this.followups.close(user, id, dto.closureNote);
  }
}
