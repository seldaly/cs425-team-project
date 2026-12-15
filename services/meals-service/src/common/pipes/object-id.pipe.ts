import { ArgumentMetadata, BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { Types } from 'mongoose';

// Checks a route parameter is a MongoDB id before the database is asked, and names the parameter
// in the error: GET /meals/abc -> 400 "id must be a 24-character hex id".
// (Types.ObjectId.isValid alone also accepts any 12-character text, so the text must round-trip.)
@Injectable()
export class ObjectIdPipe implements PipeTransform<string, string> {
  transform(value: string, metadata: ArgumentMetadata): string {
    const valid = typeof value === 'string' && Types.ObjectId.isValid(value) && new Types.ObjectId(value).toHexString() === value.toLowerCase();
    if (!valid) throw new BadRequestException(`${metadata.data ?? 'id'} must be a 24-character hex id`);
    return value;
  }
}
