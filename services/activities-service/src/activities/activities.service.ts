import { EventEmitter, once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ChildrenClient } from '../children-client/children.client.js';
import type { AuthUser } from '../common/auth/jwt-auth.guard.js';
import { StartActivityDto } from './dto/start-activity.dto.js';
import { Activity, ActivityDocument } from './schemas/activity.schema.js';

export interface Board {
  classroom: string;
  // Changes when the board changes. The browser sends it back to wait for the next change.
  version: string;
  // The board counts down to endsAt with this clock, not with the computer's own one.
  serverTime: Date;
  current: ActivityDocument | null;
}

const LIST_LIMIT = 50;

@Injectable()
export class ActivitiesService {
  // How long a board's question may wait. Shorter than the gateway's limit of 65 seconds.
  holdMs = 25_000;

  // Wakes the boards that wait for a change in their class.
  // shortcut: works inside one running copy of the service, use Redis pub/sub when there are several.
  private readonly changes = new EventEmitter().setMaxListeners(0);

  constructor(
    @InjectModel(Activity.name) private readonly activities: Model<Activity>,
    private readonly children: ChildrenClient,
  ) {}

  // A class does one thing at a time: starting an activity ends the one that is live.
  async start(dto: StartActivityDto, teacher: AuthUser): Promise<ActivityDocument> {
    const now = new Date();
    await this.activities
      .updateMany({ classroom: dto.classroom, endsAt: { $gt: now } }, { endsAt: now })
      .exec();
    const activity = await this.activities.create({
      ...dto,
      startedAt: now,
      endsAt: new Date(now.getTime() + dto.durationMinutes * 60_000),
      teacherId: teacher.sub,
      teacherName: teacher.name,
    });
    this.changed(dto.classroom);
    return activity;
  }

  findAll(classroom?: string): Promise<ActivityDocument[]> {
    return this.activities
      .find(classroom ? { classroom } : {})
      .sort({ startedAt: -1 })
      .limit(LIST_LIMIT)
      .exec();
  }

  // What a parent sees for one child: the class's live activity and today's earlier ones.
  // children-service decides whether this child belongs to the person who asks.
  async forChild(childId: string, authorization: string) {
    const child = await this.children.getChild(childId, authorization);
    const board = await this.board(child.classroom);
    const dayStart = new Date();
    dayStart.setHours(dayStart.getHours() - 24);
    const recent = await this.activities
      .find({ classroom: child.classroom, startedAt: { $gte: dayStart } })
      .sort({ startedAt: -1 })
      .limit(20)
      .exec();
    return { child, board, recent };
  }

  async board(classroom: string): Promise<Board> {
    const serverTime = new Date();
    const current = await this.activities
      .findOne({ classroom, endsAt: { $gt: serverTime } })
      .sort({ startedAt: -1 })
      .exec();
    const version = current ? `${current._id}:${current.endsAt.getTime()}` : 'none';
    return { classroom, version, serverTime, current };
  }

  // LONG POLLING: when the browser already has the newest board, the answer waits until something
  // changes, the live activity runs out, or holdMs has passed. `left` stops the waiting.
  async nextBoard(classroom: string, known: string, left: AbortSignal): Promise<Board> {
    // Listen before reading, so a change in between is not missed.
    const change = once(this.changes, `class:${classroom}`, { signal: left }).catch(() => undefined);
    const board = await this.board(classroom);
    if (board.version !== known) return board;
    const untilEnd = board.current ? board.current.endsAt.getTime() - Date.now() : Infinity;
    const time = sleep(Math.min(this.holdMs, untilEnd), undefined, { signal: left }).catch(() => undefined);
    await Promise.race([change, time]);
    return this.board(classroom);
  }

  private changed(classroom: string) {
    this.changes.emit(`class:${classroom}`);
  }

  // Ending an activity that is already over changes nothing.
  async end(id: string): Promise<ActivityDocument> {
    const now = new Date();
    const ended = await this.activities
      .findOneAndUpdate({ _id: id, endsAt: { $gt: now } }, { endsAt: now }, { returnDocument: 'after' })
      .exec();
    const activity = ended ?? (await this.activities.findById(id).exec());
    if (!activity) throw new NotFoundException('Activity not found');
    if (ended) this.changed(ended.classroom);
    return activity;
  }

  async remove(id: string): Promise<ActivityDocument> {
    const activity = await this.activities.findByIdAndDelete(id).exec();
    if (!activity) throw new NotFoundException('Activity not found');
    this.changed(activity.classroom);
    return activity;
  }
}
