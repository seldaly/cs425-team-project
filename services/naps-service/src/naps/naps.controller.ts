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
import { CreateNapDto } from './dto/create-nap.dto.js';
import { EndNapDto } from './dto/end-nap.dto.js';
import { UpdateNapDto } from './dto/update-nap.dto.js';
import { NapsService } from './naps.service.js';

// Every route except GET /naps/summary needs a login token (401 without one) and one of the
// roles in @Roles(...) (403 otherwise):
//   admin, teacher - start, end, read, change and delete naps
//   parent         - read only their own child's naps
@Controller('naps')
export class NapsController {
  constructor(private readonly napsService: NapsService) {}

  // The child falls asleep.
  @Post()
  @Roles('admin', 'teacher')
  start(
    @Body() dto: CreateNapDto,
    @CurrentUser() user: AuthUser,
    @Headers('authorization') authorization?: string,
  ) {
    return this.napsService.start(dto, user, authorization);
  }

  // GET /naps                  -> all naps
  // GET /naps?date=2026-12-14  -> one day's naps
  @Get()
  @Roles('admin', 'teacher')
  findAll(@Query('date', DayQueryPipe) day?: Date) {
    return this.napsService.findAll(day);
  }

  // Today's numbers for the whole nursery (no names, no ids). Open without a login (ISR page).
  @Get('summary')
  @Public()
  summary() {
    return this.napsService.summary();
  }

  // GET /naps/child/:childId?date=2026-12-14&since=2026-12-14T08:05:00.000Z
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
    return this.napsService.findByChild(childId, user, authorization, day, since);
  }

  // The child wakes up.
  @Patch(':id/end')
  @Roles('admin', 'teacher')
  end(@Param('id', ObjectIdPipe) id: string, @Body() dto: EndNapDto) {
    return this.napsService.end(id, dto);
  }

  @Patch(':id')
  @Roles('admin', 'teacher')
  update(@Param('id', ObjectIdPipe) id: string, @Body() dto: UpdateNapDto) {
    return this.napsService.update(id, dto);
  }

  @Delete(':id')
  @Roles('admin', 'teacher')
  remove(@Param('id', ObjectIdPipe) id: string) {
    return this.napsService.remove(id);
  }
}
