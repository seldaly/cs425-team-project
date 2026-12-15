import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { Observable, tap } from 'rxjs';

export const DEFAULT_SLOW_MS = 500;

// Times every route handler and
//   - sends the standard header  Server-Timing: app;dur=12.4  (browsers show it in the Network tab),
//   - writes a warning when the handler took longer than SLOW_REQUEST_MS (default 500), which on this
//     project usually means children-service is slow or asleep.
@Injectable()
export class ServerTimingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('SlowRequests');
  private readonly slowMs: number;

  constructor(config?: ConfigService) {
    const configured = Number(config?.get('SLOW_REQUEST_MS'));
    this.slowMs = Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_SLOW_MS;
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const started = process.hrtime.bigint();
    const http = context.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request>();

    const report = () => {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      if (!res.headersSent) res.setHeader('Server-Timing', `app;dur=${ms.toFixed(1)}`);
      if (ms > this.slowMs) this.logger.warn(`${req.method} ${req.originalUrl} took ${ms.toFixed(0)} ms`);
    };
    return next.handle().pipe(tap({ next: report, error: report }));
  }
}
