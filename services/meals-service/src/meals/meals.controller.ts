import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import type { AuthUser } from '../common/auth/jwt-auth.guard.js';
import { Public } from '../common/auth/public.decorator.js';
import { Roles } from '../common/auth/roles.decorator.js';
import { DayQueryPipe } from '../common/pipes/day-query.pipe.js';
import { ObjectIdPipe } from '../common/pipes/object-id.pipe.js';
import { SincePipe } from '../common/pipes/since.pipe.js';
import { CreateMealDto } from './dto/create-meal.dto.js';
import { UpdateMealDto } from './dto/update-meal.dto.js';
import { MealsService } from './meals.service.js';

// Every route except GET /meals/summary needs a login token (401 without one) and one of the
// roles in @Roles(...) (403 otherwise):
//   admin, teacher - log, read, change and delete meals
//   parent         - read only their own child's meals
@Controller('meals')
export class MealsController {
  constructor(private readonly mealsService: MealsService) {}

  @Post()
  @Roles('admin', 'teacher')
  create(
    @Body() dto: CreateMealDto,
    @CurrentUser() user: AuthUser,
    @Headers('authorization') authorization?: string,
  ) {
    return this.mealsService.create(dto, user, authorization);
  }

  // GET /meals                  -> all meals
  // GET /meals?date=2026-12-14  -> one day's meals
  @Get()
  @Roles('admin', 'teacher')
  findAll(@Query('date', DayQueryPipe) day?: Date) {
    return this.mealsService.findAll(day);
  }

  // Today's counts for the whole nursery (no names, no ids). Open without a login (ISR page).
  @Get('summary')
  @Public()
  summary() {
    return this.mealsService.summary();
  }

  // GET /meals/child/:childId?date=2026-12-14&since=2026-12-14T08:05:00.000Z
  // The parent's "my child's day" page asks this every few seconds with the time of its last answer.
  @Get('child/:childId')
  @Roles('admin', 'teacher', 'parent')
  findByChild(
    @Param('childId') childId: string,
    @CurrentUser() user: AuthUser,
    @Headers('authorization') authorization?: string,
    @Query('date', DayQueryPipe) day?: Date,
    @Query('since', SincePipe) since?: Date,
  ) {
    return this.mealsService.findByChild(childId, user, authorization, day, since);
  }

  @Patch(':id')
  @Roles('admin', 'teacher')
  update(@Param('id', ObjectIdPipe) id: string, @Body() dto: UpdateMealDto) {
    return this.mealsService.update(id, dto);
  }

  @Delete(':id')
  @Roles('admin', 'teacher')
  remove(@Param('id', ObjectIdPipe) id: string) {
    return this.mealsService.remove(id);
  }
}
