import { nurseryDay, nurseryDayRange, nurseryDayText } from '../common/nursery-day.js';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ChildrenClient, type ChildSummary } from '../children-client/children.client.js';
import type { AuthUser } from '../common/auth/jwt-auth.guard.js';
import { AttendanceGateway } from './attendance.gateway.js';
import { CreateAttendanceDto } from './dto/create-attendance.dto.js';
import { UpdateAttendanceDto } from './dto/update-attendance.dto.js';
import { Attendance } from './schemas/attendance.schema.js';

export type ScanAction = 'check-in' | 'check-out' | 'already-complete';

export interface ScanResult {
  action: ScanAction;
  message: string;
  child: Pick<ChildSummary, '_id' | 'code' | 'name' | 'classroom'>;
  attendance: Attendance;
}

export interface DaySummary {
  date: string; // YYYY-MM-DD in the server's time zone
  atNursery: number; // checked in, not checked out yet
  pickedUp: number; // checked in and out
  absent: number;
  total: number; // all of today's records
  updatedAt: string;
}

const RECORD_NOT_FOUND = 'Record not found';

// A day runs from 00:00:00.000 to 23:59:59.999 in Cairo (the nursery's day), whatever time zone the
// server is in. dayRange(day) takes the calendar day that `day` names in the server's own clock, which
// is how ParseDayPipe builds "?date=2026-12-14". todayRange(now) takes the Cairo day of an instant.
export function dayRange(day: Date): { start: Date; end: Date } {
  return nurseryDayRange({ year: day.getFullYear(), month: day.getMonth() + 1, day: day.getDate() });
}

export function todayRange(now: Date): { start: Date; end: Date } {
  return nurseryDayRange(nurseryDay(now));
}

@Injectable()
export class AttendanceService {
  constructor(
    @InjectModel(Attendance.name) private readonly attendanceModel: Model<Attendance>,
    private readonly children: ChildrenClient,
    private readonly gateway: AttendanceGateway,
  ) {}

  create(dto: CreateAttendanceDto) {
    return this.attendanceModel.create(dto);
  }

  // Newest first. With a day, only that day's records (e.g. today's scans).
  findAll(day?: Date) {
    const filter = day ? { date: { $gte: dayRange(day).start, $lte: dayRange(day).end } } : {};
    return this.attendanceModel.find(filter).sort({ date: -1 }).exec();
  }

  // Today's numbers for the whole nursery, without names or ids, so they can be shown
  // without a login (the parent/attendance page rebuilds them every 60 seconds).
  async summary(now = new Date()): Promise<DaySummary> {
    const { start, end } = todayRange(now);
    const records = await this.attendanceModel.find({ date: { $gte: start, $lte: end } }).exec();
    return {
      date: nurseryDayText(nurseryDay(now)),
      atNursery: records.filter((r) => r.status === 'present' && r.checkInTime && !r.checkOutTime).length,
      pickedUp: records.filter((r) => r.status === 'present' && r.checkOutTime).length,
      absent: records.filter((r) => r.status === 'absent').length,
      total: records.length,
      updatedAt: now.toISOString(),
    };
  }

  // A parent may only see their own child's records. attendance-service does not
  // know who a child's parent is, so it asks children-service with the parent's
  // own token: children-service answers 403 for someone else's child, 404 for an
  // unknown one, and that answer is passed back.
  async findByChild(childId: string, user?: AuthUser, authorization?: string) {
    if (user?.role === 'parent') {
      await this.children.findById(childId, authorization);
    }
    return this.attendanceModel.find({ childId }).sort({ date: -1 }).exec();
  }

  async update(id: string, dto: UpdateAttendanceDto) {
    const record = await this.attendanceModel
      .findByIdAndUpdate(id, dto, { returnDocument: 'after', runValidators: true })
      .exec();
    if (!record) throw new NotFoundException(RECORD_NOT_FOUND);
    return record;
  }

  async remove(id: string) {
    const record = await this.attendanceModel.findByIdAndDelete(id).exec();
    if (!record) throw new NotFoundException(RECORD_NOT_FOUND);
    return record;
  }

  // A teacher scans a child's QR code. Same rules as the old app, for today's record:
  //   no record yet                  -> create it as present, checked in now
  //   record marked absent           -> present, checked in now
  //   record with no check-in time   -> checked in now
  //   checked in, not checked out    -> checked out now
  //   checked in and out             -> nothing changes ("already-complete")
  // Every check-in and check-out is also sent live to staff and the child's parent.
  async scan(code: string, authorization?: string): Promise<ScanResult> {
    const found = await this.children.findByCode(code, authorization);
    const result = await this.applyScan(found);
    if (result.action !== 'already-complete') {
      this.gateway.announce(result, found.parentId);
    }
    return result;
  }

  private async applyScan(found: ChildSummary): Promise<ScanResult> {
    const child = { _id: found._id, code: found.code, name: found.name, classroom: found.classroom };
    const now = new Date();
    const { start, end } = todayRange(now);

    const today = await this.attendanceModel
      .findOne({ childId: child._id, date: { $gte: start, $lte: end } })
      .exec();

    if (!today) {
      const created = await this.attendanceModel.create({
        childId: child._id,
        date: now,
        status: 'present',
        checkInTime: now,
        checkOutTime: null,
      });
      return { action: 'check-in', message: `${child.name} checked in successfully.`, child, attendance: created };
    }

    const id = String((today as { _id: unknown })._id);
    if (today.status === 'absent' || !today.checkInTime) {
      const changes: Partial<Attendance> =
        today.status === 'absent'
          ? { status: 'present', checkInTime: now, checkOutTime: null }
          : { checkInTime: now };
      const updated = await this.save(id, changes);
      return { action: 'check-in', message: `${child.name} checked in successfully.`, child, attendance: updated };
    }

    if (!today.checkOutTime) {
      const updated = await this.save(id, { checkOutTime: now });
      return { action: 'check-out', message: `${child.name} checked out successfully.`, child, attendance: updated };
    }

    return {
      action: 'already-complete',
      message: `${child.name} already checked in and out today.`,
      child,
      attendance: today,
    };
  }

  private async save(id: string, changes: Partial<Attendance>) {
    const updated = await this.attendanceModel
      .findByIdAndUpdate(id, changes, { returnDocument: 'after' })
      .exec();
    if (!updated) throw new NotFoundException(RECORD_NOT_FOUND);
    return updated;
  }
}
