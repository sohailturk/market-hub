import { Module } from '@nestjs/common';
import { CartController } from './cart.controller';
import { CartService } from './cart.service';
import { PrismaModule } from '../platform/prisma.module';
import { TenantContextService } from '../merchants/tenant-context.service';

@Module({
  imports: [PrismaModule],
  controllers: [CartController],
  providers: [CartService, TenantContextService],
  exports: [CartService],
})
export class CartModule {}
