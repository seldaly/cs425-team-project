import { Controller, Get } from '@nestjs/common';
import { Public } from '../common/auth/public.decorator.js';
import { HealthService, type HealthReport } from './health.service.js';

// Called by the hosting platform and by the api-gateway, so no login: 200 when MongoDB answers, 503 when not.
@Controller('health')
@Public()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  check(): Promise<HealthReport> {
    return this.health.check();
  }
}
