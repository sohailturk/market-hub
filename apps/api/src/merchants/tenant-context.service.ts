import { Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import type { Prisma } from '../generated/prisma/client';

/**
 * Sets the transaction-local PostgreSQL session variables used by RLS
 * policies. Context is always set with set_config(..., true) inside the same
 * interactive transaction as the queries that depend on it, so it cannot leak
 * through pooled connections and is present for every merchant-scoped query.
 *
 * The tenant identity is derived from the authenticated user's MerchantMember
 * record, never from caller input. Public (no-tenant) reads do not set any
 * merchant context and rely on the public-readable RLS clauses instead.
 */
@Injectable()
export class TenantContextService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Runs `operation` inside an interactive transaction with user-scoped tenant
   * context (current_user_id + is_admin; current_merchant_id cleared). Use for
   * platform-level and customer-scoped operations.
   */
  async withUserContext<T>(
    userId: string,
    isAdmin: boolean,
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_user_id', $1, true)",
        userId,
      );
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.is_admin', $1, true)",
        isAdmin ? 'true' : 'false',
      );
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_merchant_id', '', true)",
      );
      return operation(tx);
    });
  }

  /**
   * Runs `operation` inside an interactive transaction with merchant-scoped
   * tenant context (current_user_id + current_merchant_id + is_admin). Use for
   * every merchant-owned operation. The merchant is validated against the
   * caller's membership by the caller before this is invoked.
   */
  async withMerchantContext<T>(
    userId: string,
    merchantId: string,
    isAdmin: boolean,
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_user_id', $1, true)",
        userId,
      );
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_merchant_id', $1, true)",
        merchantId,
      );
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.is_admin', $1, true)",
        isAdmin ? 'true' : 'false',
      );
      return operation(tx);
    });
  }

  /**
   * Switches the merchant scope inside an already-open transaction after the
   * caller has verified the actor's membership. Context remains transaction-local.
   */
  async setMerchantContextInTx(
    tx: Prisma.TransactionClient,
    merchantId: string,
  ): Promise<void> {
    await tx.$executeRawUnsafe(
      "SELECT set_config('app.current_merchant_id', $1, true)",
      merchantId,
    );
  }

  /**
   * Runs `operation` inside an interactive transaction with no tenant context
   * at all (all settings cleared). Use only for platform-wide public reads
   * that are served by the public-readable RLS clauses.
   */
  async withNoTenantContext<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_user_id', '', true)",
      );
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_merchant_id', '', true)",
      );
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.is_admin', 'false', true)",
      );
      return operation(tx);
    });
  }

  /**
   * Runs `operation` inside an interactive transaction with guest cart context
   * (app.current_guest_token). Use for guest cart operations where there is no
   * authenticated user.
   */
  async withGuestContext<T>(
    guestToken: string,
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_user_id', '', true)",
      );
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_merchant_id', '', true)",
      );
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.is_admin', 'false', true)",
      );
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_guest_token', $1, true)",
        guestToken,
      );
      return operation(tx);
    });
  }

  // Backward-compatible aliases removed: set_config(..., true) is
  // transaction-local, so calling these outside an interactive transaction
  // sets context that vanishes at statement end. Use withUserContext /
  // withMerchantContext / withGuestContext / withNoTenantContext instead so
  // context is guaranteed to be transaction-local (Issue 32).
}
