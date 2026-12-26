import { IsString, IsUUID, Length, Matches } from 'class-validator';

export class SubmitCardToCardReceiptDto {
  @IsString()
  @Length(8, 120)
  @Matches(/^[A-Za-z0-9._:-]+$/)
  idempotencyKey!: string;
}

export class SubmitSupplementalReceiptDto extends SubmitCardToCardReceiptDto {
  @IsUUID('4')
  accountId!: string;

  @Matches(/^[1-9]\d{0,9}$/)
  amountToman!: string;
}
