import { Body, Controller, Get, Param, Patch, Post, Put, Query, UseGuards } from "@nestjs/common";
import type { AuthUser } from "../common/auth.types";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { CouncilService } from "./council.service";
import { CouncilQueryDto, CreateCouncilActionDto, UpdateCouncilActionDto, UpsertCouncilMinutesDto } from "./dto/council.dto";

@Controller("council")
@UseGuards(JwtAuthGuard)
export class CouncilController {
  constructor(private readonly council: CouncilService) {}

  @Get()
  get(@CurrentUser() user: AuthUser, @Query() query: CouncilQueryDto) {
    return this.council.get(user, query.quarter, query.year);
  }

  @Get("owners")
  owners(@CurrentUser() user: AuthUser) {
    return this.council.listOwners(user);
  }

  @Put("minutes")
  minutes(@CurrentUser() user: AuthUser, @Body() dto: UpsertCouncilMinutesDto) {
    return this.council.upsertMinutes(user, dto);
  }

  @Post("actions")
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateCouncilActionDto) {
    return this.council.createAction(user, dto);
  }

  @Patch("actions/:id")
  update(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: UpdateCouncilActionDto) {
    return this.council.updateAction(user, id, dto);
  }
}
