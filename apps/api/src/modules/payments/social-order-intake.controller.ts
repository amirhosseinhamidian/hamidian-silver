import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
  ValidationPipe,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { MEDIA_UPLOAD_LIMIT_BYTES } from '../../config/media-storage';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import { CatalogMediaService } from '../catalog/catalog-media.service';
import { UploadMediaDto } from '../catalog/dto/upload-media.dto';
import type { CatalogUploadFile } from '../catalog/local-media-storage.service';
import { socialOrderValidationErrors } from '../orders/social-order-fields';
import {
  SocialOrderDiscountResultDto,
  UpdateSocialOrderDiscountDto,
} from '../orders/dto/social-order.dto';
import {
  SocialCatalogQueryDto,
  SocialIntakeMultipartDto,
  SocialOrderIntakeDto,
  SocialOrderIntakeResultDto,
} from './dto/social-order-intake.dto';
import type { PaymentReceiptUpload } from './payments.service';
import { SocialOrderIntakeService } from './social-order-intake.service';

const validateInput = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
  exceptionFactory: socialOrderValidationErrors,
});

@Controller('orders/social')
@RequirePermissions(PERMISSION_CODES.ORDERS_SOCIAL_WRITE)
export class SocialOrderIntakeController {
  constructor(
    private readonly intake: SocialOrderIntakeService,
    private readonly media: CatalogMediaService,
  ) {}

  @Patch(':orderId/discount')
  @RequirePermissions(
    PERMISSION_CODES.ORDERS_SOCIAL_WRITE,
    PERMISSION_CODES.ORDERS_STATUS_WRITE,
    PERMISSION_CODES.FINANCE_READ,
  )
  @ApiOkResponse({ type: SocialOrderDiscountResultDto })
  updateDiscount(
    @Param('orderId', new ParseUUIDPipe({ version: '4' })) orderId: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() dto: UpdateSocialOrderDiscountDto,
  ) {
    return this.intake.updateDiscount(orderId, principal.userId, dto);
  }

  @Get('options')
  @Header('Cache-Control', 'private, no-store')
  options() {
    return this.intake.options();
  }

  @Get('catalog')
  @Header('Cache-Control', 'private, no-store')
  catalog(@Query() { q }: SocialCatalogQueryDto) {
    return this.intake.catalog(q);
  }

  @Post('images')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MEDIA_UPLOAD_LIMIT_BYTES, files: 1 } }),
  )
  @ApiConsumes('multipart/form-data')
  async uploadImage(
    @UploadedFile() file: CatalogUploadFile | undefined,
    @Body() dto: UploadMediaDto,
  ) {
    const { id } = await this.media.upload(file, dto);
    return { id };
  }

  @Post('intake')
  @Header('Cache-Control', 'private, no-store')
  @UseInterceptors(
    FileInterceptor('receipt', {
      limits: { fileSize: 10 * 1024 * 1024, fieldSize: 128 * 1024, fields: 1, files: 1 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['input', 'receipt'],
      properties: {
        input: {
          type: 'string',
          description: 'JSON with order, receipt, and optional duplicateReason',
        },
        receipt: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiCreatedResponse({ type: SocialOrderIntakeResultDto })
  async create(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: SocialIntakeMultipartDto,
    @UploadedFile() file?: PaymentReceiptUpload,
  ): Promise<SocialOrderIntakeResultDto> {
    let raw: unknown;
    try {
      raw = JSON.parse(body.input);
    } catch {
      throw new BadRequestException('اطلاعات ثبت سفارش معتبر نیست.');
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new BadRequestException('اطلاعات ثبت سفارش معتبر نیست.');
    }
    const input: SocialOrderIntakeDto = await validateInput.transform(raw, {
      type: 'body',
      metatype: SocialOrderIntakeDto,
    });
    const canConfirm = principal.permissionCodes.includes(PERMISSION_CODES.ORDERS_STATUS_WRITE);
    if (!principal.permissionCodes.includes(PERMISSION_CODES.FINANCE_ACCOUNTS_SELECT)) {
      throw new ForbiddenException('انتخاب حساب مقصد به مجوز دسترسی به حساب‌های مالی نیاز دارد.');
    }
    if (!canConfirm) {
      throw new ForbiddenException(
        'ثبت سفارش سوشال با پرداخت به مجوز تغییر وضعیت سفارش نیاز دارد.',
      );
    }
    return this.intake.create(input, principal.userId, file);
  }
}
