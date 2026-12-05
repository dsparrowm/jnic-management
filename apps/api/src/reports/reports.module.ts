import { Module } from "@nestjs/common";
import { EmailModule } from "../email/email.module";
import { EscalationsModule } from "../escalations/escalations.module";
import { ReportsController } from "./reports.controller";
import { ReportsService } from "./reports.service";

@Module({
  imports: [EmailModule, EscalationsModule],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
