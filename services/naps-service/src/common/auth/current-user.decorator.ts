import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthedRequest, AuthUser } from './jwt-auth.guard.js';

// The logged-in user from the verified token, or one field of it:
//   create(@CurrentUser() user: AuthUser)       -> { sub, role, name }
//   create(@CurrentUser('name') teacher: string) -> "Miss Noor"
export const CurrentUser = createParamDecorator(
  (field: keyof AuthUser | undefined, context: ExecutionContext) => {
    const user = context.switchToHttp().getRequest<AuthedRequest>().user;
    return field ? user?.[field] : user;
  },
);
