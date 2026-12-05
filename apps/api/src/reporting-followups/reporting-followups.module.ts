import { Module } from "@nestjs/common";
import { ReportingFollowupsController } from "./reporting-followups.controller";
import { ReportingFollowupsService } from "./reporting-followups.service";

@Module({
  controllers: [ReportingFollowupsController],
  providers: [ReportingFollowupsService],
  exports: [ReportingFollowupsService],
})
export class ReportingFollowupsModule {}
