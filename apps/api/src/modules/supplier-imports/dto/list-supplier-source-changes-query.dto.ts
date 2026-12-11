import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

export class ListSupplierSourceChangesQueryDto {
  @IsOptional()
  @IsIn(['ACTIVE', 'HISTORY'])
  view?: 'ACTIVE' | 'HISTORY';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 20;
}
