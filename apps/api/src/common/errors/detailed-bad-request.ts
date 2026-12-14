import { BadRequestException } from '@nestjs/common';

export class DetailedBadRequest extends BadRequestException {
  constructor(
    message: string,
    readonly details: object,
  ) {
    super(message);
  }
}
