import { Module } from '@nestjs/common';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';
import { S3StorageAdapter } from './s3-storage.adapter';
import { STORAGE_PORT } from './storage.port';
import { PrismaModule } from '../platform/prisma.module';
import { TenantContextService } from '../merchants/tenant-context.service';
import { AppConfigModule } from '../config.module';

@Module({
  imports: [PrismaModule, AppConfigModule],
  controllers: [FilesController],
  providers: [
    FilesService,
    S3StorageAdapter,
    { provide: STORAGE_PORT, useExisting: S3StorageAdapter },
    TenantContextService,
  ],
  exports: [FilesService, STORAGE_PORT],
})
export class FilesModule {}
