import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AppAuthGuard } from './auth/app-auth.guard.js';
import { RolesGuard } from './auth/roles.guard.js';
import { ApiExceptionFilter } from './filters/api-exception.filter.js';
import { ServerTimingInterceptor } from './interceptors/server-timing.interceptor.js';
import { RequestContextMiddleware } from './middleware/request-context.middleware.js';

// What every request goes through, in NestJS's order:
//   RequestContextMiddleware (id + one log line)
//   -> AppAuthGuard (token, unless @Public()) -> RolesGuard (@Roles(...))
//   -> ServerTimingInterceptor -> pipes (ValidationPipe, ObjectIdPipe, DayQueryPipe, SincePipe) -> controller
// Any error on the way ends in ApiExceptionFilter.
// The guards are global (APP_GUARD): a route is protected unless it says @Public().
@Module({
  providers: [
    { provide: APP_GUARD, useClass: AppAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: ServerTimingInterceptor },
  ],
})
export class CommonModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('{*splat}');
  }
}
