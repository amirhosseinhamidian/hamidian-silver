import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length, Matches, ValidateIf } from 'class-validator';

const personName = /^(?=.*\p{L})(?:[\p{L}\p{M}\p{Zs}\p{Pd}.'’]|\u200c|\u200d)+$/u;

export class UpdateAdminUserProfileDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 100 })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().normalize('NFC') : value))
  @IsString()
  @Length(1, 100)
  @Matches(personName)
  firstName?: string;

  @ApiPropertyOptional({ minLength: 1, maxLength: 100 })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().normalize('NFC') : value))
  @IsString()
  @Length(1, 100)
  @Matches(personName)
  lastName?: string;
}
