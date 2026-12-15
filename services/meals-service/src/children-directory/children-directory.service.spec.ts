import { BadGatewayException, ForbiddenException, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { AxiosError } from 'axios';
import { of, throwError } from 'rxjs';
import { ChildrenDirectory, timeoutFrom, translateChildrenError } from './children-directory.service.js';

const refusal = (status: number, message?: string) =>
  new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, undefined, { status, data: { message } } as never);

describe('translateChildrenError', () => {
  it.each([
    [401, UnauthorizedException],
    [403, ForbiddenException],
    [404, NotFoundException],
    [500, BadGatewayException],
    [418, BadGatewayException],
  ])('children-service %i becomes %p', (status, type) => {
    expect(translateChildrenError(refusal(status))).toBeInstanceOf(type);
  });

  it('passes children-service\'s sentence on for 403', () => {
    expect(translateChildrenError(refusal(403, 'Not your child')).message).toBe('Not your child');
  });

  it('answers 503 when children-service gave no answer at all', () => {
    expect(translateChildrenError(new AxiosError('timeout'))).toBeInstanceOf(ServiceUnavailableException);
    expect(translateChildrenError(new Error('dns'))).toBeInstanceOf(ServiceUnavailableException);
  });
});

describe('ChildrenDirectory.requireChild', () => {
  it('asks for the child with the caller\'s token and returns it', async () => {
    const get = vi.fn(() => of({ data: { _id: 'c1', name: 'Lina' } }));
    const child = await new ChildrenDirectory({ get } as never).requireChild('c 1', 'Bearer abc');
    expect(get).toHaveBeenCalledWith('/children/c%201', { headers: { Authorization: 'Bearer abc' } });
    expect(child).toMatchObject({ name: 'Lina' });
  });

  it('sends no Authorization header when there is no token', async () => {
    const get = vi.fn(() => of({ data: {} }));
    await new ChildrenDirectory({ get } as never).requireChild('c1');
    expect(get).toHaveBeenCalledWith('/children/c1', { headers: {} });
  });

  it('throws our own exception when children-service refuses', async () => {
    const get = vi.fn(() => throwError(() => refusal(404)));
    await expect(new ChildrenDirectory({ get } as never).requireChild('zz')).rejects.toThrow(new NotFoundException('Child not found'));
  });
});

describe('timeoutFrom', () => {
  it.each([['60000', 60000], ['1500', 1500], [undefined, 5000], ['abc', 5000], ['-5', 5000], ['2.5', 5000], ['0', 5000]])('%j -> %i', (value, ms) => {
    expect(timeoutFrom(value as string | undefined)).toBe(ms);
  });
});
