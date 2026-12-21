import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'markethub:isPublic';

/** Marks a route as callable without an access-token cookie. */
export const Public = (): MethodDecorator & ClassDecorator =>
  SetMetadata(IS_PUBLIC_KEY, true);
