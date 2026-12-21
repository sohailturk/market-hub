import { createHash } from 'node:crypto';
import { INestApplication, RequestMethod } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ClsModule } from 'nestjs-cls';
import { LoggerModule } from 'nestjs-pino';
import request from 'supertest';
import type { Server } from 'node:http';
import { ProblemDetailsFilter } from '../src/common/problem-details.filter';
import { AppConfigModule } from '../src/config.module';
import { AuthService } from '../src/identity/auth.service';
import { IdentityModule } from '../src/identity/identity.module';
import { MAIL_PORT, type MailMessage, type MailPort } from '../src/mail/mail.port';
import { PrismaModule } from '../src/platform/prisma.module';
import { PrismaService } from '../src/platform/prisma.service';

const ORIGIN = 'http://localhost:18080';
const PASSWORD = 'CorrectHorseBattery1!';
const NEW_PASSWORD = 'AnotherStrongPass2!';

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.DATABASE_URL ??=
  'postgresql://markethub_owner:markethub_owner_dev@localhost:5432/markethub';
process.env.ACCESS_TOKEN_SECRET =
  'test-only-access-secret-0123456789abcdef0123456789';
process.env.APP_ORIGIN = ORIGIN;

class FakeMail implements MailPort {
  messages: MailMessage[] = [];
  async send(message: MailMessage): Promise<void> {
    this.messages.push(message);
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function setCookies(res: request.Response): string[] {
  const header = res.headers['set-cookie'] as unknown;
  if (!header) return [];
  return Array.isArray(header) ? (header as string[]) : [String(header)];
}

function cookieValue(res: request.Response, name: string): string | undefined {
  for (const line of setCookies(res)) {
    const first = line.split(';')[0] ?? '';
    const index = first.indexOf('=');
    if (index > 0 && first.slice(0, index) === name) {
      return decodeURIComponent(first.slice(index + 1));
    }
  }
  return undefined;
}

function decodeJwtPayload(token: string): Record<string, unknown> {
  const parts = token.split('.');
  expect(parts).toHaveLength(3);
  const json = Buffer.from(parts[1] ?? '', 'base64url').toString('utf8');
  return JSON.parse(json) as Record<string, unknown>;
}

function tokenFromMail(message: MailMessage): string {
  const match = /[?&]token=([^\s&]+)/.exec(message.text);
  if (!match?.[1]) {
    throw new Error('no token link in mail');
  }
  return decodeURIComponent(match[1]);
}

describe('M2 identity (integration)', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: PrismaService;
  const mail = new FakeMail();
  let seq = 0;

  function uniqueEmail(prefix = 'user'): string {
    seq += 1;
    return `${prefix}.${seq}.${Date.now()}@example.com`;
  }

  function api() {
    return request(server);
  }

  async function register(
    email: string,
    password = PASSWORD,
    extra: Record<string, unknown> = {},
  ): Promise<request.Response> {
    return api()
      .post('/api/v1/auth/register')
      .set('Origin', ORIGIN)
      .send({ fullName: 'Test User', email, password, ...extra });
  }

  async function login(email: string, password = PASSWORD) {
    return api()
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email, password });
  }

  async function registerAndLogin(email: string, password = PASSWORD) {
    const reg = await register(email, password);
    expect(reg.status).toBe(201);
    const res = await login(email, password);
    expect(res.status).toBe(200);
    return res;
  }

  async function requestEmailToken(email: string): Promise<string> {
    mail.messages = [];
    const res = await api()
      .post('/api/v1/auth/verify-email/request')
      .set('Origin', ORIGIN)
      .send({ email });
    expect(res.status).toBe(202);
    expect(mail.messages).toHaveLength(1);
    return tokenFromMail(mail.messages[0]!);
  }

