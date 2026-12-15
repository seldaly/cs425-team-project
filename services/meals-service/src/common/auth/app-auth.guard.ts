import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';

// The team's JwtAuthGuard (shared kit) registered once for the whole application, so a new route
// is protected without anyone remembering to add a decorator. A route marked @Public() skips the
// token check. The token check itself is the kit's, unchanged.
@Injectable()
export class AppAuthGuard extends JwtAuthGuard {
  constructor(
    jwt: JwtService,
    private readonly reflector: Reflector,
  ) {
    super(jwt);
  }

  override async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    return isPublic ? true : super.canActivate(context);
  }
}
