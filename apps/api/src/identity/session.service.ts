import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { RequestMeta } from '../common/http/http';
import type { User } from '../generated/prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { AuditService } from './audit.service';
import {
  ABSOLUTE_SESSION_TTL_SECONDS,
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
} from './identity.constants';
import { generateOpaqueToken, hashOpaqueToken } from './token-crypto';

export type SessionUser = Pick<
  User,
  'id' | 'email' | 'fullName' | 'phone' | 'platformRole' | 'emailVerifiedAt' | 'status' | 'createdAt'
>;

export interface IssuedSession {
  user: SessionUser;
  accessToken: string;
  refreshToken: string;
  /** Remaining lifetime of the refresh token, used as the cookie Max-Age. */
  refreshMaxAgeSeconds: number;
}

type RotateOutcome =
  | { kind: 'rejected' }
  | {
      kind: 'rotated';
      user: SessionUser;
      refreshToken: string;
      refreshMaxAgeSeconds: number;
    };

/**
 * Opaque rotating refresh tokens (ADR-0004).
 *
 * Rotation takes a row-level lock on the presented token inside one
 * transaction. Presenting an already-rotated token revokes the whole family
 * (US-03). The 5-second server-side grace/replay mechanism is OPEN-AUTH-2
 * and is deliberately not implemented; only the approved client single-flight
 * coordination exists in the web app.
 */
