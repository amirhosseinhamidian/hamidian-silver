import { Reflector } from '@nestjs/core';

export const TransactionalAudit = Reflector.createDecorator<boolean>();
