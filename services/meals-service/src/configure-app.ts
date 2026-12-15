import { INestApplication, ValidationPipe } from '@nestjs/common';
import { corsOptions } from './common/cors.js';

// Settings shared by main.ts and the tests, so the tests run the app exactly as it runs for real.
export function configureApp(app: INestApplication, frontendOrigin: string | undefined): void {
  // Rejects bodies that break the DTO rules (400) and removes fields the DTOs do not declare.
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  // Only the websites in FRONTEND_ORIGIN may call this service from a browser.
  app.enableCors(corsOptions(frontendOrigin));
}
