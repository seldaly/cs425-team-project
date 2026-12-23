import {
  BadGatewayException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const DEFAULT_TIMEOUT_MS = 5000;

export interface ChildInfo {
  name: string;
  classroom: string;
}

// Asks Hala's children-service about a child (same idea as learning-service's client).
// The caller's own login token is passed on, so children-service applies its own rule:
// staff may read every child, a parent only their own. Activities keeps no copy of that rule.
@Injectable()
export class ChildrenClient {
  private readonly logger = new Logger('ChildrenClient');
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(config: ConfigService) {
    this.baseUrl = config.getOrThrow<string>('CHILDREN_SERVICE_URL').replace(/\/+$/, '');
    this.timeoutMs = Number(config.get('CHILDREN_SERVICE_TIMEOUT_MS')) || DEFAULT_TIMEOUT_MS;
  }

  // Returns the child's name and class when the child exists and the caller may see them.
  async getChild(childId: string, authorization: string): Promise<ChildInfo> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/children/${encodeURIComponent(childId)}`, {
        headers: { Authorization: authorization },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      this.logger.warn(`could not check child ${childId}: ${(err as Error).message}`);
      throw new ServiceUnavailableException(
        'Could not check the child right now (children-service is not reachable). Try again in a moment.',
      );
    }
    if (res.status !== 200) {
      await res.body?.cancel();
      throw toHttpError(res.status);
    }
    const child = (await res.json()) as Partial<ChildInfo>;
    if (!child.classroom) throw new BadGatewayException('children-service answered without a class');
    return { name: child.name ?? '', classroom: child.classroom };
  }
}

function toHttpError(status: number): HttpException {
  if (status === 404) return new NotFoundException('Child not found');
  if (status === 403) return new ForbiddenException('You can only see your own children');
  if (status === 401) return new UnauthorizedException('Your login has expired, please log in again');
  return new BadGatewayException('children-service answered with an error');
}
