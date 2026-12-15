import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import type { RequestWithId } from '../middleware/request-context.middleware.js';
import { toProblem } from './problem.js';

// The one place errors are answered. Body:
//   { statusCode, error, message, details?, requestId, path, timestamp }
// "message" is always a sentence, "details" lists every validation message when there are several,
// and "requestId" is the same id as the X-Request-Id header and the log line, so a user's error can
// be found in the logs. An unexpected error (5xx) is logged with its stack here and never shown to
// the caller; expected ones (4xx) are already logged by RequestContextMiddleware.
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<RequestWithId>();
    const res = http.getResponse<Response>();
    const problem = toProblem(exception);

    if (problem.statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
      const stack = exception instanceof Error ? exception.stack : String(exception);
      this.logger.error(`${req.id ?? '-'} ${req.method} ${req.originalUrl}\n${stack}`);
    }
    if (res.headersSent) return;
    res.status(problem.statusCode).json({
      ...problem,
      requestId: req.id,
      path: req.originalUrl,
      timestamp: new Date().toISOString(),
    });
  }
}
