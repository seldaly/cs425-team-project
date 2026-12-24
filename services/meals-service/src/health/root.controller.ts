import { Controller, Get } from '@nestjs/common';
import { Public } from '../common/auth/public.decorator.js';

// The bare address of the service, so that opening it in a browser shows what it is instead of a 404.
@Controller()
@Public()
export class RootController {
  @Get()
  info() {
    return { service: 'meals-service', status: 'running', health: '/health', summary: '/meals/summary' };
  }
}
