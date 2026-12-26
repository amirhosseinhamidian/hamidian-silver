import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsISO8601,
  IsString,
  IsUUID,
  Length,
  Matches,
} from 'class-validator';

const wholeToman = /^(0|[1-9]\d{0,18})$/;

export class RecordPaymentGatewaySettlementDto {
  @IsString()
  @Length(1, 64)
  provider!: string;

  @IsString()
  @Length(1, 160)
  reference!: string;

  @IsUUID()
  bankAccountId!: string;

  @IsString()
  @Length(4, 120)
  bankReference!: string;

  @Matches(wholeToman)
  grossToman!: string;

  @Matches(wholeToman)
  netToman!: string;

  @Matches(wholeToman)
  feeToman!: string;

  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(/T\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/)
  settledAt!: string;

  @IsString()
  @Length(1, 160)
  evidenceRef!: string;

  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(250)
  @IsUUID(undefined, { each: true })
  attemptIds!: string[];
}

export class PaymentGatewaySettlementDto {
  id!: string;
  provider!: string;
  reference!: string;
  bankAccountId!: string;
  grossToman!: string;
  netToman!: string;
  feeToman!: string;
  priorFeeToman!: string;
  settledAt!: Date;

  @ApiProperty({ type: [String], format: 'uuid' })
  attemptIds!: string[];
}

export class PaymentReceiptBankOptionDto {
  id!: string;
  label!: string;
}

export class UnsettledPaymentReceiptQueryDto {
  @IsString()
  @Length(1, 64)
  provider!: string;
}

export class UnsettledPaymentReceiptDto {
  attemptId!: string;
  reference!: string;
  orderNumber!: string;
  effectiveAt!: Date;
  amountToman!: number;

  @ApiProperty({ type: Number, nullable: true })
  feeToman!: number | null;
}

export class UnsettledPaymentReceiptsDto {
  @ApiProperty({ type: [UnsettledPaymentReceiptDto] })
  items!: UnsettledPaymentReceiptDto[];
  hasMore!: boolean;
}
