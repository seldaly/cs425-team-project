import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ChildrenDirectory } from '../children-directory/children-directory.service.js';
import type { AuthUser } from '../common/auth/jwt-auth.guard.js';
import { CreateNapDto } from './dto/create-nap.dto.js';
import { EndNapDto } from './dto/end-nap.dto.js';
import { UpdateNapDto } from './dto/update-nap.dto.js';
import { Nap } from './schemas/nap.schema.js';

export interface NapSummary {
  date: string; // YYYY-MM-DD in the server's time zone
  sleepingNow: number;
  napsToday: number;
  updatedAt: string;
}

const NAP_NOT_FOUND = 'Nap not found';

// "Today" runs from 00:00:00.000 to 23:59:59.999 in the server's time zone
// (set TZ=Africa/Cairo on the hosting platform).
export function dayRange(day: Date): { start: Date; end: Date } {
  const start = new Date(day);
  start.setHours(0, 0, 0, 0);
  const end = new Date(day);
  end.setHours(23, 59, 59, 999);
  return { start, end };
}

@Injectable()
export class NapsService {
  constructor(
    @InjectModel(Nap.name) private readonly napModel: Model<Nap>,
    private readonly children: ChildrenDirectory,
  ) {}

  // A teacher puts a child to sleep. children-service must know the child (404 if not),
  // and a child that is already asleep cannot start a second nap (409-like 400).
  async start(dto: CreateNapDto, user: AuthUser, authorization?: string) {
    await this.children.requireChild(dto.childId, authorization);
    const open = await this.napModel.findOne({ childId: dto.childId, endedAt: null }).exec();
    if (open) throw new BadRequestException('This child is already asleep. End that nap first.');
    return this.napModel.create({
      childId: dto.childId,
      startedAt: dto.startedAt ?? new Date(),
      endedAt: null,
      quality: null,
      notes: dto.notes ?? '',
      recordedBy: user.name,
    });
  }

  // The child wakes up.
  async end(id: string, dto: EndNapDto) {
    const nap = await this.napModel.findById(id).exec();
    if (!nap) throw new NotFoundException(NAP_NOT_FOUND);
    if (nap.endedAt) throw new BadRequestException('This nap has already ended');
    const endedAt = dto.endedAt ?? new Date();
    if (endedAt.getTime() < nap.startedAt.getTime()) {
      throw new BadRequestException('A nap cannot end before it starts');
    }
    nap.endedAt = endedAt;
    if (dto.quality) nap.quality = dto.quality;
    if (dto.notes !== undefined) nap.notes = dto.notes;
    return nap.save();
  }

  // Newest first. With a day, only that day's naps.
  findAll(day?: Date) {
    const filter = day ? { startedAt: { $gte: dayRange(day).start, $lte: dayRange(day).end } } : {};
    return this.napModel.find(filter).sort({ startedAt: -1 }).exec();
  }

  // One child's naps, newest first.
  //   day   -> only that day (the parent's page uses today)
  //   since -> only naps started or changed after that moment (the page's short polling)
  // A parent may only see their own child: children-service is asked with the parent's own
  // token and answers 403 for someone else's child, 404 for an unknown one.
  async findByChild(childId: string, user: AuthUser, authorization?: string, day?: Date, since?: Date) {
    if (user.role === 'parent') {
      await this.children.requireChild(childId, authorization);
    }
    const filter: Record<string, unknown> = { childId };
    if (day) filter.startedAt = { $gte: dayRange(day).start, $lte: dayRange(day).end };
    if (since) filter.updatedAt = { $gt: since };
    return this.napModel.find(filter).sort({ startedAt: -1 }).exec();
  }

  // Today's numbers for the whole nursery, without names or ids. Open without a login (ISR page).
  async summary(now = new Date()): Promise<NapSummary> {
    const { start, end } = dayRange(now);
    const naps = await this.napModel.find({ startedAt: { $gte: start, $lte: end } }).exec();
    const pad = (n: number) => String(n).padStart(2, '0');
    return {
      date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
      sleepingNow: naps.filter((n) => !n.endedAt).length,
      napsToday: naps.length,
      updatedAt: now.toISOString(),
    };
  }

  async update(id: string, dto: UpdateNapDto) {
    const nap = await this.napModel
      .findByIdAndUpdate(id, dto, { returnDocument: 'after', runValidators: true })
      .exec();
    if (!nap) throw new NotFoundException(NAP_NOT_FOUND);
    return nap;
  }

  async remove(id: string) {
    const nap = await this.napModel.findByIdAndDelete(id).exec();
    if (!nap) throw new NotFoundException(NAP_NOT_FOUND);
    return nap;
  }
}
