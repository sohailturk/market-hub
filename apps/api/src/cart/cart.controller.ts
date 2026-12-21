import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Patch,
  Delete,
  Req,
  ForbiddenException,
} from '@nestjs/common';
import { Public } from '../common/http/public.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  addToCartSchema,
  updateCartItemSchema,
  mergeCartSchema,
  type AddToCartInput,
  type UpdateCartItemInput,
  type MergeCartInput,
} from '@markethub/contracts';
import { AuthenticatedUser } from '../identity/current-user.decorator';
import { CartService } from './cart.service';
import { presentCart, presentCartItem } from './cart-presenter';
import { RequestLike } from '../common/http/http';

function getUserFromReq(req: RequestLike): AuthenticatedUser | null {
  const user = (req as { user?: AuthenticatedUser }).user;
  return user ?? null;
}

function guestTokenFromReq(req: RequestLike): string | null {
  const gt = req.headers['x-guest-token'];
  if (Array.isArray(gt)) return gt[0] ?? null;
  return gt ?? null;
}

@Controller('cart')
export class CartController {
  constructor(private readonly cart: CartService) {}

  @Post('guest-token')
  @Public()
  @HttpCode(HttpStatus.CREATED)
  async issueGuestToken() {
    return this.cart.issueGuestToken();
  }

  @Get()
  @Public()
  async getCart(@Req() req: RequestLike) {
    const user = getUserFromReq(req);
    const userId = user?.userId ?? null;
    const guestToken = user ? null : guestTokenFromReq(req);
    if (!guestToken && !userId) {
      throw new ForbiddenException('Authentication or guest token required');
    }

    const result = await this.cart.getCart(userId, guestToken);
    if (!result) {
      return { id: null, userId, guestToken: null, items: [], createdAt: null, updatedAt: null };
    }
    // Flat contract shape (cartWithItemsSchema): cart fields + variant-enriched items.
    return {
      ...presentCart(result.cart),
      items: result.items,
    };
  }

  @Post('items')
  @Public()
  @HttpCode(HttpStatus.OK)
  async addItem(
    @Req() req: RequestLike,
    @Body(new ZodValidationPipe(addToCartSchema)) input: AddToCartInput,
  ) {
    const user = getUserFromReq(req);
    const userId = user?.userId ?? null;
    const guestToken = user ? null : guestTokenFromReq(req);
    if (!guestToken && !userId) {
      throw new ForbiddenException('Authentication or guest token required');
    }

    const result = await this.cart.addItem(
      userId,
      guestToken,
      input.variantId,
      input.quantity,
    );
    return {
      cartItem: {
        ...presentCartItem(result.cartItem),
        variant: result.variant,
      },
    };
  }

  @Patch('items/:variantId')
  @Public()
  async updateItem(
    @Req() req: RequestLike,
    @Param('variantId') variantId: string,
    @Body(new ZodValidationPipe(updateCartItemSchema)) input: UpdateCartItemInput,
  ) {
    const user = getUserFromReq(req);
    const userId = user?.userId ?? null;
    const guestToken = user ? null : guestTokenFromReq(req);
    if (!guestToken && !userId) {
      throw new ForbiddenException('Authentication or guest token required');
    }

    const result = await this.cart.updateItem(
      userId,
      guestToken,
      variantId,
      input.quantity,
    );
    return {
      cartItem: {
        ...presentCartItem(result.cartItem),
        variant: result.variant,
      },
    };
  }

  @Delete('items/:variantId')
  @Public()
  @HttpCode(HttpStatus.OK)
  async removeItem(
    @Req() req: RequestLike,
    @Param('variantId') variantId: string,
  ) {
    const user = getUserFromReq(req);
    const userId = user?.userId ?? null;
    const guestToken = user ? null : guestTokenFromReq(req);
    if (!guestToken && !userId) {
      throw new ForbiddenException('Authentication or guest token required');
    }

    await this.cart.removeItem(userId, guestToken, variantId);
    return { removed: true };
  }

  @Post('merge')
  @HttpCode(HttpStatus.OK)
  async mergeCart(
    @Req() req: RequestLike,
    @Body(new ZodValidationPipe(mergeCartSchema)) input: MergeCartInput,
  ) {
    const user = getUserFromReq(req);
    if (!user) {
      throw new ForbiddenException('Authentication required');
    }

    const result = await this.cart.mergeCart(user.userId, input.guestToken);
    return {
      cart: {
        ...presentCart(result.cart),
        items: result.items,
      },
      merged: result.merged,
      skipped: result.skipped,
    };
  }
}
