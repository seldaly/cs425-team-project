import { HttpException, HttpStatus } from '@nestjs/common';
import { STATUS_CODES } from 'node:http';
import { Error as MongooseError } from 'mongoose';

// What every error looks like once it leaves the service.
export interface Problem {
  statusCode: number;
  error: string; // the status in words: "Not Found"
  message: string; // one sentence the frontend can show as it is
  details?: string[]; // every validation message, when there are several
}

const problem = (statusCode: number, message: string, details?: string[]): Problem => ({
  statusCode,
  error: STATUS_CODES[statusCode] ?? 'Error',
  message,
  ...(details && details.length > 1 ? { details } : {}),
});

// Turns anything that can be thrown into a Problem. Pure on purpose, so it is easy to unit test.
export function toProblem(exception: unknown): Problem {
  if (exception instanceof HttpException) {
    const body = exception.getResponse();
    const raw = typeof body === 'string' ? body : (body as { message?: unknown }).message;
    const messages = Array.isArray(raw) ? raw.map(String) : [typeof raw === 'string' ? raw : exception.message];
    return problem(exception.getStatus(), messages.join('; '), messages);
  }
  if (exception instanceof MongooseError.ValidationError) {
    const messages = Object.values(exception.errors).map((e) => e.message);
    return problem(HttpStatus.BAD_REQUEST, messages.join('; '), messages);
  }
  if (exception instanceof MongooseError.CastError) {
    return problem(HttpStatus.BAD_REQUEST, `${exception.path} is not a valid value`);
  }
  if ((exception as { code?: number } | null)?.code === 11000) {
    return problem(HttpStatus.CONFLICT, 'This record already exists');
  }
  return problem(HttpStatus.INTERNAL_SERVER_ERROR, 'Internal server error');
}
