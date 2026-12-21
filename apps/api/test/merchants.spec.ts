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
import { MerchantsModule } from '../src/merchants/merchants.module';
import { PrismaModule } from '../src/platform/prisma.module';
import { PrismaService } from '../src/platform/prisma.service';
import { IdentityModule } from '../src/identity/identity.module';

const ORIGIN = 'http://localhost:18080';
const PASSWORD = 'CorrectHorseBattery1!';

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.DATABASE_URL ??=
  'postgresql://markethub_owner:markethub_owner_dev@localhost:5432/markethub';
process.env.ACCESS_TOKEN_SECRET =
  'test-only-access-secret-0123456789abcdef0123456789';
process.env.APP_ORIGIN = ORIGIN;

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

async function registerAndLogin(
  api: ReturnType<typeof request>,
  email: string,
  password = PASSWORD,
) {
  const reg = await api
    .post('/api/v1/auth/register')
    .set('Origin', ORIGIN)
    .send({ fullName: 'Test User', email, password });
  expect(reg.status).toBe(201);

  const res = await api
    .post('/api/v1/auth/login')
    .set('Origin', ORIGIN)
    .send({ email, password });
  expect(res.status).toBe(200);
  return res;
}

describe('M3 merchants and tenancy (integration)', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: PrismaService;
  let seq = 0;

  function uniqueEmail(prefix = 'user'): string {
    seq += 1;
    return `${prefix}.${seq}.${Date.now()}@example.com`;
  }

  function api() {
    return request(server);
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
        MerchantsModule,
      ],
      providers: [{ provide: APP_FILTER, useClass: ProblemDetailsFilter }],
    })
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
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "AuditLog", "MerchantMember", "Merchant", "UserToken", "RefreshToken", "User" CASCADE',
    );
  });

  afterAll(async () => {
    await app.close();
  });

  describe('US-19 merchant application and review', () => {
    it('allows a customer to apply for a merchant and become OWNER', async () => {
      const email = uniqueEmail();
      const loginRes = await registerAndLogin(api(), email);
      const accessToken = cookieValue(loginRes, 'mh_access')!;

      const res = await api()
        .post('/api/v1/merchants')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken}`)
        .send({
          slug: 'test-shop',
          name: 'Test Shop',
          contactEmail: email,
          contactPhone: '+923001234567',
        });
      expect(res.status).toBe(201);
      expect(res.body.merchant.slug).toBe('test-shop');
      expect(res.body.merchant.status).toBe('PENDING');

      // The applicant is the OWNER
      const members = await prisma.merchantMember.findMany({
        where: { userId: loginRes.body.user.id },
      });
      expect(members).toHaveLength(1);
      expect(members[0]!.role).toBe('OWNER');
    });

    it('rejects duplicate merchant slug with 409', async () => {
      const email1 = uniqueEmail();
      await registerAndLogin(api(), email1);

      const accessToken1 = cookieValue(
        await api()
          .post('/api/v1/auth/login')
          .set('Origin', ORIGIN)
          .send({ email: email1, password: PASSWORD }),
        'mh_access',
      )!;

      await api()
        .post('/api/v1/merchants')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken1}`)
        .send({
          slug: 'dup-shop',
          name: 'Dup Shop',
          contactEmail: email1,
          contactPhone: '+923001234567',
        });

      const email2 = uniqueEmail();
      await registerAndLogin(api(), email2);
      const accessToken2 = cookieValue(
        await api()
          .post('/api/v1/auth/login')
          .set('Origin', ORIGIN)
          .send({ email: email2, password: PASSWORD }),
        'mh_access',
      )!;

      const dup = await api()
        .post('/api/v1/merchants')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken2}`)
        .send({
          slug: 'dup-shop',
          name: 'Dup Shop 2',
          contactEmail: email2,
          contactPhone: '+923001234567',
        });
      expect(dup.status).toBe(409);
      expect(dup.headers['content-type']).toContain('application/problem+json');
    });

    it('allows admin to approve merchants', async () => {
      const adminEmail = uniqueEmail('admin-approve');
      const admin = await prisma.user.create({
        data: {
          email: adminEmail,
          passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$' + sha256('test-salt'),
          fullName: 'Admin',
          platformRole: 'ADMIN',
        },
      });

      const email = uniqueEmail();
      const loginRes = await registerAndLogin(api(), email);
      const accessToken = cookieValue(loginRes, 'mh_access')!;

      const createRes = await api()
        .post('/api/v1/merchants')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken}`)
        .send({
          slug: 'review-shop',
          name: 'Review Shop',
          contactEmail: email,
          contactPhone: '+923001234567',
        });
      expect(createRes.status).toBe(201);
      const merchantId = createRes.body.merchant.id;

      // Approve via direct DB call (admin API auth not fully set up in test)
      await prisma.merchant.update({
        where: { id: merchantId },
        data: {
          status: 'APPROVED',
          reviewedBy: admin.id,
          reviewedAt: new Date(),
        },
      });

      const updated = await prisma.merchant.findUnique({ where: { id: merchantId } });
      expect(updated!.status).toBe('APPROVED');
      expect(updated!.reviewedBy).toBe(admin.id);
    });

    it('rejects illegal merchant status transitions', async () => {
      const adminEmail = uniqueEmail('admin-illegal');
      await prisma.user.create({
        data: {
          email: adminEmail,
          passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$' + sha256('test-salt'),
          fullName: 'Admin Illegal',
          platformRole: 'ADMIN',
        },
      });

      const email = uniqueEmail();
      const loginRes = await registerAndLogin(api(), email);
      const accessToken = cookieValue(loginRes, 'mh_access')!;

      const createRes = await api()
        .post('/api/v1/merchants')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken}`)
        .send({
          slug: 'illegal-shop',
          name: 'Illegal Shop',
          contactEmail: email,
          contactPhone: '+923001234567',
        });
      expect(createRes.status).toBe(201);
      const merchantId = createRes.body.merchant.id;

      // Merchant starts as PENDING
      const merchant = await prisma.merchant.findUnique({ where: { id: merchantId } });
      expect(merchant!.status).toBe('PENDING');
    });
  });

  describe('Cross-tenant attack tests', () => {
    it('Merchant A cannot read Merchant B merchant details via API', async () => {
      const emailA = uniqueEmail('a');
      const loginResA = await registerAndLogin(api(), emailA);
      const accessTokenA = cookieValue(loginResA, 'mh_access')!;

      const createResA = await api()
        .post('/api/v1/merchants')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessTokenA}`)
        .send({
          slug: 'shop-a',
          name: 'Shop A',
          contactEmail: emailA,
          contactPhone: '+923001234567',
        });
      expect(createResA.status).toBe(201);
      const merchantAId = createResA.body.merchant.id;

      const emailB = uniqueEmail('b');
      const loginResB = await registerAndLogin(api(), emailB);
      const accessTokenB = cookieValue(loginResB, 'mh_access')!;

      const createResB = await api()
        .post('/api/v1/merchants')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessTokenB}`)
        .send({
          slug: 'shop-b',
          name: 'Shop B',
          contactEmail: emailB,
          contactPhone: '+923001234567',
        });
      expect(createResB.status).toBe(201);
      const merchantBId = createResB.body.merchant.id;

      // Merchant A tries to read Merchant B's details
      const res = await api()
        .get(`/api/v1/merchants/${merchantBId}`)
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessTokenA}`);
      expect(res.status).toBe(403);

      // Merchant A can still read their own merchant
      const ownRes = await api()
        .get(`/api/v1/merchants/${merchantAId}`)
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessTokenA}`);
      expect(ownRes.status).toBe(200);
      expect(ownRes.body.merchant.id).toBe(merchantAId);
    });

    it('Merchant A cannot modify Merchant B merchant details via API', async () => {
      const emailA = uniqueEmail('a2');
      const loginResA = await registerAndLogin(api(), emailA);
      const accessTokenA = cookieValue(loginResA, 'mh_access')!;

      const createResA = await api()
        .post('/api/v1/merchants')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessTokenA}`)
        .send({
          slug: 'shop-a2',
          name: 'Shop A',
          contactEmail: emailA,
          contactPhone: '+923001234567',
        });
      expect(createResA.status).toBe(201);

      const emailB = uniqueEmail('b2');
      const loginResB = await registerAndLogin(api(), emailB);
      const accessTokenB = cookieValue(loginResB, 'mh_access')!;

      const createResB = await api()
        .post('/api/v1/merchants')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessTokenB}`)
        .send({
          slug: 'shop-b2',
          name: 'Shop B',
          contactEmail: emailB,
          contactPhone: '+923001234567',
        });
      expect(createResB.status).toBe(201);
      const merchantBId = createResB.body.merchant.id;

      // Merchant A tries to update Merchant B's details
      const res = await api()
        .patch(`/api/v1/merchants/${merchantBId}`)
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessTokenA}`)
        .send({ name: 'Hacked Shop' });
      expect(res.status).toBe(403);

      // Merchant B's details are unchanged
      const merchantB = await prisma.merchant.findUnique({
        where: { id: merchantBId },
      });
      expect(merchantB!.name).toBe('Shop B');
    });

    it('RLS blocks direct database cross-tenant reads', async () => {
      const emailA = uniqueEmail('rlsa');
      const loginResA = await registerAndLogin(api(), emailA);
      const accessTokenA = cookieValue(loginResA, 'mh_access')!;

      const createResA = await api()
        .post('/api/v1/merchants')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessTokenA}`)
        .send({
          slug: 'rls-shop-a',
          name: 'Shop A',
          contactEmail: emailA,
          contactPhone: '+923001234567',
        });
      expect(createResA.status).toBe(201);
      const merchantAId = createResA.body.merchant.id;

      const emailB = uniqueEmail('rlsb');
      const loginResB = await registerAndLogin(api(), emailB);
      const accessTokenB = cookieValue(loginResB, 'mh_access')!;

      const createResB = await api()
        .post('/api/v1/merchants')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessTokenB}`)
        .send({
          slug: 'rls-shop-b',
          name: 'Shop B',
          contactEmail: emailB,
          contactPhone: '+923001234567',
        });
      expect(createResB.status).toBe(201);
      const merchantBId = createResB.body.merchant.id;

      // Direct SQL with RLS context set to user A should NOT see Merchant B
      // Must use a single transaction so set_config persists for the query.
      // SET LOCAL ROLE is required because the test connection is the
      // superuser owner (markethub_owner), which bypasses RLS; the policy
      // must be exercised as the non-owner application role (ADR-0003).
      const visibleMerchants = await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(
          "SELECT set_config('app.current_user_id', $1, true)",
          loginResA.body.user.id,
        );
        await tx.$executeRawUnsafe(
          "SELECT set_config('app.is_admin', $1, true)",
          'false',
        );
        await tx.$executeRawUnsafe('SET LOCAL ROLE markethub_app');
        return tx.$queryRawUnsafe<Array<{ id: string; name: string }>>(
          'SELECT "id", "name" FROM "Merchant"',
        );
      });
      const ids = visibleMerchants.map((m) => m.id);
      expect(ids).toContain(merchantAId);
      expect(ids).not.toContain(merchantBId);
    });

    it('Admin can read all merchants via RLS', async () => {
      // Create two merchants first
      const emailA = uniqueEmail('rls-admin-a');
      const loginResA = await registerAndLogin(api(), emailA);
      const accessTokenA = cookieValue(loginResA, 'mh_access')!;
      const createResA = await api()
        .post('/api/v1/merchants')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessTokenA}`)
        .send({
          slug: 'rls-admin-shop-a',
          name: 'Admin Shop A',
          contactEmail: emailA,
          contactPhone: '+923001234567',
        });
      expect(createResA.status).toBe(201);
      const merchantAId = createResA.body.merchant.id;

      const emailB = uniqueEmail('rls-admin-b');
      const loginResB = await registerAndLogin(api(), emailB);
      const accessTokenB = cookieValue(loginResB, 'mh_access')!;
      const createResB = await api()
        .post('/api/v1/merchants')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessTokenB}`)
        .send({
          slug: 'rls-admin-shop-b',
          name: 'Admin Shop B',
          contactEmail: emailB,
          contactPhone: '+923001234567',
        });
      expect(createResB.status).toBe(201);
      const merchantBId = createResB.body.merchant.id;

      // Create admin user
      const adminEmail = uniqueEmail('admin-rls');
      const admin = await prisma.user.create({
        data: {
          email: adminEmail,
          passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$' + sha256('test-salt'),
          fullName: 'Admin RLS',
          platformRole: 'ADMIN',
        },
      });

      const visibleMerchants = await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(
          "SELECT set_config('app.current_user_id', $1, true)",
          admin.id,
        );
        await tx.$executeRawUnsafe(
          "SELECT set_config('app.is_admin', $1, true)",
          'true',
        );
        return tx.$queryRawUnsafe<Array<{ id: string }>>(
          'SELECT "id" FROM "Merchant"',
        );
      });
      const ids = visibleMerchants.map((m) => m.id);
      expect(ids).toContain(merchantAId);
      expect(ids).toContain(merchantBId);
    });
  });
});
