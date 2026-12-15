import { BadRequestException } from '@nestjs/common';
import { DayQueryPipe } from './day-query.pipe.js';
import { ObjectIdPipe } from './object-id.pipe.js';
import { SincePipe } from './since.pipe.js';

const param = (data: string) => ({ type: 'param' as const, data });
const query = (data: string) => ({ type: 'query' as const, data });

describe('ObjectIdPipe', () => {
  const pipe = new ObjectIdPipe();

  it('lets a 24-character hex id through', () => {
    expect(pipe.transform('665f1c2e9b1e8a0012345678', param('id'))).toBe('665f1c2e9b1e8a0012345678');
  });

  it.each(['abc', 'twelve chars', '665f1c2e9b1e8a001234567z', '665f1c2e9b1e8a00123456789', ''])('rejects "%s" and names the parameter', (value) => {
    expect(() => pipe.transform(value, param('childId'))).toThrow(new BadRequestException('childId must be a 24-character hex id'));
  });
});

describe('DayQueryPipe', () => {
  const pipe = new DayQueryPipe();

  it('turns a calendar day into midnight of that day', () => {
    const day = pipe.transform('2026-12-14', query('date'))!;
    expect([day.getFullYear(), day.getMonth(), day.getDate(), day.getHours()]).toEqual([2026, 11, 14, 0]);
  });

  it('accepts today and yesterday', () => {
    const now = new Date();
    const today = pipe.transform('today', query('date'))!;
    const yesterday = pipe.transform('Yesterday', query('date'))!;
    expect(today.getDate()).toBe(now.getDate());
    expect(Math.round((today.getTime() - yesterday.getTime()) / 3_600_000)).toBeGreaterThanOrEqual(23);
  });

  it('no value means no day filter', () => {
    expect(pipe.transform(undefined, query('date'))).toBeUndefined();
    expect(pipe.transform('', query('date'))).toBeUndefined();
  });

  it('knows leap years', () => {
    expect(pipe.transform('2028-02-29', query('date'))).toBeInstanceOf(Date);
    expect(() => pipe.transform('2027-02-29', query('date'))).toThrow(BadRequestException);
  });

  it.each(['14-12-2026', 'tomorrow', '2026-02-31', '2026-13-01', '2026-00-10', '2026-12-00', '2026-12-14T08:00'])('rejects %s and names the query', (value) => {
    expect(() => pipe.transform(value, query('date'))).toThrow(/date must be YYYY-MM-DD/);
  });
});

describe('SincePipe', () => {
  const pipe = new SincePipe();

  it('turns an ISO date and time into a Date', () => {
    expect(pipe.transform('2026-12-14T08:05:00.000Z', query('since'))!.toISOString()).toBe('2026-12-14T08:05:00.000Z');
  });

  it('no value means everything', () => {
    expect(pipe.transform(undefined, query('since'))).toBeUndefined();
    expect(pipe.transform('', query('since'))).toBeUndefined();
  });

  it('rejects text that is not a moment', () => {
    expect(() => pipe.transform('yesterday', query('since'))).toThrow(new BadRequestException('since must be a date and time, got "yesterday"'));
  });
});
