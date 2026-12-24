import { Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { AnnouncementsModule } from './announcements/announcements.module.js';
import type { Connection } from 'mongoose';
import { CommonModule } from './common/common.module.js';
import { HealthModule } from './health/health.module.js';
import { ReportsModule } from './reports/reports.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // reports_db belongs to this service only. No other service reads it directly.
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      // lazyConnection: the app starts listening without waiting for MongoDB. Vercel stops a function
      // that has not called listen() within about a second; queries wait until the connection is open.
      useFactory: (config: ConfigService) => {
        const uri = config.getOrThrow<string>('MONGO_URI');
        return {
          uri,
          lazyConnection: true,
          // Mongoose does not try again when the first connection fails (a serverless function frozen in the
          // middle of connecting is enough for that), so try again until it opens. The message has no password.
          onConnectionCreate: (connection: Connection) => {
            const retry = (error: Error) => {
              new Logger('MongoDB').error(`${error.name}: ${error.message}`);
              setTimeout(() => void connection.openUri(uri).catch(retry), 2000);
            };
            void connection.asPromise().catch(retry);
          },
        };
      },
    }),
    // Checks the login tokens that auth-service signs. JWT_SECRET must be the team's shared secret.
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({ secret: config.getOrThrow<string>('JWT_SECRET') }),
    }),
    CommonModule,
    ReportsModule,
    AnnouncementsModule,
    HealthModule,
  ],
})
export class AppModule {}
