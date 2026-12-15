import { ArgumentMetadata, BadRequestException, Injectable, PipeTransform } from '@nestjs/common';

// Reads an optional "?since=2026-12-14T08:05:00.000Z" query as a Date.
// The parent's page asks "what changed after my last answer?" every few seconds (short polling),
// and the service then sends only the records changed after that moment.
// No value means "everything".
@Injectable()
export class SincePipe implements PipeTransform<string | undefined, Date | undefined> {
  transform(value: string | undefined, metadata: ArgumentMetadata): Date | undefined {
    if (value === undefined || value === '') return undefined;
    const moment = new Date(value);
    if (Number.isNaN(moment.getTime())) {
      throw new BadRequestException(`${metadata.data ?? 'since'} must be a date and time, got "${value}"`);
    }
    return moment;
  }
}
