import { INestApplication, Logger } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { App } from 'supertest/types.js';
import { ActivitiesModule } from '../../src/activities/activities.module.js';
import { Activity } from '../../src/activities/schemas/activity.schema.js';
import type { Role } from '../../src/common/auth/roles.decorator.js';
import { CommonModule } from '../../src/common/common.module.js';
import { HealthController } from '../../src/health/health.controller.js';
import { HealthService } from '../../src/health/health.service.js';
import { createFakeModel } from './fake-model.js';

// Used only by the tests. The real secret comes from JWT_SECRET in .env.
const TEST_JWT_SECRET = 'e2e-test-secret-not-used-anywhere-else';
const signer = new JwtService({ secret: TEST_JWT_SECRET });

// Signs a token the way auth-service does: { sub, role, name }.
export const bearer = (role: Role, sub = `${role}-1`) =>
  `Bearer ${signer.sign({ sub, role, name: `Test ${role}` })}`;

// The same modules as the running app, with the database replaced by an in-memory model.
// By default nothing listens at the children-service address.
export async function createTestApp(childrenServiceUrl = 'http://127.0.0.1:1') {
  const model = createFakeModel({ description: '' });
  const connection = { readyState: 1, db: { admin: () => ({ ping: async () => ({ ok: 1 }) }) } };
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        load: [() => ({ CHILDREN_SERVICE_URL: childrenServiceUrl, CHILDREN_SERVICE_TIMEOUT_MS: 300 })],
      }),
      JwtModule.register({ global: true, secret: TEST_JWT_SECRET }),
      CommonModule,
      ActivitiesModule,
    ],
    controllers: [HealthController],
    providers: [HealthService, { provide: getConnectionToken(), useValue: connection }],
  })
    .overrideProvider(getModelToken(Activity.name))
    .useValue(model)
    .compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>({ logger: false });
  Logger.overrideLogger(false);
  await app.init();
  return { app, model, connection };
}
