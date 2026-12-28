import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Length, MaxLength } from 'class-validator';

import { UpdateAdminUserRolesDto } from './update-admin-user-roles.dto';

export class CreateAdminUserDto extends UpdateAdminUserRolesDto {
  @ApiProperty({ minLength: 10, maxLength: 32 })
  @IsString()
  @Length(10, 32)
  phone!: string;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  firstName?: string;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  lastName?: string;
}