@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
  ) {}

  async startSession(user: SessionUser, meta: RequestMeta): Promise<IssuedSession> {
    const now = new Date();
    const refreshToken = generateOpaqueToken();
    const tokenHash = hashOpaqueToken(refreshToken);
    const expiresAt = new Date(
      now.getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000,
    );
    // PostgreSQL 18 uuidv7() is verified and used for every UUID identifier.
    const [family] = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT uuidv7()::text AS id
    `;
    const familyId = family!.id;

    await this.prisma.$transaction(async (tx) => {
      await tx.refreshToken.create({
        data: {
          userId: user.id,
          familyId,
          tokenHash,
          expiresAt,
          userAgent: meta.userAgent ?? null,
          ip: meta.ip ?? null,
        },
      });
      await this.audit.record(tx, {
        actorId: user.id,
        action: 'LOGIN_SUCCEEDED',
        entityType: 'User',
        entityId: user.id,
        after: { familyId },
        ip: meta.ip,
      });
    });

    const accessToken = await this.signAccessToken(user);
    return {
      user: this.sessionUser(user),
      accessToken,
      refreshToken,
      refreshMaxAgeSeconds: REFRESH_TOKEN_TTL_SECONDS,
    };
  }

  async rotate(rawRefreshToken: string, meta: RequestMeta): Promise<IssuedSession> {
    const tokenHash = hashOpaqueToken(rawRefreshToken);
    const now = new Date();

    const outcome = await this.prisma.$transaction<RotateOutcome>(async (tx) => {
      // Serializes concurrent presentations of the same token.
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "RefreshToken"
        WHERE "token_hash" = ${tokenHash}
        FOR UPDATE
      `;
      if (locked.length === 0) {
        return { kind: 'rejected' };
      }

      const row = await tx.refreshToken.findUnique({ where: { tokenHash } });
      if (!row || row.revokedAt !== null) {
        return { kind: 'rejected' };
      }

      if (row.rotatedAt !== null) {
        // Reuse of an already-rotated token: revoke the entire family.
        await tx.refreshToken.updateMany({
          where: { familyId: row.familyId, revokedAt: null },
          data: { revokedAt: now },
        });
        await this.audit.record(tx, {
          actorId: row.userId,
          action: 'REFRESH_TOKEN_REUSE_DETECTED',
          entityType: 'User',
          entityId: row.userId,
          after: { familyId: row.familyId },
          ip: meta.ip,
        });
        return { kind: 'rejected' };
      }

      if (row.expiresAt.getTime() <= now.getTime()) {
        return { kind: 'rejected' };
      }

      const first = await tx.refreshToken.findFirst({
        where: { familyId: row.familyId },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      });
      const familyStart = first?.createdAt ?? row.createdAt;
      const absoluteEnd = new Date(
        familyStart.getTime() + ABSOLUTE_SESSION_TTL_SECONDS * 1000,
      );
      if (now.getTime() >= absoluteEnd.getTime()) {
        // AUTH-1: refresh cannot extend the 30-day absolute session.
        await tx.refreshToken.updateMany({
          where: { familyId: row.familyId, revokedAt: null },
          data: { revokedAt: now },
        });
        await this.audit.record(tx, {
          actorId: row.userId,
          action: 'SESSION_ABSOLUTE_LIFETIME_REACHED',
          entityType: 'User',
          entityId: row.userId,
          after: { familyId: row.familyId },
          ip: meta.ip,
        });
        return { kind: 'rejected' };
      }

      const user = await tx.user.findUnique({ where: { id: row.userId } });
      if (!user || user.status !== 'ACTIVE') {
        return { kind: 'rejected' };
      }

      const newRefreshToken = generateOpaqueToken();
      const newExpiresAt = new Date(
        Math.min(
          now.getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000,
          absoluteEnd.getTime(),
        ),
      );

      await tx.refreshToken.update({
        where: { id: row.id },
        data: { rotatedAt: now },
      });
      await tx.refreshToken.create({
        data: {
          userId: row.userId,
          familyId: row.familyId,
          tokenHash: hashOpaqueToken(newRefreshToken),
          expiresAt: newExpiresAt,
          userAgent: meta.userAgent ?? null,
          ip: meta.ip ?? null,
        },
      });
      await this.audit.record(tx, {
        actorId: row.userId,
        action: 'REFRESH_TOKEN_ROTATED',
        entityType: 'User',
        entityId: row.userId,
        after: { familyId: row.familyId },
        ip: meta.ip,
      });

      return {
        kind: 'rotated',
        user: this.sessionUser(user),
        refreshToken: newRefreshToken,
        refreshMaxAgeSeconds: Math.max(
          1,
          Math.floor((newExpiresAt.getTime() - now.getTime()) / 1000),
        ),
      };
    });

    if (outcome.kind !== 'rotated') {
      throw new UnauthorizedException('Invalid session');
    }

    const accessToken = await this.signAccessToken(outcome.user);
    return {
      user: outcome.user,
      accessToken,
      refreshToken: outcome.refreshToken,
      refreshMaxAgeSeconds: outcome.refreshMaxAgeSeconds,
    };
  }

  /** AUTH-4: logout revokes only the presented token's family. */
  async logout(rawRefreshToken: string, meta: RequestMeta): Promise<void> {
    const tokenHash = hashOpaqueToken(rawRefreshToken);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.refreshToken.findUnique({ where: { tokenHash } });
      if (!row) {
        return;
      }
      const revoked = await tx.refreshToken.updateMany({
        where: { familyId: row.familyId, revokedAt: null },
        data: { revokedAt: now },
      });
      if (revoked.count > 0) {
        await this.audit.record(tx, {
          actorId: row.userId,
          action: 'LOGOUT',
          entityType: 'User',
          entityId: row.userId,
          after: { familyId: row.familyId },
          ip: meta.ip,
        });
      }
    });
  }

  private sessionUser(user: SessionUser): SessionUser {
    return user;
  }

  private signAccessToken(user: SessionUser): Promise<string> {
    // AUTH-5: only sub and platform_role are approved custom claims.
    return this.jwt.signAsync(
      {
        sub: user.id,
        platform_role: user.platformRole === 'ADMIN' ? 'ADMIN' : 'CUSTOMER',
      },
      { expiresIn: ACCESS_TOKEN_TTL_SECONDS, algorithm: 'HS256' },
    );
  }
}
