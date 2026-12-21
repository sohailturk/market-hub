import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { PrismaModule } from '../platform/prisma.module';
import { TenantContextService } from '../merchants/tenant-context.service';

@Module({
  imports: [PrismaModule],
  controllers: [CatalogController],
  providers: [CatalogService, TenantContextService],
  exports: [CatalogService],
})
export class CatalogModule {}
