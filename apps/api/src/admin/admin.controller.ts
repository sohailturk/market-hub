import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AdminGuard } from '../identity/access-token.guard';
import { CurrentUser, type AuthenticatedUser } from '../identity/current-user.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { OrderService } from './order.service';
import { z } from 'zod';

const statusUpdateSchema = z.object({
  status: z.enum([
    'PENDING',
    'ACCEPTED',
    'PACKED',
    'SHIPPED',
    'DELIVERED',
    'CANCELLED',
  ]),
  carrier: z.string().trim().min(1).max(100).optional().nullable(),
  trackingNumber: z.string().trim().min(1).max(100).optional().nullable(),
});
type StatusUpdateInput = z.infer<typeof statusUpdateSchema>;

const cursorLimitSchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z
    .enum([
      'PENDING_PAYMENT',
      'PAID',
      'COMPLETED',
      'EXPIRED',
      'CANCELLED',
      'PAYMENT_FAILED',
    ])
    .optional(),
});
type CursorLimitInput = z.infer<typeof cursorLimitSchema>;

@Controller('admin')
@UseGuards(AdminGuard)
export class AdminController {
  constructor(private readonly orderService: OrderService) {}

  /** GET /api/v1/admin/orders - List all orders (admin only, cursor paginated) */
  @Get('orders')
  async listOrders(
    @CurrentUser() current: AuthenticatedUser,
    @Query(new ZodValidationPipe(cursorLimitSchema))
    query: CursorLimitInput,
  ) {
    return this.orderService.listAllOrders(
      current,
      query.cursor,
      query.limit,
      query.status,
    );
  }

  /** GET /api/v1/admin/orders/:id - Get one order with full details (admin only) */
  @Get('orders/:id')
  async getOrder(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.orderService.getOrder(current, id);
  }

  /** PATCH /api/v1/admin/merchant-orders/:id/status - Update merchant order status */
  @Patch('merchant-orders/:id/status')
  async updateMerchantOrderStatus(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(statusUpdateSchema)) body: StatusUpdateInput,
  ) {
    return this.orderService.updateMerchantOrderStatus(
      current,
      id,
      body.status,
      body.carrier ?? undefined,
      body.trackingNumber ?? undefined,
    );
  }

  /** DELETE /api/v1/admin/merchant-orders/:id/cancel - Cancel a merchant order */
  @Delete('merchant-orders/:id/cancel')
  async cancelMerchantOrder(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.orderService.cancelMerchantOrder(current, id);
  }

  /** GET /api/v1/admin/audit-logs - Get audit logs (admin only, paginated) */
  @Get('audit-logs')
  async getAuditLogs(
    @CurrentUser() current: AuthenticatedUser,
    @Query(new ZodValidationPipe(cursorLimitSchema))
    query: CursorLimitInput,
  ) {
    return this.orderService.getAuditLogs(current, query.cursor, query.limit);
  }

  /** GET /api/v1/admin/analytics - Get merchant analytics (admin only) */
  @Get('analytics')
  async getAnalytics(@CurrentUser() current: AuthenticatedUser) {
    return this.orderService.getAnalytics(current);
  }
}
