import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface.js';

const LOCAL_SITE = 'http://localhost:3000';

// "https://a.example, https://b.example/" -> a Set of origins without trailing slashes.
// Nothing configured means only the local website.
export function allowedOrigins(setting: string | undefined): Set<string> {
  const origins = (setting ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return new Set(origins.length ? origins : [LOCAL_SITE]);
}

// A browser from any other website is refused. A call with no Origin header at all (another service,
// curl, a test) is not a browser, so CORS does not apply and it is let through.
export function corsOptions(setting: string | undefined): CorsOptions {
  const allowed = allowedOrigins(setting);
  return {
    origin: (origin, done) => done(null, !origin || allowed.has(origin)),
    exposedHeaders: ['Server-Timing', 'X-Request-Id'],
  };
}
