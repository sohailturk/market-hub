import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  ForgotPasswordInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
  VerifyEmailRequestInput,
} from '@markethub/contracts';
import type { AppConfig } from '@markethub/config';
import { APP_CONFIG } from '../config.module';
import type { RequestMeta } from '../common/http/http';
import { Prisma, type User } from '../generated/prisma/client';
import { MAIL_PORT, type MailPort } from '../mail/mail.port';
import { PrismaService } from '../platform/prisma.service';
import { AuditService } from './audit.service';
import {
  RESET_PASSWORD_TOKEN_TTL_SECONDS,
  VERIFY_EMAIL_TOKEN_TTL_SECONDS,
} from './identity.constants';
import { PasswordService } from './password.service';
import { RateLimitService } from './rate-limit.service';
import { SessionService, type IssuedSession, type SessionUser } from './session.service';
import { generateOpaqueToken, hashOpaqueToken } from './token-crypto';

const UNKNOWN_IP = 'unknown';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MAIL_PORT) private readonly mail: MailPort,
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly rateLimit: RateLimitService,
  ) {}

  async register(input: RegisterInput, meta: RequestMeta): Promise<SessionUser> {
    const passwordHash = await this.passwords.hash(input.password);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email: input.email,
            passwordHash,
            fullName: input.fullName,
            phone: input.phone ?? null,
            platformRole: 'CUSTOMER',
            status: 'ACTIVE',
          },
        });
        await this.audit.record(tx, {
          actorId: user.id,
          action: 'USER_REGISTERED',
          entityType: 'User',
          entityId: user.id,
          after: {
            platformRole: user.platformRole,
            emailVerifiedAt: null,
          },
          ip: meta.ip,
        });
        return user;
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException('An account with this email already exists');
      }
      throw err;
    }
  }

  /**
   * Sends a single-use VERIFY_EMAIL link when the address belongs to an
   * unverified account. The response is identical whether or not an account
   * exists so the endpoint is not an account oracle.
   */
  async requestEmailVerification(
    input: VerifyEmailRequestInput,
    meta: RequestMeta,
  ): Promise<void> {
    const ip = meta.ip ?? UNKNOWN_IP;
    await this.rateLimit.consumeVerifyEmailRequest(input.email, ip);

    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
    });
    if (!user || user.emailVerifiedAt !== null) {
      return;
    }

    const rawToken = generateOpaqueToken();
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + VERIFY_EMAIL_TOKEN_TTL_SECONDS * 1000,
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.userToken.create({
        data: {
          userId: user.id,
          type: 'VERIFY_EMAIL',
          tokenHash: hashOpaqueToken(rawToken),
          expiresAt,
        },
      });
      await this.audit.record(tx, {
        actorId: user.id,
        action: 'EMAIL_VERIFICATION_REQUESTED',
        entityType: 'User',
        entityId: user.id,
        after: { type: 'VERIFY_EMAIL', expiresAt: expiresAt.toISOString() },
        ip: meta.ip,
      });
    });

    const link = `${this.config.APP_ORIGIN}/verify-email?token=${encodeURIComponent(rawToken)}`;
    try {
      await this.mail.send({
        to: user.email,
        subject: 'Verify your MarketHub email address',
        text:
          `Hello ${user.fullName},\n\n` +
          `Verify your MarketHub email address by opening this link:\n${link}\n\n` +
          `The link expires in 24 hours.\n`,
      });
    } catch (err) {
      // Do not leak account existence or token material. The user may retry.
      this.logger.error(
        { err, userId: user.id },
        'verification email could not be sent',
      );
    }
  }

  async verifyEmail(rawToken: string, meta: RequestMeta): Promise<void> {
    const tokenHash = hashOpaqueToken(rawToken);
    const now = new Date();

    const verified = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "UserToken"
        WHERE "token_hash" = ${tokenHash}
        FOR UPDATE
      `;
      if (locked.length === 0) {
        return false;
      }
      const row = await tx.userToken.findUnique({ where: { tokenHash } });
      if (
        !row ||
        row.type !== 'VERIFY_EMAIL' ||
        row.usedAt !== null ||
        row.expiresAt.getTime() <= now.getTime()
      ) {
        return false;
      }
      const user = await tx.user.findUnique({ where: { id: row.userId } });
      if (!user) {
        return false;
      }

      await tx.userToken.update({
        where: { id: row.id },
        data: { usedAt: now },
      });
      if (user.emailVerifiedAt === null) {
        await tx.user.update({
          where: { id: user.id },
          data: { emailVerifiedAt: now },
        });
        await this.audit.record(tx, {
          actorId: user.id,
          action: 'EMAIL_VERIFIED',
          entityType: 'User',
          entityId: user.id,
          before: { emailVerifiedAt: null },
          after: { emailVerifiedAt: now.toISOString() },
          ip: meta.ip,
        });
      }
      return true;
    });

    if (!verified) {
      throw new BadRequestException('Invalid or expired verification token');
    }
  }

  async login(input: LoginInput, meta: RequestMeta): Promise<IssuedSession> {
    const ip = meta.ip ?? UNKNOWN_IP;
    await this.rateLimit.assertLoginAllowed(input.email, ip);

    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
    });
    if (!user) {
      await this.passwords.verifyDummy(input.password);
      await this.rateLimit.recordLoginFailure(input.email, ip);
      throw new UnauthorizedException('Invalid email or password');
    }

    const valid = await this.passwords.verify(user.passwordHash, input.password);
    if (!valid) {
      await this.rateLimit.recordLoginFailure(input.email, ip);
      await this.audit.record(this.prisma, {
        actorId: null,
        action: 'LOGIN_FAILED',
        entityType: 'User',
        entityId: user.id,
        after: { reason: 'invalid_credentials' },
        ip: meta.ip,
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    // A disabled/suspended account cannot start a session even with a valid
    // password (status is rechecked from the database, not the token).
    if (user.status !== 'ACTIVE') {
      await this.audit.record(this.prisma, {
        actorId: user.id,
        action: 'LOGIN_FAILED',
        entityType: 'User',
        entityId: user.id,
        after: { reason: 'account_not_active' },
        ip: meta.ip,
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    await this.rateLimit.clearLoginFailures(input.email, ip);
    return this.sessions.startSession(user, meta);
  }

  refresh(rawRefreshToken: string, meta: RequestMeta): Promise<IssuedSession> {
    return this.sessions.rotate(rawRefreshToken, meta);
  }

  logout(rawRefreshToken: string, meta: RequestMeta): Promise<void> {
    return this.sessions.logout(rawRefreshToken, meta);
  }

  /**
   * Requests a single-use RESET_PASSWORD link. Always resolves the same way
   * for known and unknown addresses; rate limiting is per account and IP.
   */
  async requestPasswordReset(
    input: ForgotPasswordInput,
    meta: RequestMeta,
  ): Promise<void> {
    const ip = meta.ip ?? UNKNOWN_IP;
    await this.rateLimit.consumePasswordResetRequest(input.email, ip);

    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
    });
    if (!user) {
      return;
    }

    const rawToken = generateOpaqueToken();
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + RESET_PASSWORD_TOKEN_TTL_SECONDS * 1000,
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.userToken.create({
        data: {
          userId: user.id,
          type: 'RESET_PASSWORD',
          tokenHash: hashOpaqueToken(rawToken),
          expiresAt,
        },
      });
      await this.audit.record(tx, {
        actorId: user.id,
        action: 'PASSWORD_RESET_REQUESTED',
        entityType: 'User',
        entityId: user.id,
        after: { type: 'RESET_PASSWORD', expiresAt: expiresAt.toISOString() },
        ip: meta.ip,
      });
    });

    const link = `${this.config.APP_ORIGIN}/reset-password?token=${encodeURIComponent(rawToken)}`;
    try {
      await this.mail.send({
        to: user.email,
        subject: 'Reset your MarketHub password',
        text:
          `Hello ${user.fullName},\n\n` +
          `Reset your MarketHub password by opening this link:\n${link}\n\n` +
          `The link expires in 1 hour. If you did not request this, you can ignore this email.\n`,
      });
    } catch (err) {
      this.logger.error(
        { err, userId: user.id },
        'password reset email could not be sent',
      );
    }
  }

  async resetPassword(
    input: ResetPasswordInput,
    meta: RequestMeta,
  ): Promise<void> {
    const tokenHash = hashOpaqueToken(input.token);
    const now = new Date();
    // Hash before opening the transaction so Argon2 work never holds locks.
    const passwordHash = await this.passwords.hash(input.newPassword);

    const reset = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "UserToken"
        WHERE "token_hash" = ${tokenHash}
        FOR UPDATE
      `;
      if (locked.length === 0) {
        return false;
      }
      const row = await tx.userToken.findUnique({ where: { tokenHash } });
      if (
        !row ||
        row.type !== 'RESET_PASSWORD' ||
        row.usedAt !== null ||
        row.expiresAt.getTime() <= now.getTime()
      ) {
        return false;
      }
      const user = await tx.user.findUnique({ where: { id: row.userId } });
      if (!user) {
        return false;
      }

      await tx.userToken.update({
        where: { id: row.id },
        data: { usedAt: now },
      });
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash },
      });
      // Credential recovery must not leave stolen sessions alive: revoke every
      // outstanding refresh-token family for this user.
      await tx.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.audit.record(tx, {
        actorId: user.id,
        action: 'PASSWORD_RESET_COMPLETED',
        entityType: 'User',
        entityId: user.id,
        after: { passwordResetAt: now.toISOString() },
        ip: meta.ip,
      });
      return true;
    });

    if (!reset) {
      throw new BadRequestException('Invalid or expired reset token');
    }
  }

  async getMe(userId: string): Promise<User> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Authentication required');
    }
    return user;
  }
}
