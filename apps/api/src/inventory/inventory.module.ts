import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { PrismaModule } from '../platform/prisma.module';
import { TenantContextService } from '../merchants/tenant-context.service';

@Module({
  imports: [PrismaModule],
  controllers: [InventoryController],
  providers: [InventoryService, TenantContextService],
  exports: [InventoryService],
})
export class InventoryModule {}
