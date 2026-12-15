import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AppAuthGuard } from './app-auth.guard.js';
import { Public } from './public.decorator.js';

class Routes {
  @Public() open() {}
  closed() {}
}
const handler = (name: 'open' | 'closed') => Object.getOwnPropertyDescriptor(Routes.prototype, name)!.value as () => void;
const contextFor = (handler: () => void, headers: Record<string, string> = {}) =>
  ({
    getHandler: () => handler,
    getClass: () => Routes,
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  }) as unknown as ExecutionContext;

describe('AppAuthGuard', () => {
  const jwt = new JwtService({ secret: 'unit-test-secret' });
  const guard = new AppAuthGuard(jwt, new Reflector());

  it('lets a @Public() route in without a token', async () => {
    await expect(guard.canActivate(contextFor(handler('open')))).resolves.toBe(true);
  });

  it('refuses any other route without a token (secure by default)', async () => {
    await expect(guard.canActivate(contextFor(handler('closed')))).rejects.toThrow(UnauthorizedException);
  });

  it('lets a valid token in and saves the user on the request', async () => {
    const token = jwt.sign({ sub: 'u1', role: 'teacher', name: 'Noor' });
    const req = { headers: { authorization: `Bearer ${token}` } } as { headers: Record<string, string>; user?: { sub: string } };
    const ctx = { getHandler: () => handler('closed'), getClass: () => Routes, switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext;
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(req.user?.sub).toBe('u1');
  });

  it('refuses a token signed with another secret', async () => {
    const forged = new JwtService({ secret: 'someone-else' }).sign({ sub: 'u1', role: 'admin', name: 'X' });
    await expect(guard.canActivate(contextFor(handler('closed'), { authorization: `Bearer ${forged}` }))).rejects.toThrow(UnauthorizedException);
  });
});
