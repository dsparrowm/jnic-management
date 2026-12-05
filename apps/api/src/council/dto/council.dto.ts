import { Type } from "class-transformer";
import { IsDateString, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";

export class CouncilQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(4)
  quarter!: number;

  @Type(() => Number)
  @IsInt()
  @Min(2000)
  year!: number;
}

export class UpsertCouncilMinutesDto extends CouncilQueryDto {
  @IsString()
  @MaxLength(20000)
  minutes!: string;
}

export class CreateCouncilActionDto extends CouncilQueryDto {
  @IsIn(["DECISION", "RESOLUTION", "FOLLOW_UP"])
  kind!: "DECISION" | "RESOLUTION" | "FOLLOW_UP";

  @IsString()
  @MaxLength(180)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  details?: string;

  @IsString()
  ownerId!: string;

  @IsDateString()
  dueDate!: string;
}

export class UpdateCouncilActionDto {
  @IsOptional()
  @IsIn(["DECISION", "RESOLUTION", "FOLLOW_UP"])
  kind?: "DECISION" | "RESOLUTION" | "FOLLOW_UP";

  @IsOptional()
  @IsString()
  @MaxLength(180)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  details?: string;

  @IsOptional()
  @IsString()
  ownerId?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsIn(["OPEN", "IN_PROGRESS", "COMPLETED"])
  status?: "OPEN" | "IN_PROGRESS" | "COMPLETED";

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  completionNote?: string;
}
