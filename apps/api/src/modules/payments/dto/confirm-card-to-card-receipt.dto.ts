import { IsISO8601, IsInt, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';

export class ConfirmCardToCardReceiptDto {
  @IsUUID()
  accountId!: string;

  @IsString()
  @Length(4, 120)
  bankReference!: string;

  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  amountToman!: number;

  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(/T\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/)
  receivedAt!: string;
}
