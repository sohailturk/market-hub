import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import { STATUS_CODES } from 'node:http';
import { ClsService } from 'nestjs-cls';
import { PinoLogger } from 'nestjs-pino';

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  constructor(
    private readonly cls: ClsService,
    private readonly logger: PinoLogger,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest();
    const res = http.getResponse();

    let status: number;
    let title: string;
    let detail: string;
    const type = 'about:blank';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const raw = exception.getResponse();

      // Terminus health-check failures throw ServiceUnavailableException
      // carrying the health result itself ({ status, info, error, details }).
      // Pass it through unchanged so indicator details stay visible; every
      // other HttpException still gets problem details below.
      if (
        typeof raw === 'object' &&
        raw !== null &&
        !Array.isArray(raw) &&
        'status' in raw &&
        'info' in raw &&
        'error' in raw &&
        'details' in raw
      ) {
        res.status(status).json(raw);
        return;
      }

      const rawMessage: unknown =
        typeof raw === 'object' && raw !== null && 'message' in raw
          ? (raw as { message?: unknown }).message
          : undefined;
      detail =
        typeof raw === 'string'
          ? raw
          : Array.isArray(rawMessage)
            ? rawMessage.join('; ')
            : typeof rawMessage === 'string'
              ? rawMessage
              : exception.message;
      title = STATUS_CODES[status] ?? 'Error';
    } else {
      status = 500;
      title = 'Internal Server Error';
      detail = exception instanceof Error ? exception.message : String(exception);
      console.error('UNHANDLED EXCEPTION', exception);
      this.logger.error(
        { err: exception, requestId: this.cls.getId() },
        'unhandled exception',
      );
    }

    const body = {
      type,
      title,
      status,
      detail,
      instance: req.url,
      requestId: this.cls.getId(),
    };
    res.status(status).type('application/problem+json').json(body);
  }
}
