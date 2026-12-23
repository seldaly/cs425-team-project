import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { JwtAuthGuard, type AuthUser } from '../common/auth/jwt-auth.guard.js';
import { Roles } from '../common/auth/roles.decorator.js';
import { RolesGuard } from '../common/auth/roles.guard.js';
import { ParseObjectIdPipe } from '../common/pipes/parse-object-id.pipe.js';
import { ActivitiesService } from './activities.service.js';
import { StartActivityDto } from './dto/start-activity.dto.js';

// Staff only: every route needs a login token of a teacher or an admin.
@ApiTags('activities')
@ApiBearerAuth()
@Controller('activities')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'teacher')
export class ActivitiesController {
  constructor(private readonly activities: ActivitiesService) {}

  @Post()
  start(@Body() dto: StartActivityDto, @CurrentUser() user: AuthUser) {
    return this.activities.start(dto, user);
  }

  // The 50 newest, for all classes or for ?classroom=Butterflies.
  @Get()
  @ApiQuery({ name: 'classroom', required: false })
  findAll(@Query('classroom') classroom?: string) {
    return this.activities.findAll(classroom);
  }

  // The live classroom board (HTTP long polling). Without ?after= the answer comes at once; with
  // ?after=<version> it comes when the board is no longer that version, or after 25 seconds.
  @Get('board/:classroom')
  @ApiQuery({ name: 'after', required: false, description: 'the version the browser already has' })
  board(
    @Param('classroom') classroom: string,
    @Query('after') after: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!after) return this.activities.board(classroom);
    const left = new AbortController();
    res.on('close', () => left.abort()); // answered, or the browser went away
    return this.activities.nextBoard(classroom, after, left.signal);
  }

  // Parents too: what the class of their own child is doing now and did in the last 24 hours.
  // children-service decides whether this child belongs to the parent who asks.
  @Get('child/:childId')
  @Roles('admin', 'teacher', 'parent')
  forChild(@Param('childId', ParseObjectIdPipe) childId: string, @Headers('authorization') authorization: string) {
    return this.activities.forChild(childId, authorization);
  }

  @Patch(':id/end')
  end(@Param('id', ParseObjectIdPipe) id: string) {
    return this.activities.end(id);
  }

  @Delete(':id')
  remove(@Param('id', ParseObjectIdPipe) id: string) {
    return this.activities.remove(id);
  }
}
