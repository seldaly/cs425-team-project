import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { HealthService } from './health.service.js';
import { RootController } from './root.controller.js';

@Module({
  controllers: [HealthController, RootController],
  providers: [HealthService],
})
export class HealthModule {}
