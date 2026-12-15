import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

// Every route needs a login by default (see AppAuthGuard). @Public() opts one route out,
// for example the health check or the numbers shown on a statically cached page.
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
