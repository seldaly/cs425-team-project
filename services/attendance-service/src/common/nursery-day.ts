// The nursery's day is a Cairo day, whatever time zone the server runs in.
// Vercel (and most hosts) run in UTC and do not let a project set TZ, so "today" used to be
// the UTC day: 02:00 to 02:00 Cairo time in winter, 03:00 to 03:00 in summer.
// These helpers read the Cairo clock directly (Intl knows Egypt's daylight saving time).
export const NURSERY_TZ = 'Africa/Cairo';

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: NURSERY_TZ,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

export interface CalendarDay {
  year: number;
  month: number; // 1 to 12
  day: number;
}

// The Cairo wall clock at an instant, as numbers.
function wallClock(instant: Date) {
  const get: Record<string, number> = {};
  for (const p of clock.formatToParts(instant)) {
    if (p.type !== 'literal') get[p.type] = Number(p.value);
  }
  return get;
}

// How far Cairo is ahead of UTC at this instant, in milliseconds (2 or 3 hours).
function offsetMs(instant: Date): number {
  const w = wallClock(instant);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

// Which Cairo calendar day an instant falls on.
export function nurseryDay(instant: Date): CalendarDay {
  const w = wallClock(instant);
  return { year: w.year, month: w.month, day: w.day };
}

// The instant when a Cairo calendar day starts (its 00:00 in Cairo).
export function startOfNurseryDay({ year, month, day }: CalendarDay): Date {
  const wall = Date.UTC(year, month - 1, day); // that wall time read as if it were UTC
  let instant = wall - offsetMs(new Date(wall));
  instant = wall - offsetMs(new Date(instant)); // second pass: the offset at the real instant
  return new Date(instant);
}

// 00:00:00.000 to 23:59:59.999 of a Cairo calendar day.
export function nurseryDayRange(d: CalendarDay): { start: Date; end: Date } {
  const start = startOfNurseryDay(d);
  const end = new Date(startOfNurseryDay({ year: d.year, month: d.month, day: d.day + 1 }).getTime() - 1);
  return { start, end };
}

// "2026-12-14" for a Cairo day.
export function nurseryDayText(d: CalendarDay): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.year}-${pad(d.month)}-${pad(d.day)}`;
}
