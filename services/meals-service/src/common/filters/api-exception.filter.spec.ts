import { ArgumentsHost, Logger, NotFoundException } from '@nestjs/common';
import { ApiExceptionFilter } from './api-exception.filter.js';

function host(req: object, res: object) {
  return { switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }) } as unknown as ArgumentsHost;
}
function response(headersSent = false) {
  const res = { headersSent, status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res;
}

describe('ApiExceptionFilter', () => {
  const req = { id: 'req-12345678', method: 'GET', originalUrl: '/meals/x' };

  it('answers with the problem, the request id, the path and a timestamp', () => {
    const res = response();
    new ApiExceptionFilter().catch(new NotFoundException('Meal not found'), host(req, res));
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({
      statusCode: 404,
      error: 'Not Found',
      message: 'Meal not found',
      requestId: 'req-12345678',
      path: '/meals/x',
      timestamp: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });
  });

  it('never leaks the text of an unexpected error, but logs it with the request id', () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const res = response();
    new ApiExceptionFilter().catch(new Error('secret db password'), host(req, res));
    expect(res.status).toHaveBeenCalledWith(500);
    expect(JSON.stringify(res.json.mock.calls[0][0])).not.toContain('secret');
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('req-12345678 GET /meals/x'));
    logged.mockRestore();
  });

  it('does not answer twice when the response was already sent', () => {
    const res = response(true);
    new ApiExceptionFilter().catch(new NotFoundException(), host(req, res));
    expect(res.json).not.toHaveBeenCalled();
  });
});
