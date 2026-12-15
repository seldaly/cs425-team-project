import { HttpService } from '@nestjs/axios';
import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { isAxiosError } from 'axios';
import { catchError, firstValueFrom, throwError } from 'rxjs';

// The few things this service needs to know about a child. The child itself lives in children-service.
export interface ChildRef {
  _id: string;
  name: string;
  classroom: string;
  parentId: string;
}

// How children-service's refusals become ours. Anything not listed (a 500, an odd answer) is a 502;
// no answer at all is a 503.
const REFUSALS: Record<number, (detail?: string) => HttpException> = {
  400: (detail) => new BadRequestException(detail ?? 'Invalid child id'),
  401: (detail) => new UnauthorizedException(detail ?? 'Please log in first'),
  403: (detail) => new ForbiddenException(detail ?? 'You do not have access to this child'),
  404: () => new NotFoundException('Child not found'),
};

export function translateChildrenError(error: unknown): HttpException {
  if (!isAxiosError(error) || !error.response) {
    return new ServiceUnavailableException('children-service is not reachable');
  }
  const { status, data } = error.response as { status: number; data?: { message?: unknown } };
  const detail = typeof data?.message === 'string' ? data.message : undefined;
  return REFUSALS[status]?.(detail) ?? new BadGatewayException('children-service answered with an error');
}

// Service-to-service call: "does this child exist, and may THIS caller see it?".
// The caller's own token is passed on, so children-service applies its own rules (a parent only gets their
// own children) and this service never keeps a copy of who belongs to whom.
@Injectable()
export class ChildrenDirectory {
  constructor(private readonly http: HttpService) {}

  async requireChild(childId: string, authorization?: string): Promise<ChildRef> {
    const answer = await firstValueFrom(
      this.http
        .get<ChildRef>(`/children/${encodeURIComponent(childId)}`, {
          headers: authorization ? { Authorization: authorization } : {},
        })
        .pipe(catchError((error) => throwError(() => translateChildrenError(error)))),
    );
    return answer.data;
  }
}

// CHILDREN_SERVICE_TIMEOUT_MS as a number of milliseconds. Not set or not a positive whole number: 5 s.
// Render's free plan needs up to a minute to wake a sleeping service, so set 60000 there.
export function timeoutFrom(setting: string | undefined, fallback = 5000): number {
  const ms = Number(setting);
  return Number.isInteger(ms) && ms > 0 ? ms : fallback;
}
