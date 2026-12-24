import { nurseryDay, nurseryDayRange, nurseryDayText, startOfNurseryDay } from './nursery-day.js';

describe('nursery day (Cairo time)', () => {
  it('reads the Cairo calendar day of an instant', () => {
    expect(nurseryDay(new Date('2026-12-14T12:00:00Z'))).toEqual({ year: 2026, month: 12, day: 14 });
    // 22:30 UTC is already the next day in Cairo (UTC+2 in winter).
    expect(nurseryDay(new Date('2026-12-14T22:30:00Z'))).toEqual({ year: 2026, month: 12, day: 15 });
    // 21:59 UTC is still the same Cairo day.
    expect(nurseryDay(new Date('2026-12-14T21:59:59Z'))).toEqual({ year: 2026, month: 12, day: 14 });
  });

  it('starts a winter day at 22:00 UTC the evening before (UTC+2)', () => {
    expect(startOfNurseryDay({ year: 2026, month: 12, day: 14 }).toISOString()).toBe('2026-12-13T22:00:00.000Z');
  });

  it('starts a summer day at 21:00 UTC the evening before (UTC+3, daylight saving)', () => {
    expect(startOfNurseryDay({ year: 2026, month: 7, day: 15 }).toISOString()).toBe('2026-07-14T21:00:00.000Z');
  });

  it('ends a day one millisecond before the next one starts', () => {
    const { start, end } = nurseryDayRange({ year: 2026, month: 12, day: 31 });
    expect(start.toISOString()).toBe('2026-12-30T22:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-31T21:59:59.999Z');
  });

  it('writes the day as YYYY-MM-DD', () => {
    expect(nurseryDayText({ year: 2026, month: 1, day: 5 })).toBe('2026-01-05');
  });
});
