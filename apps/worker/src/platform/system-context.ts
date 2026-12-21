import type { PrismaService } from './prisma.service';
import type { Prisma } from '../generated/prisma/client';

/**
 * Runs worker database work inside one interactive transaction with the
 * transaction-local system context required by RLS policies. set_config(...,
 * true) only lives for the current transaction, so it must be set inside the
 * same transaction as every dependent query.
 */
export async function withSystemContext<T>(
  prisma: PrismaService,
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(
      "SELECT set_config('app.current_user_id', '', true)",
    );
    await tx.$executeRawUnsafe(
      "SELECT set_config('app.current_merchant_id', '', true)",
    );
    await tx.$executeRawUnsafe(
      "SELECT set_config('app.is_admin', 'true', true)",
    );
    return operation(tx);
  });
}
