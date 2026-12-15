import { ArgumentMetadata, BadRequestException, Injectable, PipeTransform } from '@nestjs/common';

const daysInMonth = (year: number, month: number) => new Date(year, month, 0).getDate(); // month is 1 to 12

// Reads an optional "?date=" query as midnight of that day (server time). It accepts
//   2026-12-14   a calendar day
//   today        the day the request arrives
//   yesterday    the day before
// and nothing at all, which means "no day filter". Anything else is a 400 that names the query.
@Injectable()
export class DayQueryPipe implements PipeTransform<string | undefined, Date | undefined> {
  transform(value: string | undefined, metadata: ArgumentMetadata): Date | undefined {
    if (value === undefined || value === '') return undefined;
    const name = metadata.data ?? 'date';
    const word = value.toLowerCase();
    if (word === 'today' || word === 'yesterday') {
      const now = new Date();
      return new Date(now.getFullYear(), now.getMonth(), now.getDate() - (word === 'yesterday' ? 1 : 0));
    }
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    const [year, month, day] = parts ? parts.slice(1).map(Number) : [0, 0, 0];
    if (!parts || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
      throw new BadRequestException(`${name} must be YYYY-MM-DD, "today" or "yesterday", got "${value}"`);
    }
    return new Date(year, month - 1, day);
  }
}
