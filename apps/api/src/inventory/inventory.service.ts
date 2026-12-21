import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { Prisma } from '../generated/prisma/client';
import {
  InventoryAdjustInput,
  InventoryItemResponse,
  StockMovementResponse,
} from '@markethub/contracts';
import { TenantContextService } from '../merchants/tenant-context.service';
import {
  presentInventoryItem,
  presentStockMovement,
} from './inventory-presenter';

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
  ) {}

  /**
   * Adjusts stock for a variant. The actor must be an owner of the variant's
   * merchant. Uses an atomic conditional update inside one transaction so
   * concurrent adjustments cannot lose updates and stock never goes negative;
   * the StockMovement row is written in the same transaction so every change
   * is explained (AGENTS.md §9).
   */
  async adjustStock(
    actorId: string,
    variantId: string,
    input: Omit<InventoryAdjustInput, 'variantId'>,
  ): Promise<{ inventory: InventoryItemResponse; movement: StockMovementResponse }> {
    if (input.delta === 0) {
      throw new BadRequestException('Stock adjustment delta must be non-zero');
    }

    return this.tenantContext.withUserContext(
      actorId,
      false,
      async (tx) => {
        const variant = await tx.productVariant.findUnique({
          where: { id: variantId },
          include: { product: true, merchant: true },
        });
        if (!variant) {
          throw new NotFoundException('Variant not found');
        }

        // Only the owning merchant's OWNER can adjust stock.
        const member = await tx.merchantMember.findFirst({
          where: { merchantId: variant.merchantId, userId: actorId, role: 'OWNER' },
        });
        if (!member) {
          throw new ForbiddenException('Only merchant owners can adjust stock');
        }

        if (variant.product.status !== 'ACTIVE') {
          throw new BadRequestException('Cannot adjust stock for a non-active product');
        }
        if (!variant.isActive) {
          throw new BadRequestException('Cannot adjust stock for an inactive variant');
        }
        if (variant.merchant.status !== 'APPROVED') {
          throw new BadRequestException('Cannot adjust stock for a non-approved merchant');
        }

        await this.tenantContext.setMerchantContextInTx(tx, variant.merchantId);

        // Ensure an inventory row exists (lazy creation per OPEN-INV-1). The
        // unique index on (variant_id, merchant_id) makes concurrent creation
        // safe: one transaction wins, the other waits on the row lock.
        let inventory = await tx.inventoryItem.findUnique({ where: { variantId } });
        if (!inventory) {
          try {
            inventory = await tx.inventoryItem.create({
              data: {
                variantId,
                merchantId: variant.merchantId,
                onHand: 0,
                reserved: 0,
              },
            });
          } catch (error) {
            if (
              error instanceof Prisma.PrismaClientKnownRequestError &&
              error.code === 'P2002'
            ) {
              inventory = await tx.inventoryItem.findUnique({ where: { variantId } });
              if (!inventory) throw error;
            } else {
              throw error;
            }
          }
        }

        // Atomic conditional update: never decrement based only on a prior
        // read. The WHERE clause guarantees on_hand stays >= 0 and
        // on_hand >= reserved (DB CHECK constraint also enforces it).
        const updated = await tx.$queryRawUnsafe<{ onHand: number; reserved: number; version: number }[]>(
          `UPDATE "InventoryItem"
           SET "on_hand" = "on_hand" + $2,
               "version" = "version" + 1,
               "updated_at" = NOW()
           WHERE "variant_id" = $1
             AND ("on_hand" + $2) >= 0
             AND ("on_hand" + $2) >= "reserved"
           RETURNING "on_hand", "reserved", "version"`,
          variantId,
          input.delta,
        );

        if (updated.length === 0) {
          throw new BadRequestException(
            'Adjustment would make on_hand negative or below reserved stock',
          );
        }

        const refreshed = await tx.inventoryItem.findUnique({ where: { variantId } });
        const movement = await tx.stockMovement.create({
          data: {
            variantId,
            merchantId: variant.merchantId,
            delta: input.delta,
            reason: input.reason,
            refType: input.refType ?? null,
            refId: input.refId ?? null,
            actorId,
          },
        });

        return {
          inventory: presentInventoryItem(refreshed!),
          movement: presentStockMovement(movement),
        };
      },
    );
  }

  async getInventory(
    variantId: string,
    actorId: string,
  ): Promise<{ variant: { merchantId: string }; inventory: { onHand: number; reserved: number } | null }> {
    return this.tenantContext.withUserContext(
      actorId,
      false,
      async (tx) => {
        const variant = await tx.productVariant.findUnique({
          where: { id: variantId },
          select: { id: true, merchantId: true, product: { select: { status: true } }, isActive: true, merchant: { select: { status: true } } },
        });
        if (!variant) {
          throw new NotFoundException('Variant not found');
        }

        // Verify the caller is a member of the variant's merchant before
        // exposing stock levels (cross-tenant read denial).
        const member = await tx.merchantMember.findFirst({
          where: { merchantId: variant.merchantId, userId: actorId },
        });
        if (!member) {
          throw new ForbiddenException('You are not a member of this merchant');
        }

        await this.tenantContext.setMerchantContextInTx(tx, variant.merchantId);

        const inventory = await tx.inventoryItem.findUnique({
          where: { variantId },
        });
        return {
          variant: { merchantId: variant.merchantId },
          inventory: inventory
            ? { onHand: inventory.onHand, reserved: inventory.reserved }
            : null,
        };
      },
    );
  }

  async listMovements(
    variantId: string,
    actorId: string,
    query: { cursor?: string; limit: number } = { cursor: undefined, limit: 20 },
  ): Promise<{ movements: StockMovementResponse[]; nextCursor: string | null }> {
    return this.tenantContext.withUserContext(
      actorId,
      false,
      async (tx) => {
        const variant = await tx.productVariant.findUnique({
          where: { id: variantId },
          select: { id: true, merchantId: true, product: { select: { status: true } }, isActive: true, merchant: { select: { status: true } } },
        });
        if (!variant) {
          throw new NotFoundException('Variant not found');
        }

        const member = await tx.merchantMember.findFirst({
          where: { merchantId: variant.merchantId, userId: actorId },
        });
        if (!member) {
          throw new ForbiddenException('You are not a member of this merchant');
        }

        await this.tenantContext.setMerchantContextInTx(tx, variant.merchantId);

        const { cursor, limit } = query;
        const where: Record<string, unknown> = { variantId };
        if (cursor) where.id = { lt: cursor };

        const take = limit + 1;
        const rows = await tx.stockMovement.findMany({
          where,
          take,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        });
        const result = rows.slice(0, limit);
        return {
          movements: result.map(presentStockMovement),
          nextCursor: rows.length > limit ? result[result.length - 1]!.id : null,
        };
      },
    );
  }
}
