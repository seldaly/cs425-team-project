import { ExecutionContext, Logger } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { ServerTimingInterceptor } from './server-timing.interceptor.js';

const context = (res: object) =>
  ({ switchToHttp: () => ({ getResponse: () => res, getRequest: () => ({ method: 'GET', originalUrl: '/meals' }) }) }) as unknown as ExecutionContext;

describe('ServerTimingInterceptor', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sends a Server-Timing header with the handler time', async () => {
    const res = { headersSent: false, setHeader: vi.fn() };
    await lastValueFrom(new ServerTimingInterceptor().intercept(context(res), { handle: () => of('ok') }));
    expect(res.setHeader).toHaveBeenCalledWith('Server-Timing', expect.stringMatching(/^app;dur=\d+\.\d$/));
  });

  it('sends it when the handler fails too, and keeps the error', async () => {
    const res = { headersSent: false, setHeader: vi.fn() };
    const failing = new ServerTimingInterceptor().intercept(context(res), { handle: () => throwError(() => new Error('boom')) });
    await expect(lastValueFrom(failing)).rejects.toThrow('boom');
    expect(res.setHeader).toHaveBeenCalledOnce();
  });

  it('does not touch headers that were already sent', async () => {
    const res = { headersSent: true, setHeader: vi.fn() };
    await lastValueFrom(new ServerTimingInterceptor().intercept(context(res), { handle: () => of(1) }));
    expect(res.setHeader).not.toHaveBeenCalled();
  });

  it('warns about a handler slower than the limit, and not about a fast one', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const fast = new ServerTimingInterceptor({ get: () => '60000' } as never);
    await lastValueFrom(fast.intercept(context({ headersSent: true }), { handle: () => of(1) }));
    expect(warn).not.toHaveBeenCalled();

    const strict = new ServerTimingInterceptor({ get: () => '0.0001' } as never);
    await lastValueFrom(strict.intercept(context({ headersSent: true }), { handle: () => of(1) }));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('GET /meals took'));
  });

  it('uses 500 ms when SLOW_REQUEST_MS is missing or wrong', () => {
    expect((new ServerTimingInterceptor() as unknown as { slowMs: number }).slowMs).toBe(500);
    expect((new ServerTimingInterceptor({ get: () => 'abc' } as never) as unknown as { slowMs: number }).slowMs).toBe(500);
  });
});
