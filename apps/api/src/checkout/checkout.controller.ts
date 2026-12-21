import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  checkoutSchema,
  orderListQuerySchema,
  type CheckoutInput,
  type OrderListQuery,
} from '@markethub/contracts';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../identity/current-user.decorator';
import { CheckoutService } from './checkout.service';

const MIN_IDEMPOTENCY_KEY_LENGTH = 8;
const MAX_IDEMPOTENCY_KEY_LENGTH = 200;

/**
 * Authenticated-customer checkout (M7). The request carries only an
 * addressId; the Idempotency-Key header is required and prices/totals are
 * never accepted from the client. Order reads are scoped to the customer.
 */
@Controller()
export class CheckoutController {
  constructor(private readonly checkoutService: CheckoutService) {}

  @Post('checkout')
  @HttpCode(HttpStatus.CREATED)
  async checkout(
    @CurrentUser() current: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(checkoutSchema)) input: CheckoutInput,
  ) {
    if (
      !idempotencyKey ||
      idempotencyKey.length < MIN_IDEMPOTENCY_KEY_LENGTH ||
      idempotencyKey.length > MAX_IDEMPOTENCY_KEY_LENGTH
    ) {
      throw new BadRequestException('Idempotency-Key header is required');
    }
    const order = await this.checkoutService.checkout(
      current.userId,
      idempotencyKey,
      input,
    );
    return { order };
  }

  @Get('orders')
  async listOrders(
    @CurrentUser() current: AuthenticatedUser,
    @Query(new ZodValidationPipe(orderListQuerySchema)) query: OrderListQuery,
  ) {
    return this.checkoutService.listOrders(current.userId, query);
  }

  @Get('orders/:id')
  async getOrder(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const order = await this.checkoutService.getOrder(current.userId, id);
    return { order };
  }
}
