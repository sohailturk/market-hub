import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { WorkerConfigModule } from '../config/worker-config.module';
@Global()
@Module({
  imports:[WorkerConfigModule],
  providers: [PrismaService],
  exports: [PrismaService],
})
export class WorkerPrismaModule {}