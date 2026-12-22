import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import { Request, Response } from 'express';
import { Prisma } from '../generated/prisma/client';
import { DomainException } from './errors/domain-exception';
import { DetailedBadRequest } from './errors/detailed-bad-request';
import { ErrorCode } from './errors/error-codes';

type ApiErrorResponse = {
  success: false;
  error: {
    code: string;
    message: string;
    details?: object;
  };
  meta: {
    timestamp: string;
    path: string;
    requestId: string;
  };
};

function resolveErrorCode(status: number): string {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
      return 'BAD_REQUEST';

    case HttpStatus.UNAUTHORIZED:
      return 'UNAUTHORIZED';

    case HttpStatus.FORBIDDEN:
      return 'FORBIDDEN';

    case HttpStatus.NOT_FOUND:
      return 'NOT_FOUND';

    default:
      return ErrorCode.INTERNAL_ERROR;
  }
}

function isClosedFinancePeriod(exception: unknown) {
  if (!(exception instanceof Prisma.PrismaClientKnownRequestError)) return false;
  const driver = exception.meta?.driverAdapterError as
    { cause?: { originalCode?: string; originalMessage?: string } } | undefined;
  return (
    driver?.cause?.originalCode === '23514' &&
    driver.cause.originalMessage === 'The accounting period is closed.'
  );
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();

    const response = ctx.getResponse<Response>();

    const request = ctx.getRequest<Request>();

    const isDomainException = exception instanceof DomainException;
    const closedPeriod = isClosedFinancePeriod(exception);

    const status =
      isDomainException || closedPeriod
        ? HttpStatus.CONFLICT
        : exception instanceof HttpException
          ? exception.getStatus()
          : HttpStatus.INTERNAL_SERVER_ERROR;

    const payload: ApiErrorResponse = {
      success: false,

      error: {
        ...(exception instanceof DetailedBadRequest ? { details: exception.details } : {}),
        code:
          exception instanceof DomainException
            ? exception.code
            : closedPeriod
              ? 'FINANCE_PERIOD_CLOSED'
              : resolveErrorCode(status),

        message:
          exception instanceof DomainException
            ? exception.message
            : closedPeriod
              ? 'دورهٔ حسابداری بسته است. بازگشایی مجاز یا تعدیل در دورهٔ باز لازم است.'
              : exception instanceof HttpException && status < HttpStatus.INTERNAL_SERVER_ERROR
                ? this.extractMessage(exception)
                : 'Internal server error',
      },

      meta: {
        timestamp: new Date().toISOString(),

        path: request.url,

        requestId: request.headers['x-request-id']?.toString() ?? 'unknown',
      },
    };

    response.status(status).json(payload);
  }

  private extractMessage(exception: HttpException): string {
    const body = exception.getResponse();

    if (typeof body === 'string') {
      return body;
    }

    if (typeof body === 'object' && body !== null && 'message' in body) {
      const message = (
        body as {
          message?: unknown;
        }
      ).message;

      if (Array.isArray(message)) {
        return message.join(', ');
      }

      if (typeof message === 'string') {
        return message;
      }
    }

    return exception.message;
  }
}
