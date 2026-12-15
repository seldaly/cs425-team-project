import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { ChildrenDirectory, timeoutFrom } from '../children-directory/children-directory.service.js';
import { NapsController } from './naps.controller.js';
import { NapsService } from './naps.service.js';
import { Nap, NapSchema } from './schemas/nap.schema.js';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Nap.name, schema: NapSchema }]),
    // HTTP client for children-service. Gives up after CHILDREN_SERVICE_TIMEOUT_MS.
    HttpModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        baseURL: config.getOrThrow<string>('CHILDREN_SERVICE_URL'),
        timeout: timeoutFrom(config.get<string>('CHILDREN_SERVICE_TIMEOUT_MS')),
      }),
    }),
  ],
  controllers: [NapsController],
  providers: [NapsService, ChildrenDirectory],
})
export class NapsModule {}
