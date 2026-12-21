import { Global, Module } from '@nestjs/common';
import { loadConfig } from '@markethub/config';
import type { AppConfig } from '@markethub/config';

export const WORKER_APP_CONFIG = Symbol('WORKER_APP_CONFIG');

@Global()
@Module({
  providers: [
    {
      provide: WORKER_APP_CONFIG,
      useFactory: (): AppConfig => loadConfig(process.env),
    },
  ],
  exports: [WORKER_APP_CONFIG],
})
export class WorkerConfigModule {}