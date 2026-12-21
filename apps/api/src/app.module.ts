import { Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { ClsModule } from 'nestjs-cls';
import { randomUUID } from 'node:crypto';
import { AppConfigModule, APP_CONFIG } from './config.module';
import { ProblemDetailsFilter } from './common/problem-details.filter';
import { DiagnosticsModule } from './diagnostics/diagnostics.module';
import { HealthModule } from './health/health.module';
import { IdentityModule } from './identity/identity.module';
import { MerchantsModule } from './merchants/merchants.module';
import { CatalogModule } from './catalog/catalog.module';
import { FilesModule } from './files/files.module';
import { InventoryModule } from './inventory/inventory.module';
import { CartModule } from './cart/cart.module';
import { CheckoutModule } from './checkout/checkout.module';
import { PaymentsModule } from './payments/payments.module';
import { OutboxModule } from './outbox/outbox.module';
import { AdminModule } from './admin/admin.module';
import { NotificationsModule } from './notifications/notifications.module';
import { ObservabilityModule } from './observability/observability.module';
import { MetricsInterceptor } from './observability/metrics.interceptor';
import { PrismaModule } from './platform/prisma.module';
import type { AppConfig } from '@markethub/config';
import { extractClientMeta } from './common/http/http';

/**
 * pino-pretty is a dev-only dependency and is pruned from production images.
 * Compose runs images with NODE_ENV=development, so only enable the transport
 * when the module is actually resolvable at runtime.
 */
function hasPinoPretty(): boolean {
  try {
    require.resolve('pino-pretty');
    return true;
  } catch {
    return false;
  }
}

@Module({
  imports: [
    ClsModule.forRoot({
      global: true,
      middleware: {
        mount: true,
        generateId: true,
        idGenerator: (req) => req.headers['x-request-id'] ?? randomUUID(),
        setup: (cls, req) => { cls.set('ip', extractClientMeta(req).ip ?? null); },
      },
    }),
    LoggerModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        pinoHttp: {
          level: config.LOG_LEVEL,
          genReqId: (req) =>
            req.headers['x-request-id'] ?? randomUUID(),
          customProps: (req) => ({ requestId: req.id }),
          transport:
            config.NODE_ENV === 'development' && hasPinoPretty()
              ? { target: 'pino-pretty', options: { singleLine: true } }
              : undefined,
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'res.headers["set-cookie"]',
            ],
            censor: '[REDACTED]',
          },
        },
      }),
    }),
    AppConfigModule,
    PrismaModule,
    DiagnosticsModule.forRoot(),
    HealthModule,
    IdentityModule,
    MerchantsModule,
    CatalogModule,
    FilesModule,
    InventoryModule,
    CartModule,
    CheckoutModule,
    PaymentsModule,
    OutboxModule,
    AdminModule,
    NotificationsModule,
    ObservabilityModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    { provide: APP_INTERCEPTOR, useClass: MetricsInterceptor },
  ],
})
export class AppModule {}
