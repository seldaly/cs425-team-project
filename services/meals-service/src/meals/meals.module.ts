import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { ChildrenDirectory, timeoutFrom } from '../children-directory/children-directory.service.js';
import { MealsController } from './meals.controller.js';
import { MealsService } from './meals.service.js';
import { Meal, MealSchema } from './schemas/meal.schema.js';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Meal.name, schema: MealSchema }]),
    // HTTP client for children-service. Gives up after CHILDREN_SERVICE_TIMEOUT_MS.
    HttpModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        baseURL: config.getOrThrow<string>('CHILDREN_SERVICE_URL'),
        timeout: timeoutFrom(config.get<string>('CHILDREN_SERVICE_TIMEOUT_MS')),
      }),
    }),
  ],
  controllers: [MealsController],
  providers: [MealsService, ChildrenDirectory],
})
export class MealsModule {}
