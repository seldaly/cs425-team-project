import { allowedOrigins, corsOptions } from './cors.js';

function decide(setting: string | undefined, origin: string | undefined) {
  let allowed: unknown;
  (corsOptions(setting).origin as (o: string | undefined, cb: (e: null, a?: unknown) => void) => void)(origin, (_e, a) => (allowed = a));
  return allowed;
}

describe('allowedOrigins', () => {
  it('splits, trims and drops trailing slashes', () => {
    expect([...allowedOrigins(' https://a.example/ , https://b.example ')]).toEqual(['https://a.example', 'https://b.example']);
  });
  it('defaults to the local website', () => {
    expect([...allowedOrigins(undefined)]).toEqual(['http://localhost:3000']);
    expect([...allowedOrigins(' , ')]).toEqual(['http://localhost:3000']);
  });
});

describe('corsOptions', () => {
  it('allows a listed website and refuses another one', () => {
    expect(decide('https://a.example', 'https://a.example')).toBe(true);
    expect(decide('https://a.example', 'https://evil.example')).toBe(false);
  });
  it('lets a call without an Origin through (not a browser)', () => {
    expect(decide('https://a.example', undefined)).toBe(true);
  });
  it('exposes the timing and request id headers to the browser', () => {
    expect(corsOptions(undefined).exposedHeaders).toEqual(['Server-Timing', 'X-Request-Id']);
  });
});
