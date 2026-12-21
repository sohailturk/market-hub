import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import type { AppConfig } from '@markethub/config';
import { APP_CONFIG } from '../config.module';
import { OriginGuard } from '../common/http/http';
import { MailModule } from '../mail/mail.module';
import { AccessTokenGuard } from './access-token.guard';
import { AuditService } from './audit.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { RateLimitService } from './rate-limit.service';
import { SessionService } from './session.service';

@Module({
  imports: [
    MailModule,
    JwtModule.registerAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        secret: config.ACCESS_TOKEN_SECRET,
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionService,
    PasswordService,
    AuditService,
    RateLimitService,
    AccessTokenGuard,
    // Origin check runs first on every state-changing request (ADR-0004).
    { provide: APP_GUARD, useClass: OriginGuard },
    { provide: APP_GUARD, useExisting: AccessTokenGuard },
  ],
  // Other modules may use identity only through its exported services.
  exports: [AuthService, RateLimitService],
})
export class IdentityModule {}
