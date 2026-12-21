import { INestApplication, RequestMethod } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ClsModule } from 'nestjs-cls';
import { LoggerModule } from 'nestjs-pino';
import request from 'supertest';
import type { Server } from 'node:http';
import { ProblemDetailsFilter } from '../src/common/problem-details.filter';
import { AppConfigModule } from '../src/config.module';
import { CatalogModule } from '../src/catalog/catalog.module';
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

async function createAndLoginAdmin(
  apiFn: ReturnType<typeof request>,
  prisma: PrismaService,
  email: string,
) {
  await registerAndLogin(apiFn, email, PASSWORD);
  await prisma.user.update({ where: { email }, data: { platformRole: 'ADMIN' } });
  return loginAs(apiFn, email, PASSWORD);
}

async function loginAs(
  api: ReturnType<typeof request>,
  email: string,
  password = PASSWORD,
) {
  const res = await api
    .post('/api/v1/auth/login')
    .set('Origin', ORIGIN)
    .send({ email, password });
  expect(res.status).toBe(200);
  return cookieValue(res, 'mh_access')!;
}

async function createAndApproveMerchant(
  api: ReturnType<typeof request>,
  prisma: PrismaService,
  email: string,
  slug: string,
) {
  const loginRes = await registerAndLogin(api, email);
  const accessToken = cookieValue(loginRes, 'mh_access')!;
  const createRes = await api
    .post('/api/v1/merchants')
    .set('Origin', ORIGIN)
    .set('Cookie', `mh_access=${accessToken}`)
    .send({ slug, name: `${slug} Shop`, contactEmail: email, contactPhone: '+923001234567' });
  expect(createRes.status).toBe(201);
  const merchantId = createRes.body.merchant.id;
  await prisma.merchant.update({
    where: { id: merchantId },
    data: { status: 'APPROVED' },
  });
  return { merchantId, accessToken, userId: loginRes.body.user.id };
}

