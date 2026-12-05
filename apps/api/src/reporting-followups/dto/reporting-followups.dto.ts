import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";

export class ListReportingFollowupsDto {
  @IsOptional()
  @IsIn(["DUE", "LATE", "ESCALATED", "ACKNOWLEDGED", "CLOSED"])
  status?: "DUE" | "LATE" | "ESCALATED" | "ACKNOWLEDGED" | "CLOSED";
}

export class EscalateReportingFollowupDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  escalationNote?: string;
}

export class CloseReportingFollowupDto {
  @IsString()
  @MaxLength(2000)
  closureNote!: string;
}
