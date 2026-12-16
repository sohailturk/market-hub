import { Global, Module } from '@nestjs/common';
import { loadConfig } from '@markethub/config';
import type { AppConfig } from '@markethub/config';

export const APP_CONFIG = Symbol('APP_CONFIG');

@Global()
@Module({
  providers: [
    {
      provide: APP_CONFIG,
      useFactory: (): AppConfig => loadConfig(process.env),
    },
  ],
  exports: [APP_CONFIG],
})
export class AppConfigModule {}
