import { Module } from '@nestjs/common';
import { OrderService } from './order.service';
import { AdminController } from './admin.controller';
import { PrismaModule } from '../platform/prisma.module';
import { MerchantsModule } from '../merchants/merchants.module';
import { OutboxModule } from '../outbox/outbox.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ClsModule } from 'nestjs-cls';

@Module({
  imports: [
    PrismaModule,
    MerchantsModule,
    OutboxModule,
    NotificationsModule,
    ClsModule,
  ],
  controllers: [AdminController],
  providers: [OrderService],
  exports: [OrderService],
})
export class AdminModule {}