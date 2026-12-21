import type { AuthUser } from '@markethub/contracts';
import type { User } from '../generated/prisma/client';

export type UserRecord = Pick<
  User,
  | 'id'
  | 'email'
  | 'fullName'
  | 'phone'
  | 'platformRole'
  | 'emailVerifiedAt'
  | 'status'
  | 'createdAt'
>;

export function toAuthUser(user: UserRecord): AuthUser {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    platformRole: user.platformRole === 'ADMIN' ? 'ADMIN' : 'CUSTOMER',
    emailVerifiedAt: user.emailVerifiedAt
      ? user.emailVerifiedAt.toISOString()
      : null,
    status: user.status as AuthUser['status'],
    createdAt: user.createdAt.toISOString(),
  };
}
