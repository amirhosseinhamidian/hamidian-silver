import type { ValidationError } from 'class-validator';
import { DetailedBadRequest } from '../../common/errors/detailed-bad-request';

export function socialOrderFieldErrors(fields: Record<string, string>) {
  return new DetailedBadRequest('فیلدهای مشخص‌شده در فرم سفارش را بررسی کنید.', { fields });
}

export function socialOrderValidationErrors(errors: ValidationError[]) {
  const fields: Record<string, string> = {};
  function visit(entries: ValidationError[], parent: string) {
    for (const error of entries) {
      const field = parent ? `${parent}.${error.property}` : error.property;
      if (error.constraints) {
        const constraints = Object.keys(error.constraints);
        fields[field] =
          constraints.includes('matches') && field.endsWith('.postalCode')
            ? 'کد پستی باید ده رقم باشد.'
            : constraints.includes('isDefined') || constraints.includes('arrayNotEmpty')
              ? 'وارد کردن این فیلد لازم است.'
              : 'مقدار این فیلد معتبر نیست.';
      }
      if (error.children?.length) visit(error.children, field);
    }
  }
  visit(errors, '');
  return socialOrderFieldErrors(fields);
}
