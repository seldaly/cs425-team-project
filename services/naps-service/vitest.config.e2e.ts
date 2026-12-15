import { defineConfig } from 'vitest/config';

// End-to-end tests: the real Nest application (modules, global guards, pipes, filter, interceptor,
// middleware) answering real HTTP requests. Only the two things outside the service are replaced:
// MongoDB by an in-memory model, and children-service by a small HTTP server (test/helpers).
export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    testTimeout: 15_000,
    hookTimeout: 15_000,
  },
});
