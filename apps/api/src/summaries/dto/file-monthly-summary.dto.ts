import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";

export class FileMonthlySummaryDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(9999)
  newChurches?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(9999)
  newMembers?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  outreachNote?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(9999)
  pastorTransfers?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(9999)
  pastorVacancies?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  personnelNote?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(9999)
  welfareCasesOpen?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(9999)
  welfareCasesResolved?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  welfareNote?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  challengesNote?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  supportRequestNote?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  sensitiveNote?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  plansNote?: string;
}
