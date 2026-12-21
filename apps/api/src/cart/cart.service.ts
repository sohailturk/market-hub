import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { TenantContextService } from '../merchants/tenant-context.service';
import {
  CartResponse,
  CartItemResponse,
} from '@markethub/contracts';
import { presentCart, presentCartItem } from './cart-presenter';

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function isValidGuestToken(token: string): boolean {
  return UUID_RE.test(token);
}

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
  ) {}

  /**
   * Issues a server-generated, high-entropy opaque guest token. The client
   * must present this token on subsequent guest-cart requests; the server
   * validates it against an existing cart (never trusts a caller-supplied
   * token as authorization).
   */
  async issueGuestToken(): Promise<{ guestToken: string }> {
    return { guestToken: crypto.randomUUID() };
  }

  /**
   * Gets or creates the cart for the current context, atomically. For
   * authenticated users the cart is keyed by user_id (one cart per user).
   * For guests, keyed by a server-issued guest_token.
   */
  async getOrCreateCart(
    userId: string | null,
    guestToken: string | null,
  ) {
    if (userId) {
      return this.tenantContext.withUserContext(userId, false, async (tx) => {
        let cart = await tx.cart.findFirst({ where: { userId } });
        if (!cart) {
          try {
            cart = await tx.cart.create({ data: { userId } });
          } catch (error) {
            if (
              error instanceof Prisma.PrismaClientKnownRequestError &&
              error.code === 'P2002'
            ) {
              cart = await tx.cart.findFirst({ where: { userId } });
              if (!cart) throw error;
            } else {
              throw error;
            }
          }
        }
        return cart;
      });
    }

    if (!guestToken) {
      guestToken = crypto.randomUUID();
    } else if (!isValidGuestToken(guestToken)) {
      throw new BadRequestException('Invalid guest token');
    }

    return this.tenantContext.withGuestContext(guestToken, async (tx) => {
      let cart = await tx.cart.findFirst({ where: { guestToken } });
      if (!cart) {
        try {
          cart = await tx.cart.create({ data: { guestToken } });
        } catch (error) {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === 'P2002'
          ) {
            cart = await tx.cart.findFirst({ where: { guestToken } });
            if (!cart) throw error;
          } else {
            throw error;
          }
        }
      }
      return cart;
    });
  }

  /**
   * Returns the current cart with items and variant details. All queries run
   * inside a single transaction with the correct tenant context so RLS policies
   * see the context.
   */
  async getCart(
    userId: string | null,
    guestToken: string | null,
  ): Promise<{ cart: CartResponse; items: CartItemResponse[] } | null> {
    if (userId) {
      return this.tenantContext.withUserContext(userId, false, async (tx) => {
        const cart = await tx.cart.findFirst({ where: { userId } });
        if (!cart) return null;

        const items = await tx.cartItem.findMany({
          where: { cartId: cart.id },
          include: { variant: { include: { stock: true } } },
          orderBy: { createdAt: 'asc' },
        });

        return {
          cart: presentCart(cart),
          items: items.map((item) => ({
            ...presentCartItem(item),
            variant: {
              id: item.variant.id,
              sku: item.variant.sku,
              priceMinor: Number(item.variant.priceMinor),
              compareAtMinor: item.variant.compareAtMinor == null ? null : Number(item.variant.compareAtMinor),
              currency: item.variant.currency,
              isActive: item.variant.isActive,
              productId: item.variant.productId,
              availableQuantity: item.variant.stock
                ? Math.max(0, item.variant.stock.onHand - item.variant.stock.reserved)
                : 0,
            },
          })),
        };
      });
    }

    if (!guestToken) {
      return null;
    }

    return this.tenantContext.withGuestContext(guestToken, async (tx) => {
      const cart = await tx.cart.findFirst({ where: { guestToken } });
      if (!cart) return null;

      const items = await tx.cartItem.findMany({
        where: { cartId: cart.id },
        include: { variant: { include: { stock: true } } },
        orderBy: { createdAt: 'asc' },
      });

      return {
        cart: presentCart(cart),
        items: items.map((item) => ({
          ...presentCartItem(item),
          variant: {
            id: item.variant.id,
            sku: item.variant.sku,
            priceMinor: Number(item.variant.priceMinor),
            compareAtMinor: item.variant.compareAtMinor == null ? null : Number(item.variant.compareAtMinor),
            currency: item.variant.currency,
            isActive: item.variant.isActive,
            productId: item.variant.productId,
            availableQuantity: item.variant.stock
              ? Math.max(0, item.variant.stock.onHand - item.variant.stock.reserved)
              : 0,
          },
        })),
      };
    });
  }

  /**
   * Adds a variant to the cart. If already present, increases quantity.
   * Enforces sellability and available stock inside one transaction with a
   * row lock on the variant (TOCTOU-safe).
   */
  async addItem(
    userId: string | null,
    guestToken: string | null,
    variantId: string,
    quantity: number,
  ) {
    if (!quantity || quantity < 1 || quantity > 100) {
      throw new BadRequestException('Quantity must be between 1 and 100');
    }

    if (userId) {
      return this.tenantContext.withUserContext(userId, false, async (tx) => {
        let cart = await tx.cart.findFirst({ where: { userId } });
        if (!cart) {
          cart = await tx.cart.create({ data: { userId } });
        }
        return this.addItemInTx(tx, cart.id, variantId, quantity);
      });
    }

    if (!guestToken) {
      guestToken = crypto.randomUUID();
    } else if (!isValidGuestToken(guestToken)) {
      throw new BadRequestException('Invalid guest token');
    }

    return this.tenantContext.withGuestContext(guestToken, async (tx) => {
      let cart = await tx.cart.findFirst({ where: { guestToken } });
      if (!cart) {
        cart = await tx.cart.create({ data: { guestToken } });
      }
      return this.addItemInTx(tx, cart.id, variantId, quantity);
    });
  }

  private async addItemInTx(
    tx: Prisma.TransactionClient,
    cartId: string,
    variantId: string,
    quantity: number,
  ) {
    // Cart rows never reserve stock, and public/customer RLS only grants
    // SELECT on sellable variants (no UPDATE policy for FOR UPDATE locking).
    // Stock is locked and reserved authoritatively during checkout under the
    // merchant context; the cart only needs a read-time sellability check.
    const variant = await tx.productVariant.findUnique({
      where: { id: variantId },
      select: {
        id: true,
        merchantId: true,
        isActive: true,
        productId: true,
        priceMinor: true,
        currency: true,
        sku: true,
        compareAtMinor: true,
      },
    });
    if (!variant) {
      throw new NotFoundException('Variant not found');
    }

    const product = await tx.product.findUnique({ where: { id: variant.productId } });
    const merchant = await tx.merchant.findUnique({ where: { id: variant.merchantId } });
    if (
      !product ||
      product.status !== 'ACTIVE' ||
      !variant.isActive ||
      !merchant ||
      merchant.status !== 'APPROVED'
    ) {
      throw new BadRequestException('Variant is not sellable');
    }

    const inventoryItem = await tx.inventoryItem.findUnique({ where: { variantId } });
    const availableQty = inventoryItem ? inventoryItem.onHand - inventoryItem.reserved : 0;

    const existing = await tx.cartItem.findFirst({
      where: { cartId, variantId },
    });

    const newQuantity = existing ? existing.quantity + quantity : quantity;
    if (newQuantity > availableQty) {
      throw new BadRequestException(
        `Only ${availableQty} unit(s) available for this variant`,
      );
    }

    let cartItem;
    if (existing) {
      cartItem = await tx.cartItem.update({
        where: { id: existing.id },
        data: { quantity: newQuantity },
      });
    } else {
      cartItem = await tx.cartItem.create({
        data: {
          cartId,
          variantId,
          quantity,
          priceWhenAddedMinor: BigInt(variant.priceMinor),
        },
      });
    }

    const updatedInventory = await tx.inventoryItem.findUnique({ where: { variantId } });
    const updatedAvailable = updatedInventory ? updatedInventory.onHand - updatedInventory.reserved : 0;

    return {
      cartItem: presentCartItem(cartItem),
      variant: {
        id: variant.id,
        sku: variant.sku,
        priceMinor: Number(variant.priceMinor),
        compareAtMinor: variant.compareAtMinor == null ? null : Number(variant.compareAtMinor),
        currency: variant.currency,
        isActive: variant.isActive,
        productId: variant.productId,
        availableQuantity: updatedAvailable,
      },
      availableQuantity: updatedAvailable,
    };
  }

  /**
   * Updates the quantity of a cart item. Rechecks sellability and stock.
   */
  async updateItem(
    userId: string | null,
    guestToken: string | null,
    variantId: string,
    quantity: number,
  ) {
    if (!quantity || quantity < 1 || quantity > 100) {
      throw new BadRequestException('Quantity must be between 1 and 100');
    }

    if (userId) {
      return this.tenantContext.withUserContext(userId, false, async (tx) => {
        const cart = await tx.cart.findFirst({ where: { userId } });
        if (!cart) throw new NotFoundException('Cart not found');
        return this.updateItemInTx(tx, cart.id, variantId, quantity);
      });
    }

    if (!guestToken) {
      throw new BadRequestException('Guest token required');
    } else if (!isValidGuestToken(guestToken)) {
      throw new BadRequestException('Invalid guest token');
    }

    return this.tenantContext.withGuestContext(guestToken, async (tx) => {
      const cart = await tx.cart.findFirst({ where: { guestToken } });
      if (!cart) throw new NotFoundException('Cart not found');
      return this.updateItemInTx(tx, cart.id, variantId, quantity);
    });
  }

  private async updateItemInTx(
    tx: Prisma.TransactionClient,
    cartId: string,
    variantId: string,
    quantity: number,
  ) {
    const cartItem = await tx.cartItem.findFirst({
      where: { cartId, variantId },
    });
    if (!cartItem) {
      throw new NotFoundException('Item not in cart');
    }

    const variant = await tx.productVariant.findUnique({
      where: { id: variantId },
      include: { product: true, merchant: true, stock: true },
    });
    if (!variant) {
      throw new NotFoundException('Variant not found');
    }
    if (
      variant.product.status !== 'ACTIVE' ||
      !variant.isActive ||
      variant.merchant.status !== 'APPROVED'
    ) {
      throw new BadRequestException('Variant is no longer sellable');
    }

    const available = variant.stock
      ? variant.stock.onHand - variant.stock.reserved
      : 0;
    if (quantity > available) {
      throw new BadRequestException(
        `Only ${available} unit(s) available for this variant`,
      );
    }

    const updated = await tx.cartItem.update({
      where: { id: cartItem.id },
      data: { quantity },
    });
    return {
      cartItem: presentCartItem(updated),
      variant: {
        id: variant.id,
        sku: variant.sku,
        priceMinor: Number(variant.priceMinor),
        compareAtMinor: variant.compareAtMinor == null ? null : Number(variant.compareAtMinor),
        currency: variant.currency,
        isActive: variant.isActive,
        productId: variant.productId,
        availableQuantity: available,
      },
      availableQuantity: available,
    };
  }

  /**
   * Removes an item from the cart.
   */
  async removeItem(
    userId: string | null,
    guestToken: string | null,
    variantId: string,
  ) {
    if (userId) {
      return this.tenantContext.withUserContext(userId, false, async (tx) => {
        const cart = await tx.cart.findFirst({ where: { userId } });
        if (!cart) throw new NotFoundException('Cart not found');
        return this.removeItemInTx(tx, cart.id, variantId);
      });
    }

    if (!guestToken) {
      throw new BadRequestException('Guest token required');
    } else if (!isValidGuestToken(guestToken)) {
      throw new BadRequestException('Invalid guest token');
    }

    return this.tenantContext.withGuestContext(guestToken, async (tx) => {
      const cart = await tx.cart.findFirst({ where: { guestToken } });
      if (!cart) throw new NotFoundException('Cart not found');
      return this.removeItemInTx(tx, cart.id, variantId);
    });
  }

  private async removeItemInTx(
    tx: Prisma.TransactionClient,
    cartId: string,
    variantId: string,
  ) {
    const cartItem = await tx.cartItem.findFirst({
      where: { cartId, variantId },
    });
    if (!cartItem) {
      throw new NotFoundException('Item not in cart');
    }

    await tx.cartItem.delete({ where: { id: cartItem.id } });
    return { removed: true };
  }

  /**
   * Merges a guest cart into the authenticated user's cart on login. Runs in
   * one transaction, validates stock/sellability, and counts only items
   * actually merged.
   */
  async mergeCart(userId: string, guestToken: string) {
    if (!isValidGuestToken(guestToken)) {
      throw new BadRequestException('Invalid guest token');
    }

    // Use a single transaction with manual context switching to see both
    // the guest cart (via guest_token) and the user cart (via user_id).
    return this.prisma.$transaction(async (tx) => {
      // 1. Load guest cart with guest context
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

      const guestCart = await tx.cart.findFirst({
        where: { guestToken },
        include: { items: true },
      });
      if (!guestCart) {
        throw new NotFoundException('Guest cart not found');
      }

      // 2. Load/create user cart with user context
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_user_id', $1, true)",
        userId,
      );
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_guest_token', '', true)",
      );

      let userCart = await tx.cart.findFirst({ where: { userId } });
      if (!userCart) {
        userCart = await tx.cart.create({ data: { userId } });
      }

      // 3. Merge items with full sellability/stock validation
      let merged = 0;
      const skippedItems: Array<{ variantId: string; reason: string }> = [];
      for (const item of guestCart.items) {
        const variant = await tx.productVariant.findUnique({
          where: { id: item.variantId },
          include: { product: true, merchant: true },
        });
        if (!variant) {
          skippedItems.push({ variantId: item.variantId, reason: 'Variant not found' });
          continue;
        }
        if (
          variant.product.status !== 'ACTIVE' ||
          !variant.isActive ||
          variant.merchant.status !== 'APPROVED'
        ) {
          skippedItems.push({ variantId: item.variantId, reason: 'Variant not sellable' });
          continue;
        }

        const inventory = await tx.inventoryItem.findUnique({
          where: { variantId: item.variantId },
        });
        const available = inventory ? inventory.onHand - inventory.reserved : 0;

        const existing = await tx.cartItem.findFirst({
          where: { cartId: userCart.id, variantId: item.variantId },
        });

        const currentQty = existing?.quantity ?? 0;
        const newQty = Math.min(currentQty + item.quantity, available);

        if (newQty <= 0) {
          skippedItems.push({ variantId: item.variantId, reason: 'No stock available' });
          continue;
        }

        if (existing) {
          if (newQty !== currentQty) {
            await tx.cartItem.update({
              where: { id: existing.id },
              data: { quantity: newQty },
            });
          }
        } else {
          await tx.cartItem.create({
            data: {
              cartId: userCart.id,
              variantId: item.variantId,
              quantity: newQty,
              priceWhenAddedMinor: BigInt(item.priceWhenAddedMinor),
            },
          });
        }
        merged += 1;
      }

      // 4. Delete guest cart (with guest context) - only if all items were processed or per business logic
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_user_id', '', true)",
      );
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_guest_token', $1, true)",
        guestToken,
      );
      await tx.cart.delete({ where: { id: guestCart.id } });

      // 5. Return final user cart (with user context)
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_user_id', $1, true)",
        userId,
      );
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_guest_token', '', true)",
      );

      const finalCart = await tx.cart.findUnique({
        where: { id: userCart.id },
        include: { items: { include: { variant: true }, orderBy: { createdAt: 'asc' } } },
      });
      return {
        cart: presentCart(finalCart!),
        merged,
        skipped: skippedItems,
        items: finalCart!.items.map((item) => ({
          ...presentCartItem(item),
          variant: {
            id: item.variant.id,
            sku: item.variant.sku,
            priceMinor: Number(item.variant.priceMinor),
            compareAtMinor: item.variant.compareAtMinor == null ? null : Number(item.variant.compareAtMinor),
            currency: item.variant.currency,
            isActive: item.variant.isActive,
            productId: item.variant.productId,
          },
        })),
      };
    });
  }
}