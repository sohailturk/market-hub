import { Module } from '@nestjs/common';
import { MerchantController } from './merchant.controller';
import { MerchantService } from './merchant.service';
import { TenantContextService } from './tenant-context.service';
import { PrismaModule } from '../platform/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [MerchantController],
  providers: [MerchantService, TenantContextService],
  exports: [MerchantService, TenantContextService],
})
export class MerchantsModule {}
