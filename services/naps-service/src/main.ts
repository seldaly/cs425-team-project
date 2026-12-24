import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './configure-app.js';

// Vercel runs in UTC and does not let TZ be set as a variable. "Today" must be the nursery's day, or what is
// logged after midnight in Cairo is missing from the pages that ask for today.
if (process.env.VERCEL) process.env.TZ = 'Africa/Cairo';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app, process.env.FRONTEND_ORIGIN);
  await app.listen(process.env.PORT ?? 4005);
}
void bootstrap();
