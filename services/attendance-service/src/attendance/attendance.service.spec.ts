import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Model } from 'mongoose';
import { createFakeAttendanceModel } from '../../test/helpers/fake-attendance-model.js';
import type { ChildrenClient, ChildSummary } from '../children-client/children.client.js';
import type { AuthUser } from '../common/auth/jwt-auth.guard.js';
import type { AttendanceGateway } from './attendance.gateway.js';
import { AttendanceService, dayRange, todayRange } from './attendance.service.js';
import type { Attendance } from './schemas/attendance.schema.js';

const mariam: ChildSummary = {
  _id: '665f1c2e9b1e8a0012345678',
  code: 'WWS-0001',
  name: 'Mariam',
  classroom: 'Butterflies',
  parentId: 'p1',
};
const MISSING_ID = '000000000000000000000000';
const teacher: AuthUser = { sub: 't1', role: 'teacher', name: 'Teacher' };
const parent: AuthUser = { sub: 'p1', role: 'parent', name: 'Parent' };

describe('AttendanceService', () => {
  let model: ReturnType<typeof createFakeAttendanceModel>;
  let children: { findByCode: ReturnType<typeof vi.fn>; findById: ReturnType<typeof vi.fn> };
  let gateway: { announce: ReturnType<typeof vi.fn> };
  let service: AttendanceService;

  const at = (iso: string) => vi.setSystemTime(new Date(iso));

  beforeEach(() => {
    vi.useFakeTimers();
    at('2026-12-14T08:00:00');
    model = createFakeAttendanceModel();
    children = {
      findByCode: vi.fn().mockResolvedValue(mariam),
      findById: vi.fn().mockResolvedValue(mariam),
    };
    gateway = { announce: vi.fn() };
    service = new AttendanceService(
      model as unknown as Model<Attendance>,
      children as unknown as ChildrenClient,
      gateway as unknown as AttendanceGateway,
    );
  });

  afterEach(() => vi.useRealTimers());

  describe('records made by hand', () => {
    it('creates a record with empty check-in and check-out times', async () => {
      const r = await service.create({ childId: 'c1', date: new Date(), status: 'absent' });
      expect(r).toMatchObject({ childId: 'c1', status: 'absent', checkInTime: null, checkOutTime: null });
    });

    it('lists all records newest first, or only one day', async () => {
      await service.create({ childId: 'c1', date: new Date('2026-12-10T09:00:00'), status: 'present' });
      await service.create({ childId: 'c2', date: new Date('2026-12-12T09:00:00'), status: 'absent' });
      await service.create({ childId: 'c1', date: new Date('2026-12-13T09:00:00'), status: 'absent' });
      const all = await service.findAll();
      expect(all.map((r) => r.childId)).toEqual(['c1', 'c2', 'c1']);
      const oneDay = await service.findAll(new Date('2026-12-12T00:00:00'));
      expect(oneDay.map((r) => r.childId)).toEqual(['c2']);
      expect(await service.findAll(new Date('2026-12-01T00:00:00'))).toEqual([]);
    });

    it('updates and deletes a record', async () => {
      const r = await service.create({ childId: 'c1', date: new Date(), status: 'absent' });
      const id = String(r._id);
      await expect(service.update(id, { status: 'present' })).resolves.toMatchObject({ status: 'present' });
      await expect(service.remove(id)).resolves.toMatchObject({ childId: 'c1' });
      expect(model.docs.size).toBe(0);
    });

    it('answers 404 for an id that does not exist', async () => {
      await expect(service.update(MISSING_ID, {})).rejects.toThrow(new NotFoundException('Record not found'));
      await expect(service.remove(MISSING_ID)).rejects.toThrow(NotFoundException);
    });
  });

  describe("one child's records", () => {
    beforeEach(async () => {
      await service.create({ childId: mariam._id, date: new Date(), status: 'present' });
      await service.create({ childId: 'someone-else', date: new Date(), status: 'present' });
    });

    it('staff see any child without asking children-service', async () => {
      await expect(service.findByChild(mariam._id, teacher, 'Bearer t')).resolves.toHaveLength(1);
      expect(children.findById).not.toHaveBeenCalled();
    });

    it("a parent's access is checked by children-service with the parent's token", async () => {
      await expect(service.findByChild(mariam._id, parent, 'Bearer p')).resolves.toHaveLength(1);
      expect(children.findById).toHaveBeenCalledWith(mariam._id, 'Bearer p');
    });

    it("a parent gets children-service's 403 for someone else's child", async () => {
      children.findById.mockRejectedValue(new ForbiddenException('You can only see your own children'));
      await expect(service.findByChild('someone-else', parent, 'Bearer p')).rejects.toThrow(ForbiddenException);
    });
  });

  describe('QR scan', () => {
    it('asks children-service for the code and passes the login token on', async () => {
      await service.scan('WWS-0001', 'Bearer teacher-token');
      expect(children.findByCode).toHaveBeenCalledWith('WWS-0001', 'Bearer teacher-token');
    });

    it('first scan of the day: creates a present record and checks in', async () => {
      const r = await service.scan('WWS-0001');
      expect(r.action).toBe('check-in');
      expect(r.message).toBe('Mariam checked in successfully.');
      expect(r.child).toEqual({ _id: mariam._id, code: 'WWS-0001', name: 'Mariam', classroom: 'Butterflies' });
      expect(r.attendance).toMatchObject({ childId: mariam._id, status: 'present', checkOutTime: null });
      expect(new Date(r.attendance.checkInTime!).toISOString()).toBe(new Date('2026-12-14T08:00:00').toISOString());
    });

    it('second scan: checks out', async () => {
      await service.scan('WWS-0001');
      at('2026-12-14T14:30:00');
      const r = await service.scan('WWS-0001');
      expect(r.action).toBe('check-out');
      expect(new Date(r.attendance.checkOutTime!).getHours()).toBe(14);
      expect(model.docs.size).toBe(1);
    });

    it('third scan: already complete, nothing changes', async () => {
      await service.scan('WWS-0001');
      at('2026-12-14T14:30:00');
      const out = await service.scan('WWS-0001');
      at('2026-12-14T15:00:00');
      const r = await service.scan('WWS-0001');
      expect(r.action).toBe('already-complete');
      expect(r.message).toBe('Mariam already checked in and out today.');
      expect(r.attendance.checkOutTime).toEqual(out.attendance.checkOutTime);
    });

    it('a child marked absent today becomes present and is checked in', async () => {
      await service.create({ childId: mariam._id, date: new Date('2026-12-14T07:00:00'), status: 'absent' });
      const r = await service.scan('WWS-0001');
      expect(r.action).toBe('check-in');
      expect(r.attendance).toMatchObject({ status: 'present', checkOutTime: null });
      expect(model.docs.size).toBe(1);
    });

    it('a present record without a check-in time gets one', async () => {
      await service.create({ childId: mariam._id, date: new Date('2026-12-14T07:00:00'), status: 'present' });
      const r = await service.scan('WWS-0001');
      expect(r.action).toBe('check-in');
      expect(r.attendance.checkInTime).not.toBeNull();
      expect(model.docs.size).toBe(1);
    });

    it("yesterday's record does not count: a new day starts with a new record", async () => {
      at('2026-12-13T08:00:00');
      await service.scan('WWS-0001');
      await service.scan('WWS-0001');
      at('2026-12-14T08:00:00');
      const r = await service.scan('WWS-0001');
      expect(r.action).toBe('check-in');
      expect(model.docs.size).toBe(2);
    });

    it('an unknown code creates nothing and announces nothing', async () => {
      children.findByCode.mockRejectedValue(new NotFoundException('No child found for code "NOPE"'));
      await expect(service.scan('NOPE')).rejects.toThrow('No child found for code "NOPE"');
      expect(model.docs.size).toBe(0);
      expect(gateway.announce).not.toHaveBeenCalled();
    });

    it("announces check-in and check-out live to the child's parent, but not repeats", async () => {
      const first = await service.scan('WWS-0001');
      const second = await service.scan('WWS-0001');
      await service.scan('WWS-0001');
      expect(gateway.announce.mock.calls).toEqual([
        [first, 'p1'],
        [second, 'p1'],
      ]);
    });
  });

  it("summary counts only today's records, without names or ids", async () => {
    at('2026-12-13T09:00:00');
    await service.create({ childId: 'old', date: new Date(), status: 'absent' });
    at('2026-12-14T08:00:00');
    await service.scan('WWS-0001'); // checked in, still here
    await service.create({ childId: 'c2', date: new Date(), status: 'absent' });
    const done = await service.create({ childId: 'c3', date: new Date(), status: 'present' });
    await service.update(String(done._id), { checkInTime: new Date(), checkOutTime: new Date() });

    const s = await service.summary(new Date('2026-12-14T15:00:00'));
    expect(s).toEqual({
      date: '2026-12-14',
      atNursery: 1,
      pickedUp: 1,
      absent: 1,
      total: 3,
      updatedAt: new Date('2026-12-14T15:00:00').toISOString(),
    });
  });

  it('dayRange covers the whole Cairo day (UTC+2 in December), whatever the server time zone', () => {
    const { start, end } = dayRange(new Date('2026-12-14T13:45:00'));
    expect(start.toISOString()).toBe('2026-12-13T22:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-14T21:59:59.999Z');
  });

  it('todayRange uses the Cairo day of an instant, even when UTC is still the day before', () => {
    // 22:30 UTC on 14 December is 00:30 on 15 December in Cairo.
    const { start, end } = todayRange(new Date('2026-12-14T22:30:00Z'));
    expect(start.toISOString()).toBe('2026-12-14T22:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-15T21:59:59.999Z');
  });
});
