import { Module } from '@nestjs/common';
import { PrismaModule } from '../platform/prisma.module';
import { PaymentsModule } from '../payments/payments.module';
import { TenantContextService } from '../merchants/tenant-context.service';
import { AddressesController } from './addresses.controller';
import { AddressService } from './address.service';
import { CheckoutController } from './checkout.controller';
import { CheckoutService } from './checkout.service';

/**
 * M7 checkout module: addresses, the idempotent checkout transaction and
 * customer order reads. Only this module creates orders, merchant orders,
 * item snapshots and reservations, and changes inventory/cart/orders in
 * one transaction.
 */
@Module({
  imports: [PrismaModule, PaymentsModule],
  controllers: [AddressesController, CheckoutController],
  providers: [AddressService, CheckoutService, TenantContextService],
  exports: [CheckoutService, AddressService],
})
export class CheckoutModule {}
