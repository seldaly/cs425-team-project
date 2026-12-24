import { Controller, Get } from '@nestjs/common';

// The bare address of the service, so that opening it in a browser shows what it is instead of a 404.
@Controller()
export class RootController {
  @Get()
  info() {
    return { service: 'reports-service', status: 'running', health: '/health', docs: '/docs' };
  }
}
