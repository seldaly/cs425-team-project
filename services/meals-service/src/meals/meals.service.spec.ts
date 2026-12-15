import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../common/auth/jwt-auth.guard.js';
import { dayRange, MealsService } from './meals.service.js';

const teacher: AuthUser = { sub: 't1', role: 'teacher', name: 'Miss Noor' };
const parent: AuthUser = { sub: 'p1', role: 'parent', name: 'Parent' };

function setup() {
  const exec = vi.fn().mockResolvedValue([]);
  const sort = vi.fn(() => ({ exec }));
  const model = {
    create: vi.fn(async (d: object) => d),
    find: vi.fn(() => ({ sort, exec })),
    findByIdAndUpdate: vi.fn(() => ({ exec: vi.fn().mockResolvedValue(null) })),
    findByIdAndDelete: vi.fn(() => ({ exec: vi.fn().mockResolvedValue(null) })),
  };
  const children = { requireChild: vi.fn().mockResolvedValue({ _id: 'c1' }) };
  const service = new MealsService(model as never, children as never);
  return { service, model, children, exec };
}

describe('MealsService', () => {
  it('checks the child with children-service and stores the teacher name', async () => {
    const { service, children, model } = setup();
    await service.create(
      { childId: 'c1', mealType: 'lunch', food: 'Rice', amount: 'all' },
      teacher,
      'Bearer x',
    );
    expect(children.requireChild).toHaveBeenCalledWith('c1', 'Bearer x');
    expect(model.create).toHaveBeenCalledWith(
      expect.objectContaining({ recordedBy: 'Miss Noor', notes: '', eatenAt: expect.any(Date) }),
    );
  });

  it('does not save a meal when children-service refuses the child', async () => {
    const { service, children, model } = setup();
    children.requireChild.mockRejectedValue(new NotFoundException('Child not found'));
    await expect(
      service.create({ childId: 'zz', mealType: 'snack', food: 'Apple', amount: 'some' }, teacher),
    ).rejects.toThrow(NotFoundException);
    expect(model.create).not.toHaveBeenCalled();
  });

  it('asks children-service for a parent, and passes its 403 on', async () => {
    const { service, children, model } = setup();
    children.requireChild.mockRejectedValue(new ForbiddenException());
    await expect(service.findByChild('c1', parent, 'Bearer p')).rejects.toThrow(ForbiddenException);
    expect(model.find).not.toHaveBeenCalled();
  });

  it('does not ask children-service for a teacher, and filters by since', async () => {
    const { service, children, model } = setup();
    const since = new Date('2026-12-14T08:00:00Z');
    await service.findByChild('c1', teacher, 'Bearer t', undefined, since);
    expect(children.requireChild).not.toHaveBeenCalled();
    expect(model.find).toHaveBeenCalledWith({ childId: 'c1', updatedAt: { $gt: since } });
  });

  it('counts today\'s meals by type', async () => {
    const { service, exec } = setup();
    exec.mockResolvedValue([{ mealType: 'lunch' }, { mealType: 'lunch' }, { mealType: 'snack' }]);
    const s = await service.summary(new Date(2026, 11, 14, 10));
    expect(s).toMatchObject({ date: '2026-12-14', breakfast: 0, lunch: 2, snack: 1, total: 3 });
  });

  it('answers 404 when changing or deleting an unknown meal', async () => {
    const { service } = setup();
    await expect(service.update('665f1c2e9b1e8a0012345678', {})).rejects.toThrow(NotFoundException);
    await expect(service.remove('665f1c2e9b1e8a0012345678')).rejects.toThrow(NotFoundException);
  });

  it('dayRange covers the whole day', () => {
    const { start, end } = dayRange(new Date(2026, 11, 14, 15, 30));
    expect([start.getHours(), end.getHours(), end.getMinutes()]).toEqual([0, 23, 59]);
  });
});