  async function requestResetToken(email: string): Promise<string> {
    mail.messages = [];
    const res = await api()
      .post('/api/v1/auth/password/forgot')
      .set('Origin', ORIGIN)
      .send({ email });
    expect(res.status).toBe(202);
    expect(mail.messages).toHaveLength(1);
    return tokenFromMail(mail.messages[0]!);
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ClsModule.forRoot({
          global: true,
          middleware: { mount: true, generateId: true },
        }),
        LoggerModule.forRoot({ pinoHttp: { level: 'silent', autoLogging: false } }),
        AppConfigModule,
        PrismaModule,
        IdentityModule,
      ],
      providers: [{ provide: APP_FILTER, useClass: ProblemDetailsFilter }],
    })
      .overrideProvider(MAIL_PORT)
      .useValue(mail)
      .compile();

    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api/v1', {
      exclude: [
        { path: 'health', method: RequestMethod.GET },
        { path: 'health/ready', method: RequestMethod.GET },
        { path: '__diag/not-found', method: RequestMethod.GET },
        { path: '__diag/boom', method: RequestMethod.GET },
        { path: '__diag/slow', method: RequestMethod.GET },
      ],
    });
    await app.init();
    server = app.getHttpServer() as Server;
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    mail.messages = [];
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "AuditLog", "UserToken", "RefreshToken", "User" CASCADE',
    );
  });

  afterAll(async () => {
    await app.close();
  });

  describe('US-01 registration and email verification', () => {
    it('registers a CUSTOMER with an Argon2id hash, no verification timestamp, and an audit row', async () => {
      const email = uniqueEmail('MixedCase');
      const res = await register(email, PASSWORD, { phone: '+923001234567' });

      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({
        email: email.toLowerCase(),
        fullName: 'Test User',
        phone: '+923001234567',
        platformRole: 'CUSTOMER',
        emailVerifiedAt: null,
        status: 'ACTIVE',
      });
      expect(res.body.user).not.toHaveProperty('passwordHash');
      expect(res.body.user).not.toHaveProperty('password_hash');

      const stored = await prisma.user.findUniqueOrThrow({
        where: { email: email.toLowerCase() },
      });
      expect(stored.passwordHash).toMatch(/^\$argon2id\$/);
      expect(stored.passwordHash).not.toContain(PASSWORD);
      expect(stored.platformRole).toBe('CUSTOMER');
      expect(stored.emailVerifiedAt).toBeNull();

      const audit = await prisma.auditLog.findMany({
        where: { entityId: stored.id, action: 'USER_REGISTERED' },
      });
      expect(audit).toHaveLength(1);
      expect(audit[0]!.actorId).toBe(stored.id);
      expect(JSON.stringify(audit[0])).not.toContain(PASSWORD);
    });

    it('rejects duplicate email case-insensitively, invalid input and missing Origin with RFC 9457 problems', async () => {
      const email = uniqueEmail();
      expect((await register(email)).status).toBe(201);

      const dup = await register(email.toUpperCase().replace('@', '@'));
      expect(dup.status).toBe(409);
      expect(dup.headers['content-type']).toContain('application/problem+json');
      expect(dup.body).toMatchObject({ status: 409, type: 'about:blank' });
      expect(typeof dup.body.requestId).toBe('string');
      expect(dup.body.requestId.length).toBeGreaterThan(0);

      const invalid = await register('not-an-email', 'short');
      expect(invalid.status).toBe(400);
      expect(invalid.headers['content-type']).toContain('application/problem+json');
      expect(invalid.body.status).toBe(400);
      expect(JSON.stringify(invalid.body)).not.toContain('short');

      const noOrigin = await api()
        .post('/api/v1/auth/register')
        .send({ fullName: 'X', email: uniqueEmail(), password: PASSWORD });
      expect(noOrigin.status).toBe(403);
      expect(noOrigin.headers['content-type']).toContain('application/problem+json');
      expect(typeof noOrigin.body.requestId).toBe('string');

      const count = await prisma.user.count();
      expect(count).toBe(1);
    });

    it('enforces database CHECK constraints directly', async () => {
      await expect(
        prisma.$executeRaw`INSERT INTO "User" ("email", "password_hash", "full_name") VALUES (${'UPPER@Example.com'}, ${'x'}, ${'X'})`,
      ).rejects.toThrow();
      await expect(
        prisma.$executeRaw`INSERT INTO "User" ("email", "password_hash", "full_name", "platform_role") VALUES (${'ok@example.com'}, ${'x'}, ${'X'}, ${'ROOT'})`,
      ).rejects.toThrow();
      expect(await prisma.user.count()).toBe(0);
    });

    it('stores a single-use VERIFY_EMAIL token only as a SHA-256 hash and verifies once', async () => {
      const email = uniqueEmail();
      await register(email);

      const raw = await requestEmailToken(email);
      expect(raw.length).toBeGreaterThanOrEqual(32);

      const storedTokens = await prisma.userToken.findMany();
      expect(storedTokens).toHaveLength(1);
      const tokenRow = storedTokens[0]!;
      expect(tokenRow.type).toBe('VERIFY_EMAIL');
      expect(tokenRow.tokenHash).toBe(sha256(raw));
      expect(tokenRow.tokenHash).not.toContain(raw);
      expect(tokenRow.tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(tokenRow.usedAt).toBeNull();
      expect(tokenRow.expiresAt.getTime()).toBeGreaterThan(Date.now());

      const auditRows = await prisma.auditLog.findMany();
      expect(JSON.stringify(auditRows)).not.toContain(raw);
      expect(JSON.stringify(auditRows)).not.toContain(email);

      const verify = await api()
        .post('/api/v1/auth/verify-email')
        .set('Origin', ORIGIN)
        .send({ token: raw });
      expect(verify.status).toBe(200);
      expect(verify.body).toEqual({ verified: true });

      const user = await prisma.user.findUniqueOrThrow({
        where: { email },
      });
      expect(user.emailVerifiedAt).not.toBeNull();
      const used = await prisma.userToken.findUniqueOrThrow({
        where: { tokenHash: sha256(raw) },
      });
      expect(used.usedAt).not.toBeNull();

      const replay = await api()
        .post('/api/v1/auth/verify-email')
        .set('Origin', ORIGIN)
        .send({ token: raw });
      expect(replay.status).toBe(400);
      expect(replay.body.status).toBe(400);
    });

    it('rejects expired or unknown verification tokens and does not email unknown or verified accounts', async () => {
      const email = uniqueEmail();
      await register(email);
      const raw = await requestEmailToken(email);
      await prisma.userToken.update({
        where: { tokenHash: sha256(raw) },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });

      const expired = await api()
        .post('/api/v1/auth/verify-email')
        .set('Origin', ORIGIN)
        .send({ token: raw });
      expect(expired.status).toBe(400);
      const user = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(user.emailVerifiedAt).toBeNull();

      const unknown = await api()
        .post('/api/v1/auth/verify-email')
        .set('Origin', ORIGIN)
        .send({ token: 'this-token-does-not-exist-anywhere-0000' });
      expect(unknown.status).toBe(400);

      mail.messages = [];
      const unknownRequest = await api()
        .post('/api/v1/auth/verify-email/request')
        .set('Origin', ORIGIN)
        .send({ email: uniqueEmail('nobody') });
      expect(unknownRequest.status).toBe(202);
      expect(mail.messages).toHaveLength(0);

      // Verified account request creates no further token or mail.
      const freshEmail = uniqueEmail();
      await register(freshEmail);
      const freshRaw = await requestEmailToken(freshEmail);
      await api()
        .post('/api/v1/auth/verify-email')
        .set('Origin', ORIGIN)
        .send({ token: freshRaw });
      mail.messages = [];
      const again = await api()
        .post('/api/v1/auth/verify-email/request')
        .set('Origin', ORIGIN)
        .send({ email: freshEmail });
      expect(again.status).toBe(202);
      expect(mail.messages).toHaveLength(0);
    });
  });

  describe('US-02 login with cookie session', () => {
    it('issues httpOnly SameSite=Lax cookies, stores only the refresh hash, and restricts JWT claims', async () => {
      const email = uniqueEmail();
      await register(email);
      const res = await login(email);
      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe(email.toLowerCase());

      const cookies = setCookies(res);
      expect(cookies).toHaveLength(2);
      for (const line of cookies) {
        expect(line).toContain('HttpOnly');
        expect(line).toContain('SameSite=Lax');
        expect(line).toContain('Path=/');
        expect(line).not.toContain('Secure');
      }
      const accessToken = cookieValue(res, 'mh_access');
      const refreshToken = cookieValue(res, 'mh_refresh');
      expect(accessToken).toBeTruthy();
      expect(refreshToken).toBeTruthy();

      const claims = decodeJwtPayload(accessToken!);
      expect(Object.keys(claims).sort()).toEqual([
        'exp',
        'iat',
        'platform_role',
        'sub',
      ]);
      expect(claims.platform_role).toBe('CUSTOMER');
      const ttl = Number(claims.exp) - Number(claims.iat);
      expect(ttl).toBe(600);

      const rows = await prisma.refreshToken.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0]!.tokenHash).toBe(sha256(refreshToken!));
      expect(rows[0]!.tokenHash).not.toBe(refreshToken);
      expect(rows[0]!.rotatedAt).toBeNull();
      expect(rows[0]!.revokedAt).toBeNull();
      const lifetimeMs =
        rows[0]!.expiresAt.getTime() - rows[0]!.createdAt.getTime();
      expect(lifetimeMs).toBeGreaterThan(6.9 * 24 * 3600 * 1000);
      expect(lifetimeMs).toBeLessThanOrEqual(7 * 24 * 3600 * 1000 + 1000);

      const me = await api()
        .get('/api/v1/auth/me')
        .set('Cookie', `mh_access=${accessToken}`);
      expect(me.status).toBe(200);
      expect(me.body.user.email).toBe(email.toLowerCase());

      const unauth = await api().get('/api/v1/auth/me');
      expect(unauth.status).toBe(401);
      expect(unauth.headers['content-type']).toContain('application/problem+json');

      const tampered = await api()
        .get('/api/v1/auth/me')
        .set('Cookie', `mh_access=${accessToken}tampered`);
      expect(tampered.status).toBe(401);
    });

    it('rejects invalid credentials without cookies and records an audit row', async () => {
      const email = uniqueEmail();
      await register(email);
      const res = await login(email, 'WrongPassword123!');
      expect(res.status).toBe(401);
      expect(res.headers['content-type']).toContain('application/problem+json');
      expect(typeof res.body.requestId).toBe('string');
      expect(setCookies(res)).toHaveLength(0);
      expect(await prisma.refreshToken.count()).toBe(0);

      const user = await prisma.user.findUniqueOrThrow({ where: { email } });
      const audit = await prisma.auditLog.findFirst({
        where: { action: 'LOGIN_FAILED', entityId: user.id },
      });
      expect(audit).not.toBeNull();
      expect(audit!.actorId).toBeNull();

      const unknown = await login(uniqueEmail('ghost'), 'WhateverPassword1!');
      expect(unknown.status).toBe(401);
      expect(unknown.body.detail).toBe(res.body.detail);
      expect(setCookies(unknown)).toHaveLength(0);
    });

    it('rejects missing or mismatched Origin before creating a session', async () => {
      const email = uniqueEmail();
      await register(email);

      const missing = await api()
        .post('/api/v1/auth/login')
        .send({ email, password: PASSWORD });
      expect(missing.status).toBe(403);

      const wrong = await api()
        .post('/api/v1/auth/login')
        .set('Origin', 'http://evil.example')
        .send({ email, password: PASSWORD });
      expect(wrong.status).toBe(403);
      expect(setCookies(wrong)).toHaveLength(0);
      expect(await prisma.refreshToken.count()).toBe(0);
    });

    it('rate limits repeated failed logins and rejects even valid credentials while blocked', async () => {
      const email = uniqueEmail('limited');
      await register(email);
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        const res = await login(email, 'WrongPassword123!');
        expect(res.status).toBe(401);
      }
      const blocked = await login(email, PASSWORD);
      expect(blocked.status).toBe(429);
      expect(blocked.headers['content-type']).toContain('application/problem+json');
      expect(blocked.body.detail).toContain('Too many requests');
      expect(setCookies(blocked)).toHaveLength(0);
      expect(await prisma.refreshToken.count()).toBe(0);
    });
  });

  describe('US-03 refresh rotation and reuse detection', () => {
    it('rotates the refresh token, keeps the family, and revokes the whole family on reuse', async () => {
      const email = uniqueEmail('rotate');
      const loginRes = await registerAndLogin(email);
      const r1 = cookieValue(loginRes, 'mh_refresh')!;
      const a1 = cookieValue(loginRes, 'mh_access')!;
      const family = await prisma.refreshToken.findFirstOrThrow();
      expect(family.familyId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      );

      const refresh = await api()
        .post('/api/v1/auth/refresh')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_refresh=${r1}`);
      expect(refresh.status).toBe(200);
      const r2 = cookieValue(refresh, 'mh_refresh')!;
      const a2 = cookieValue(refresh, 'mh_access')!;
      expect(r2).not.toBe(r1);
      // AUTH-5 limits access claims to sub/platform_role, so a refresh within
      // the same second can legitimately produce an identical token.
      expect(decodeJwtPayload(a2).sub).toBe(decodeJwtPayload(a1).sub);
      expect(decodeJwtPayload(a2).platform_role).toBe('CUSTOMER');
      expect(Object.keys(decodeJwtPayload(a2)).sort()).toEqual([
        'exp',
        'iat',
        'platform_role',
        'sub',
      ]);

      const rows = await prisma.refreshToken.findMany({
        orderBy: { createdAt: 'asc' },
      });
      expect(rows).toHaveLength(2);
      expect(rows[0]!.rotatedAt).not.toBeNull();
      expect(rows[0]!.familyId).toBe(rows[1]!.familyId);
      expect(rows[1]!.familyId).toBe(family.familyId);
      expect(rows[1]!.rotatedAt).toBeNull();
      expect(rows[1]!.tokenHash).toBe(sha256(r2));

      // Reuse of the rotated token revokes the entire family.
      const reuse = await api()
        .post('/api/v1/auth/refresh')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_refresh=${r1}`);
      expect(reuse.status).toBe(401);
      expect(setCookies(reuse)).toHaveLength(0);

      const revokedRows = await prisma.refreshToken.findMany();
      expect(revokedRows).toHaveLength(2);
      for (const row of revokedRows) {
        expect(row.revokedAt).not.toBeNull();
      }

      // The latest token from the revoked family is rejected too.
      const afterRevoked = await api()
        .post('/api/v1/auth/refresh')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_refresh=${r2}`);
      expect(afterRevoked.status).toBe(401);
      expect(setCookies(afterRevoked)).toHaveLength(0);

      const audit = await prisma.auditLog.findFirst({
        where: { action: 'REFRESH_TOKEN_REUSE_DETECTED' },
      });
      expect(audit).not.toBeNull();
    });

    it('rejects expired refresh tokens and cannot extend the 30-day absolute session', async () => {
      const email = uniqueEmail('expiry');
      const loginRes = await registerAndLogin(email);
      const r1 = cookieValue(loginRes, 'mh_refresh')!;

      await prisma.refreshToken.updateMany({
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });
      const expired = await api()
        .post('/api/v1/auth/refresh')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_refresh=${r1}`);
      expect(expired.status).toBe(401);

      // Fresh login, then age the family past the 30-day absolute limit.
      const second = await login(email);
      expect(second.status).toBe(200);
      const r2 = cookieValue(second, 'mh_refresh')!;
      const thirtyOneDaysAgo = new Date(
        Date.now() - 31 * 24 * 3600 * 1000,
      );
      await prisma.refreshToken.updateMany({
        data: { createdAt: thirtyOneDaysAgo },
      });

      const absolute = await api()
        .post('/api/v1/auth/refresh')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_refresh=${r2}`);
      expect(absolute.status).toBe(401);
      expect(setCookies(absolute)).toHaveLength(0);

      const rows = await prisma.refreshToken.findMany({
        where: { revokedAt: { not: null } },
      });
      expect(rows.length).toBeGreaterThanOrEqual(1);
      const audit = await prisma.auditLog.findFirst({
        where: { action: 'SESSION_ABSOLUTE_LIFETIME_REACHED' },
      });
      expect(audit).not.toBeNull();
    });

    it('serializes concurrent refresh of one token: one succeeds and the family is then revoked (strict OPEN-AUTH-2 behavior)', async () => {
      const email = uniqueEmail('race');
      const loginRes = await registerAndLogin(email);
      const r1 = cookieValue(loginRes, 'mh_refresh')!;

      const [first, second] = await Promise.all([
        api()
          .post('/api/v1/auth/refresh')
          .set('Origin', ORIGIN)
          .set('Cookie', `mh_refresh=${r1}`),
        api()
          .post('/api/v1/auth/refresh')
          .set('Origin', ORIGIN)
          .set('Cookie', `mh_refresh=${r1}`),
      ]);
      const statuses = [first.status, second.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 401]);

      const rows = await prisma.refreshToken.findMany();
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row.revokedAt).not.toBeNull();
      }
    });
  });

  describe('US-03 logout semantics (AUTH-4)', () => {
    it('revokes only the presented family and clears cookies', async () => {
      const email = uniqueEmail('logout');
      await register(email);
      const firstLogin = await login(email);
      const r1 = cookieValue(firstLogin, 'mh_refresh')!;
      const secondLogin = await login(email);
      const r2 = cookieValue(secondLogin, 'mh_refresh')!;

      const rowsBefore = await prisma.refreshToken.findMany();
      expect(rowsBefore).toHaveLength(2);
      const family1 = rowsBefore.find((row) => row.tokenHash === sha256(r1))!
        .familyId;
      const family2 = rowsBefore.find((row) => row.tokenHash === sha256(r2))!
        .familyId;
      expect(family1).not.toBe(family2);

      const logout = await api()
        .post('/api/v1/auth/logout')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_refresh=${r1}`);
      expect(logout.status).toBe(204);
      const cleared = setCookies(logout);
      expect(cleared).toHaveLength(2);
      for (const line of cleared) {
        expect(line).toContain('Max-Age=0');
      }

      const family1Rows = await prisma.refreshToken.findMany({
        where: { familyId: family1 },
      });
      const family2Rows = await prisma.refreshToken.findMany({
        where: { familyId: family2 },
      });
      expect(family1Rows.every((row) => row.revokedAt !== null)).toBe(true);
      expect(family2Rows.every((row) => row.revokedAt === null)).toBe(true);

      const rejected = await api()
        .post('/api/v1/auth/refresh')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_refresh=${r1}`);
      expect(rejected.status).toBe(401);

      const otherSession = await api()
        .post('/api/v1/auth/refresh')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_refresh=${r2}`);
      expect(otherSession.status).toBe(200);
      expect(cookieValue(otherSession, 'mh_refresh')).toBeTruthy();
    });

    it('rejects logout without Origin', async () => {
      const res = await api().post('/api/v1/auth/logout').set('Origin', 'http://evil.example');
      expect(res.status).toBe(403);
    });
  });

  describe('US-04 password reset', () => {
    it('stores a single-use hashed RESET_PASSWORD token, replaces the password once, and rejects replay', async () => {
      const email = uniqueEmail('reset');
      await register(email);
      const raw = await requestResetToken(email);

      const tokenRow = await prisma.userToken.findFirstOrThrow({
        where: { tokenHash: sha256(raw) },
      });
      expect(tokenRow.type).toBe('RESET_PASSWORD');
      expect(tokenRow.usedAt).toBeNull();
      const beforeUser = await prisma.user.findUniqueOrThrow({ where: { email } });

      const reset = await api()
        .post('/api/v1/auth/password/reset')
        .set('Origin', ORIGIN)
        .send({ token: raw, newPassword: NEW_PASSWORD });
      expect(reset.status).toBe(200);
      expect(reset.body).toEqual({ reset: true });

      const afterUser = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(afterUser.passwordHash).not.toBe(beforeUser.passwordHash);
      expect(afterUser.passwordHash).toMatch(/^\$argon2id\$/);
      const used = await prisma.userToken.findUniqueOrThrow({
        where: { tokenHash: sha256(raw) },
      });
      expect(used.usedAt).not.toBeNull();

      expect((await login(email, PASSWORD)).status).toBe(401);
      expect((await login(email, NEW_PASSWORD)).status).toBe(200);

      const replay = await api()
        .post('/api/v1/auth/password/reset')
        .set('Origin', ORIGIN)
        .send({ token: raw, newPassword: 'ThirdPassword3!' });
      expect(replay.status).toBe(400);
      expect((await login(email, NEW_PASSWORD)).status).toBe(200);
      expect((await login(email, 'ThirdPassword3!')).status).toBe(401);
    });

    it('rejects expired reset tokens, hides unknown emails, and rate limits repeated requests', async () => {
      const email = uniqueEmail('resetexp');
      await register(email);
      const raw = await requestResetToken(email);
      await prisma.userToken.update({
        where: { tokenHash: sha256(raw) },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });
      const expired = await api()
        .post('/api/v1/auth/password/reset')
        .set('Origin', ORIGIN)
        .send({ token: raw, newPassword: NEW_PASSWORD });
      expect(expired.status).toBe(400);
      expect((await login(email, PASSWORD)).status).toBe(200);

      mail.messages = [];
      const unknown = await api()
        .post('/api/v1/auth/password/forgot')
        .set('Origin', ORIGIN)
        .send({ email: uniqueEmail('missing') });
      expect(unknown.status).toBe(202);
      expect(mail.messages).toHaveLength(0);

      const limitedEmail = uniqueEmail('ratelimit');
      await register(limitedEmail);
      for (let i = 0; i < 5; i += 1) {
        const r = await api()
          .post('/api/v1/auth/password/forgot')
          .set('Origin', ORIGIN)
          .send({ email: limitedEmail });
        expect(r.status).toBe(202);
      }
      const blocked = await api()
        .post('/api/v1/auth/password/forgot')
        .set('Origin', ORIGIN)
        .send({ email: limitedEmail });
      expect(blocked.status).toBe(429);
      expect(blocked.headers['content-type']).toContain('application/problem+json');
    });

    it('records audit actions without exposing passwords or raw tokens', async () => {
      const email = uniqueEmail('audit');
      await register(email);
      const rawReset = await requestResetToken(email);
      await api()
        .post('/api/v1/auth/password/reset')
        .set('Origin', ORIGIN)
        .send({ token: rawReset, newPassword: NEW_PASSWORD });

      const rows = await prisma.auditLog.findMany();
      const actions = rows.map((row) => row.action);
      expect(actions).toEqual(
        expect.arrayContaining([
          'USER_REGISTERED',
          'PASSWORD_RESET_REQUESTED',
          'PASSWORD_RESET_COMPLETED',
        ]),
      );
      const serialized = JSON.stringify(rows);
      expect(serialized).not.toContain(rawReset);
      expect(serialized).not.toContain(PASSWORD);
      expect(serialized).not.toContain(NEW_PASSWORD);
      expect(serialized).not.toContain(email);
    });
  });

  describe('AuditLog append-only guarantee', () => {
    it('rejects UPDATE and DELETE at the database layer', async () => {
      const email = uniqueEmail('appendonly');
      await register(email);
      expect(await prisma.auditLog.count()).toBeGreaterThan(0);
      await expect(
        prisma.$executeRaw`UPDATE "AuditLog" SET "action" = ${'TAMPERED'}`,
      ).rejects.toThrow();
      await expect(
        prisma.$executeRaw`DELETE FROM "AuditLog"`,
      ).rejects.toThrow();
      expect(
        await prisma.auditLog.count({ where: { action: 'TAMPERED' } }),
      ).toBe(0);
    });
  });

  describe('Exported Identity service', () => {
    it('is available to other modules through the exported service only', () => {
      const auth = app.get(AuthService);
      expect(auth).toBeInstanceOf(AuthService);
    });
  });
});
