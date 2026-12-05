import { Module } from "@nestjs/common";
import { ReportingFollowupsModule } from "../reporting-followups/reporting-followups.module";
import { RemindersService } from "./reminders.service";

@Module({
  imports: [ReportingFollowupsModule],
  providers: [RemindersService],
})
export class RemindersModule {}