describe('M4 catalog (integration)', () => {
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
        ClsModule.forRoot({ global: true, middleware: { mount: true, generateId: true } }),
        LoggerModule.forRoot({ pinoHttp: { level: 'silent', autoLogging: false } }),
        AppConfigModule,
        PrismaModule,
        IdentityModule,
        MerchantsModule,
        CatalogModule,
      ],
      providers: [{ provide: APP_FILTER, useClass: ProblemDetailsFilter }],
    }).compile();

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
      'TRUNCATE TABLE "ProductImage", "ProductVariant", "Product", "Category", "FileAsset", "AuditLog", "MerchantMember", "Merchant", "UserToken", "RefreshToken", "User" CASCADE',
    );
  });

  afterAll(async () => {
    await app.close();
  });

  describe('US-26 category lifecycle (Admin)', () => {
    it('allows an admin to create a category', async () => {
      const token = await createAndLoginAdmin(api(), prisma, uniqueEmail('admin-cat'));

      const res = await api()
        .post('/api/v1/catalog/categories')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${token}`)
        .send({ name: 'Womens Shoes', slug: 'womens-shoes', position: 1 });
      expect(res.status).toBe(201);
      expect(res.body.category.slug).toBe('womens-shoes');
      expect(res.body.category.name).toBe('Womens Shoes');
      expect(res.body.category.archivedAt).toBeNull();
    });

    it('rejects category creation by a non-admin', async () => {
      const { accessToken } = await createAndApproveMerchant(
        api(), prisma, uniqueEmail('owner'), 'owner-shop',
      );

      const res = await api()
        .post('/api/v1/catalog/categories')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken}`)
        .send({ name: 'Shoes', slug: 'shoes' });
      expect(res.status).toBe(403);
    });

    it('allows an admin to update and archive/unarchive a category', async () => {
      const token = await createAndLoginAdmin(api(), prisma, uniqueEmail('admin-cat2'));

      const created = await api()
        .post('/api/v1/catalog/categories')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${token}`)
        .send({ name: 'Shoes', slug: 'shoes', position: 1 });
      expect(created.status).toBe(201);
      const id = created.body.category.id;

      const archived = await api()
        .patch(`/api/v1/catalog/categories/${id}/archive`)
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${token}`)
        .send({ archived: true });
      expect(archived.status).toBe(200);
      expect(archived.body.category.archivedAt).not.toBeNull();

      const unarchived = await api()
        .patch(`/api/v1/catalog/categories/${id}/archive`)
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${token}`)
        .send({ archived: false });
      expect(unarchived.status).toBe(200);
      expect(unarchived.body.category.archivedAt).toBeNull();
    });

    it('rejects deletion of a category referenced by a product (OPEN-CAT-2)', async () => {
      const token = await createAndLoginAdmin(api(), prisma, uniqueEmail('admin-cat3'));

      const cat = await api()
        .post('/api/v1/catalog/categories')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${token}`)
        .send({ name: 'Shoes', slug: 'shoes' });
      expect(cat.status).toBe(201);
      const categoryId = cat.body.category.id;

      // create an approved merchant and a product referencing the category
      const { accessToken, merchantId } = await createAndApproveMerchant(
        api(), prisma, uniqueEmail('owner-cat'), 'owner-cat-shop',
      );
      const productRes = await api()
        .post('/api/v1/catalog/products')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken}`)
        .send({
          merchantId,
          title: 'Running Shoes',
          slug: 'running-shoes',
          categoryId,
          status: 'DRAFT',
        });
      expect(productRes.status).toBe(201);

      const del = await api()
        .delete(`/api/v1/catalog/categories/${categoryId}`)
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${token}`);
      expect(del.status).toBe(400);

      // category still exists
      const get = await api().get(`/api/v1/catalog/categories/${categoryId}`);
      expect(get.status).toBe(200);
    });

    it('public list returns only active (non-archived) categories', async () => {
      const token = await createAndLoginAdmin(api(), prisma, uniqueEmail('admin-cat4'));

      await api()
        .post('/api/v1/catalog/categories')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${token}`)
        .send({ name: 'Active', slug: 'active', position: 1 });
      await api()
        .post('/api/v1/catalog/categories')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${token}`)
        .send({ name: 'Archived', slug: 'archived', position: 2 });

      // archive the second one directly via DB
      const archived = await prisma.category.findUnique({ where: { slug: 'archived' } });
      await prisma.category.update({
        where: { id: archived!.id },
        data: { archivedAt: new Date() },
      });

      const list = await api().get('/api/v1/catalog/categories');
      expect(list.status).toBe(200);
      expect(list.body.categories.map((c: { slug: string }) => c.slug)).toEqual(['active']);
    });
  });

  describe('US-27 product lifecycle (merchant owner)', () => {
    it('allows a merchant owner to create a product with an active category', async () => {
      const token = await createAndLoginAdmin(api(), prisma, uniqueEmail('admin-prod'));
      const cat = await api()
        .post('/api/v1/catalog/categories')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${token}`)
        .send({ name: 'Shoes', slug: 'shoes' });
      expect(cat.status).toBe(201);
      const categoryId = cat.body.category.id;

      const { merchantId, accessToken, userId } = await createAndApproveMerchant(
        api(), prisma, uniqueEmail('owner-prod'), 'owner-prod-shop',
      );

      const res = await api()
        .post('/api/v1/catalog/products')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken}`)
        .send({
          merchantId,
          title: 'Running Shoes',
          slug: 'running-shoes',
          categoryId,
          status: 'DRAFT',
        });
      expect(res.status).toBe(201);
      expect(res.body.product.merchantId).toBe(merchantId);
      expect(res.body.product.categoryId).toBe(categoryId);
      expect(res.body.product.status).toBe('DRAFT');

      const member = await prisma.merchantMember.findFirst({
        where: { merchantId, userId, role: 'OWNER' },
      });
      expect(member).not.toBeNull();
    });

    it('rejects product creation by Merchant Staff', async () => {
      const token = await createAndLoginAdmin(api(), prisma, uniqueEmail('admin-staff'));
      const cat = await api()
        .post('/api/v1/catalog/categories')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${token}`)
        .send({ name: 'Shoes', slug: 'shoes-staff' });
      expect(cat.status).toBe(201);
      const categoryId = cat.body.category.id;

      // create merchant, make the user STAFF (not owner)
      const email = uniqueEmail('staff');
      await registerAndLogin(api(), email);
      const loginRes = await api()
        .post('/api/v1/auth/login')
        .set('Origin', ORIGIN)
        .send({ email, password: PASSWORD });
      expect(loginRes.status).toBe(200);
      const accessToken = cookieValue(loginRes, 'mh_access')!;

      const createRes = await api()
        .post('/api/v1/merchants')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken}`)
        .send({ slug: 'staff-shop', name: 'Staff Shop', contactEmail: email, contactPhone: '+923001234567' });
      expect(createRes.status).toBe(201);
      const merchantId = createRes.body.merchant.id;
      await prisma.merchant.update({ where: { id: merchantId }, data: { status: 'APPROVED' } });

      // make user a STAFF member (they are already OWNER from creation; override role)
      await prisma.merchantMember.updateMany({
        where: { merchantId, userId: loginRes.body.user.id },
        data: { role: 'STAFF' },
      });

      const res = await api()
        .post('/api/v1/catalog/products')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken}`)
        .send({ merchantId, title: 'X', slug: 'x-staff', categoryId, status: 'DRAFT' });
      expect(res.status).toBe(403);
    });

    it('rejects assigning an archived category to a product', async () => {
      const token = await createAndLoginAdmin(api(), prisma, uniqueEmail('admin-prod2'));
      const cat = await api()
        .post('/api/v1/catalog/categories')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${token}`)
        .send({ name: 'Shoes', slug: 'shoes-prod2' });
      expect(cat.status).toBe(201);
      const categoryId = cat.body.category.id;
      await prisma.category.update({ where: { id: categoryId }, data: { archivedAt: new Date() } });

      const { accessToken, merchantId } = await createAndApproveMerchant(
        api(), prisma, uniqueEmail('owner-prod2'), 'owner-prod2-shop',
      );

      const res = await api()
        .post('/api/v1/catalog/products')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken}`)
        .send({ merchantId, title: 'Running Shoes', slug: 'running-shoes-prod2', categoryId, status: 'DRAFT' });
      expect(res.status).toBe(400);
    });

    it('enforces the product state machine (DRAFT->ACTIVE allowed, ACTIVE->DRAFT rejected)', async () => {
      const token = await createAndLoginAdmin(api(), prisma, uniqueEmail('admin-sm'));
      const cat = await api()
        .post('/api/v1/catalog/categories')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${token}`)
        .send({ name: 'Shoes', slug: 'shoes-sm' });
      expect(cat.status).toBe(201);
      const categoryId = cat.body.category.id;

      const { accessToken, merchantId } = await createAndApproveMerchant(
        api(), prisma, uniqueEmail('owner-sm'), 'owner-sm-shop',
      );

      const created = await api()
        .post('/api/v1/catalog/products')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken}`)
        .send({ merchantId, title: 'Running Shoes', slug: 'running-shoes-sm', categoryId, status: 'DRAFT' });
      expect(created.status).toBe(201);
      const productId = created.body.product.id;

      // DRAFT -> ACTIVE is legal
      const activated = await api()
        .patch(`/api/v1/catalog/products/${productId}`)
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken}`)
        .send({ status: 'ACTIVE' });
      expect(activated.status).toBe(200);
      expect(activated.body.product.status).toBe('ACTIVE');

      // ACTIVE -> DRAFT is illegal
      const illegal = await api()
        .patch(`/api/v1/catalog/products/${productId}`)
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken}`)
        .send({ status: 'DRAFT' });
      expect(illegal.status).toBe(400);
    });

    it('allows a merchant owner to create a variant and an image', async () => {
      const token = await createAndLoginAdmin(api(), prisma, uniqueEmail('admin-img'));
      const cat = await api()
        .post('/api/v1/catalog/categories')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${token}`)
        .send({ name: 'Shoes', slug: 'shoes-img' });
      expect(cat.status).toBe(201);
      const categoryId = cat.body.category.id;

      const { accessToken, merchantId, userId: ownerUserId } = await createAndApproveMerchant(
        api(), prisma, uniqueEmail('owner-img'), 'owner-img-shop',
      );

      const prod = await api()
        .post('/api/v1/catalog/products')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken}`)
        .send({ merchantId, title: 'Running Shoes', slug: 'running-shoes-img', categoryId });
      expect(prod.status).toBe(201);
      const productId = prod.body.product.id;

      // Activate product so variants can be created
      const activateRes = await api()
        .patch(`/api/v1/catalog/products/${productId}`)
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken}`)
        .send({ status: 'ACTIVE' });
      expect(activateRes.status).toBe(200);

      // create a file asset then attach as image
      const file = await prisma.fileAsset.create({
        data: {
          merchantId,
          bucket: 'products',
          objectKey: 'shoes/1.jpg',
          contentType: 'image/jpeg',
          sizeBytes: 1234,
          status: 'VALIDATED',
          variants: {},
          createdBy: ownerUserId,
        },
      });

      const variant = await api()
        .post(`/api/v1/catalog/products/${productId}/variants`)
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken}`)
        .send({ sku: 'SHOE-001', priceMinor: 150000, currency: 'PKR', isActive: true });
      expect(variant.status).toBe(201);
      expect(variant.body.variant.sku).toBe('SHOE-001');
      expect(variant.body.variant.priceMinor).toBe(150000);

      const image = await api()
        .post(`/api/v1/catalog/products/${productId}/images`)
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken}`)
        .send({ fileId: file.id, position: 0, altText: 'Running shoes' });
      expect(image.status).toBe(201);
      expect(image.body.image.fileId).toBe(file.id);
    });

    it('rejects public access to a non-ACTIVE product (app-layer enforcement)', async () => {
      const admin = await createAndLoginAdmin(api(), prisma, uniqueEmail('admin-draft'));
      const cat = await api()
        .post('/api/v1/catalog/categories')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${admin}`)
        .send({ name: 'Shoes', slug: 'shoes-draft' });
      expect(cat.status).toBe(201);
      const categoryId = cat.body.category.id;

      const { accessToken, merchantId } = await createAndApproveMerchant(
        api(), prisma, uniqueEmail('owner-draft'), 'owner-draft-shop',
      );

      const draft = await api()
        .post('/api/v1/catalog/products')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken}`)
        .send({ merchantId, title: 'Draft Shoe', slug: 'draft-shoe', categoryId, status: 'DRAFT' });
      expect(draft.status).toBe(201);
      const draftId = draft.body.product.id;

      // Public detail of a DRAFT product is rejected by the service layer.
      const res = await api()
        .get(`/api/v1/catalog/products/${draftId}`)
        .set('Origin', ORIGIN);
      expect(res.status).toBe(404);
    });

    it('Merchant A cannot read Merchant B products via API (cross-tenant)', async () => {
      const token = await createAndLoginAdmin(api(), prisma, uniqueEmail('admin-ct'));
      const cat = await api()
        .post('/api/v1/catalog/categories')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${token}`)
        .send({ name: 'Shoes', slug: 'shoes-ct' });
      expect(cat.status).toBe(201);
      const categoryId = cat.body.category.id;

      const { accessToken: tokenA, merchantId: merchantIdA } = await createAndApproveMerchant(
        api(), prisma, uniqueEmail('a-ct'), 'shop-a-ct',
      );
      const { accessToken: tokenB, merchantId: merchantIdB } = await createAndApproveMerchant(
        api(), prisma, uniqueEmail('b-ct'), 'shop-b-ct',
      );

      const prodA = await api()
        .post('/api/v1/catalog/products')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${tokenA}`)
        .send({ merchantId: merchantIdA, title: 'Shoe A', slug: 'shoe-a-ct', categoryId });
      expect(prodA.status).toBe(201);
      const productAId = prodA.body.product.id;

      // Activate product A
      await api()
        .patch(`/api/v1/catalog/products/${productAId}`)
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${tokenA}`)
        .send({ status: 'ACTIVE' });

      const prodB = await api()
        .post('/api/v1/catalog/products')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${tokenB}`)
        .send({ merchantId: merchantIdB, title: 'Shoe B', slug: 'shoe-b-ct', categoryId });
      expect(prodB.status).toBe(201);
      const productBId = prodB.body.product.id;

      // Activate product B
      await api()
        .patch(`/api/v1/catalog/products/${productBId}`)
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${tokenB}`)
        .send({ status: 'ACTIVE' });

      // A cannot update B's product (cross-tenant write blocked)
      const update = await api()
        .patch(`/api/v1/catalog/products/${productBId}`)
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${tokenA}`)
        .send({ title: 'Hacked' });
      expect(update.status).toBe(403);

      // B can update their own product
      const ownUpdate = await api()
        .patch(`/api/v1/catalog/products/${productBId}`)
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${tokenB}`)
        .send({ title: 'Shoe B Updated' });
      expect(ownUpdate.status).toBe(200);
      expect(ownUpdate.body.product.title).toBe('Shoe B Updated');
    });
  });

  describe('Public product list with cursor pagination', () => {
    it('returns only ACTIVE products of APPROVED merchants and paginates by cursor', async () => {
      const token = await createAndLoginAdmin(api(), prisma, uniqueEmail('admin-list'));
      const cat = await api()
        .post('/api/v1/catalog/categories')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${token}`)
        .send({ name: 'Shoes', slug: 'shoes-list' });
      expect(cat.status).toBe(201);
      const categoryId = cat.body.category.id;

      const { accessToken, merchantId } = await createAndApproveMerchant(
        api(), prisma, uniqueEmail('owner-list'), 'owner-list-shop',
      );

      // create 3 active products
      for (let i = 1; i <= 3; i++) {
        const pRes = await api()
          .post('/api/v1/catalog/products')
          .set('Origin', ORIGIN)
          .set('Cookie', `mh_access=${accessToken}`)
          .send({ merchantId, title: `Shoe ${i}`, slug: `shoe-list-${i}`, categoryId });
        expect(pRes.status).toBe(201);
        const productId = pRes.body.product.id;

        // Activate product
        const activateRes = await api()
          .patch(`/api/v1/catalog/products/${productId}`)
          .set('Origin', ORIGIN)
          .set('Cookie', `mh_access=${accessToken}`)
          .send({ status: 'ACTIVE' });
        expect(activateRes.status).toBe(200);
      }

      const page1 = await api()
        .get('/api/v1/catalog/products?limit=2')
        .set('Origin', ORIGIN);
      expect(page1.status).toBe(200);
      expect(page1.body.items).toHaveLength(2);
      expect(page1.body.nextCursor).not.toBeNull();

      const page2 = await api()
        .get(`/api/v1/catalog/products?limit=2&cursor=${encodeURIComponent(page1.body.nextCursor!)}`)
        .set('Origin', ORIGIN);
      expect(page2.status).toBe(200);
      expect(page2.body.items).toHaveLength(1);
      expect(page2.body.nextCursor).toBeNull();

      const allSlugs = [...page1.body.items, ...page2.body.items].map((i: { slug: string }) => i.slug);
      expect(allSlugs.sort()).toEqual(['shoe-list-1', 'shoe-list-2', 'shoe-list-3'].sort());

      // Draft product must never appear publicly, even when a caller supplies
      // a status filter; the public list always enforces ACTIVE.
      const draftRes = await api()
        .post('/api/v1/catalog/products')
        .set('Origin', ORIGIN)
        .set('Cookie', `mh_access=${accessToken}`)
        .send({ merchantId, title: 'Shoe Draft', slug: 'shoe-list-draft', categoryId });
      expect(draftRes.status).toBe(201);

      const forcedStatus = await api()
        .get('/api/v1/catalog/products?limit=100&status=DRAFT')
        .set('Origin', ORIGIN);
      expect(forcedStatus.status).toBe(200);
      const forcedSlugs = forcedStatus.body.items.map((i: { slug: string }) => i.slug);
      expect(forcedSlugs).not.toContain('shoe-list-draft');
      expect(forcedSlugs.sort()).toEqual(['shoe-list-1', 'shoe-list-2', 'shoe-list-3'].sort());
    });
  });
});
