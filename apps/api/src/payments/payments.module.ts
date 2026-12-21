import { Module } from '@nestjs/common';
import { PrismaModule } from '../platform/prisma.module';
import { FakePaymentAdapter } from './fake-payment.adapter';
import { PAYMENT_PORT } from './payment.port';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { IdentityModule } from '../identity/identity.module';

/**
 * M8 payments module: the PaymentPort boundary (fake adapter in V1),
 * signed webhook verification and idempotent webhook processing.
 * Checkout depends on this module only through the exported PAYMENT_PORT.
 */
@Module({
  imports: [PrismaModule, IdentityModule],
  controllers: [PaymentsController],
  providers: [
    FakePaymentAdapter,
    { provide: PAYMENT_PORT, useExisting: FakePaymentAdapter },
    PaymentsService,
  ],
  exports: [PAYMENT_PORT],
})
export class PaymentsModule {}
