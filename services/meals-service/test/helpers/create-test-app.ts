import { INestApplication, Logger } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { CommonModule } from '../../src/common/common.module.js';
import { configureApp } from '../../src/configure-app.js';
import { HealthController } from '../../src/health/health.controller.js';
import { HealthService } from '../../src/health/health.service.js';
import { MealsModule } from '../../src/meals/meals.module.js';
import { Meal } from '../../src/meals/schemas/meal.schema.js';
import { MemoryModel } from './memory-model.js';

export const SECRET = 'meals-e2e-secret-used-only-by-the-tests';
export const SITE = 'http://localhost:3000';

type Role = 'admin' | 'teacher' | 'parent';
const signer = new JwtService({ secret: SECRET });

// A login token like the one auth-service signs: { sub, role, name }.
export const tokenFor = (role: Role, sub = `${role}-1`, name = `Test ${role}`) => signer.sign({ sub, role, name });
export const bearer = (role: Role, sub?: string, name?: string) => `Bearer ${tokenFor(role, sub, name)}`;

// The real application, built from the real modules, listening on a free port. Only the database
// (an in-memory model) and the address of children-service are replaced.
export async function createTestApp(childrenUrl: string) {
  const model = new MemoryModel();
  const connection = { readyState: 1, db: { command: async () => ({ ok: 1 }) } };
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        load: [() => ({ CHILDREN_SERVICE_URL: childrenUrl, CHILDREN_SERVICE_TIMEOUT_MS: '1500' })],
      }),
      JwtModule.register({ global: true, secret: SECRET }),
      CommonModule,
      MealsModule,
    ],
    controllers: [HealthController],
    providers: [HealthService, { provide: getConnectionToken(), useValue: connection }],
  })
    .overrideProvider(getModelToken(Meal.name))
    .useValue(model)
    .compile();

  const app: INestApplication = moduleRef.createNestApplication({ logger: false });
  configureApp(app, SITE);
  Logger.overrideLogger(false); // quiet output: the log lines are covered by unit tests
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  return { app, model, url: `http://127.0.0.1:${port}` };
}
