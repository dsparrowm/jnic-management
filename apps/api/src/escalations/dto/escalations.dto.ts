import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";

export class ListEscalationsDto {
  @IsOptional()
  @IsIn(["OPEN", "ACKNOWLEDGED", "ESCALATED", "RESOLVED", "CLOSED"])
  status?: "OPEN" | "ACKNOWLEDGED" | "ESCALATED" | "RESOLVED" | "CLOSED";
}

export class ResolveEscalationDto {
  @IsString()
  @MaxLength(2000)
  resolutionNote!: string;
}

export class CloseEscalationDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  closureNote?: string;
}

export class EscalateEscalationDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  escalationNote?: string;
}
