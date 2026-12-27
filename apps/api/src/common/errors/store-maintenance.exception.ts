import { ServiceUnavailableException } from '@nestjs/common';

export class StoreMaintenanceException extends ServiceUnavailableException {
  constructor(
    message: string,
    readonly retryAt: string | null,
  ) {
    super(message);
  }
}
