import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Response } from 'express';
import type { AuthedRequest } from '../auth/jwt-auth.guard.js';

export type RequestWithId = AuthedRequest & { id?: string };

// An id we accept from a caller (the gateway may send one) must look harmless: it ends up in logs and headers.
const SAFE_ID = /^[\w.-]{8,64}$/;

// First thing that runs for every request:
//   1. gives it an id (the caller's X-Request-Id when it looks safe, otherwise a new UUID), saves it on
//      the request and sends it back in the X-Request-Id header, so one request can be followed across
//      the gateway and the services and the error body can quote it;
//   2. when the answer has been sent, writes ONE log line: id, route, status, time and WHO asked
//      (role and id from the token, or "anonymous"). The level follows the status: 5xx error, 4xx warn.
// It runs before the guards, so a refused 401 or 403 is logged too, and the user is read at the end
// of the request, after the guard has verified the token.
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  private readonly logger = new Logger('Requests');

  use(req: RequestWithId, res: Response, next: NextFunction): void {
    const sent = req.header('x-request-id');
    req.id = sent && SAFE_ID.test(sent) ? sent : randomUUID();
    res.setHeader('X-Request-Id', req.id);

    const started = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      const who = req.user ? `${req.user.role}:${req.user.sub}` : 'anonymous';
      const line = `${req.id} ${req.method} ${req.originalUrl} -> ${res.statusCode} in ${ms.toFixed(0)} ms (${who})`;
      if (res.statusCode >= 500) this.logger.error(line);
      else if (res.statusCode >= 400) this.logger.warn(line);
      else this.logger.log(line);
    });
    next();
  }
}
