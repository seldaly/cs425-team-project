import { EventEmitter } from 'node:events';
import { RequestContextMiddleware } from './request-context.middleware.js';

function run(headers: Record<string, string> = {}, user?: object) {
  const req = { id: undefined as string | undefined, method: 'GET', originalUrl: '/meals', user, header: (n: string) => headers[n.toLowerCase()] };
  const res = Object.assign(new EventEmitter(), { statusCode: 200, setHeader: vi.fn() });
  const next = vi.fn();
  new RequestContextMiddleware().use(req as never, res as never, next);
  return { req, res, next };
}

describe('RequestContextMiddleware', () => {
  it('creates an id, saves it on the request and sends it back', () => {
    const { req, res, next } = run();
    expect(req.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.setHeader).toHaveBeenCalledWith('X-Request-Id', req.id);
    expect(next).toHaveBeenCalledOnce();
  });

  it('keeps an id the caller sent when it looks safe', () => {
    expect(run({ 'x-request-id': 'gateway-req-0001' }).req.id).toBe('gateway-req-0001');
  });

  it.each(['short', 'has spaces in it ok', 'bad\nheader-injection-1', 'x'.repeat(65)])('replaces an unsafe id (%j)', (sent) => {
    expect(run({ 'x-request-id': sent }).req.id).not.toBe(sent);
  });

  it('logs one line when the answer is sent, with the status and who asked', async () => {
    const { Logger } = await import('@nestjs/common');
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { req, res } = run({}, { sub: 't1', role: 'teacher' });
    res.emit('finish');
    expect(log).toHaveBeenCalledWith(expect.stringContaining(`${req.id} GET /meals -> 200`));
    expect(log).toHaveBeenCalledWith(expect.stringContaining('(teacher:t1)'));

    const second = run();
    second.res.statusCode = 403;
    second.res.emit('finish');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('-> 403'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('(anonymous)'));
    vi.restoreAllMocks();
  });
});
