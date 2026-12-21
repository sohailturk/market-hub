import { INestApplication, RequestMethod } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ClsModule } from 'nestjs-cls';
import { LoggerModule } from 'nestjs-pino';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { ProblemDetailsFilter } from '../src/common/problem-details.filter';
import { AppConfigModule } from '../src/config.module';
import { PrismaModule } from '../src/platform/prisma.module';
import { PrismaService } from '../src/platform/prisma.service';
import { IdentityModule } from '../src/identity/identity.module';
import { MerchantsModule } from '../src/merchants/merchants.module';
import { CatalogModule } from '../src/catalog/catalog.module';
import { InventoryModule } from '../src/inventory/inventory.module';
import { CartModule } from '../src/cart/cart.module';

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

async function authHeaders(api: ReturnType<typeof request>, email: string): Promise<string> {
  const res = await api
    .post('/api/v1/auth/login')
    .set('Origin', ORIGIN)
    .send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return setCookies(res).join('; ');
}

async function setupMerchantAndVariant(
  api: ReturnType<typeof request>,
  prisma: PrismaService,
  email: string,
) {
  // Register and login as owner
  await api.post('/api/v1/auth/register').set('Origin', ORIGIN).send({
    fullName: 'Owner',
    email,
    password: PASSWORD,
  });

  // Create merchant
  const slug = `shop-${email.split('@')[0]}-${Date.now()}`;
  const mRes = await api
    .post('/api/v1/merchants')
    .set('Origin', ORIGIN)
    .set('Cookie', await authHeaders(api, email))
    .send({ slug, name: 'Test Shop', contactEmail: email, contactPhone: '+1234567890' });
  expect(mRes.status).toBe(201);
  const merchantId = mRes.body.merchant.id;

  // Approve merchant
  await prisma.merchant.update({ where: { id: merchantId }, data: { status: 'APPROVED' } });

  // Create product (defaults to DRAFT)
  const pRes = await api
    .post('/api/v1/catalog/products')
    .set('Origin', ORIGIN)
    .set('Cookie', await authHeaders(api, email))
    .send({ merchantId, title: 'Test Product', slug: `p-${Date.now()}` });
  expect(pRes.status).toBe(201);
  const productId = pRes.body.product.id;

  // Activate product so variants can be created
  const activateRes = await api
    .patch(`/api/v1/catalog/products/${productId}`)
    .set('Origin', ORIGIN)
    .set('Cookie', await authHeaders(api, email))
    .send({ status: 'ACTIVE' });
  expect(activateRes.status).toBe(200);

  // Create variant
  const vRes = await api
    .post(`/api/v1/catalog/products/${productId}/variants`)
    .set('Origin', ORIGIN)
    .set('Cookie', await authHeaders(api, email))
    .send({ sku: `SKU-${Date.now()}`, priceMinor: 100000, currency: 'PKR', isActive: true });
  expect(vRes.status).toBe(201);

  return { merchantId, variantId: vRes.body.variant.id };
}

let app: INestApplication;
let api: ReturnType<typeof request>;
let prisma: PrismaService;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ClsModule.forRoot({ global: true, middleware: { mount: false, generateId: false } }),
      LoggerModule.forRoot({
        pinoHttp: { level: 'silent' },
      }),
      AppConfigModule,
      PrismaModule,
      IdentityModule,
      MerchantsModule,
      CatalogModule,
      InventoryModule,
      CartModule,
    ],
    providers: [{ provide: APP_FILTER, useClass: ProblemDetailsFilter }],
  }).compile();

  app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api/v1', {
    exclude: [
      { path: 'health', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
    ],
  });
  await app.init();
  api = request(app.getHttpServer());
  prisma = moduleRef.get(PrismaService);
});

afterAll(async () => {
  await app.close();
});

describe('M6 Inventory', () => {
  it('allows merchant owner to receive stock and records movement', async () => {
    const email = `invowner-${Date.now()}@example.com`;
    const { variantId } = await setupMerchantAndVariant(api, prisma, email);
    const cookie = await authHeaders(api, email);

    const res = await api
      .post(`/api/v1/inventory/variants/${variantId}/adjust`)
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .send({ delta: 50, reason: 'RECEIVE' });
    expect(res.status).toBe(200);
    expect(res.body.inventory.onHand).toBe(50);
    expect(res.body.inventory.reserved).toBe(0);
    expect(res.body.movement.reason).toBe('RECEIVE');
    expect(res.body.movement.delta).toBe(50);
  });

  it('rejects adjustment that would make on_hand negative', async () => {
    const email = `negowner-${Date.now()}@example.com`;
    const { variantId } = await setupMerchantAndVariant(api, prisma, email);
    const cookie = await authHeaders(api, email);

    const res = await api
      .post(`/api/v1/inventory/variants/${variantId}/adjust`)
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .send({ delta: -10, reason: 'ADJUSTMENT' });
    expect(res.status).toBe(400);
  });

  it('rejects stock adjustment for non-approved merchant', async () => {
    const email = `unapproved-${Date.now()}@example.com`;
    await api.post('/api/v1/auth/register').set('Origin', ORIGIN).send({
      fullName: 'Owner', email, password: PASSWORD,
    });
    const slug = `unapp-${Date.now()}`;
    const mRes = await api
      .post('/api/v1/merchants')
      .set('Origin', ORIGIN)
      .set('Cookie', await authHeaders(api, email))
      .send({ slug, name: 'Unapproved', contactEmail: email, contactPhone: '+1234567890' });
    expect(mRes.status).toBe(201);
    const merchantId = mRes.body.merchant.id;
    // Leave merchant as PENDING (not APPROVED)

    const pRes = await api
      .post('/api/v1/catalog/products')
      .set('Origin', ORIGIN)
      .set('Cookie', await authHeaders(api, email))
      .send({ merchantId, title: 'P', slug: `u-${Date.now()}` });
    expect(pRes.status).toBe(201);

    // Activate product
    const activateRes = await api
      .patch(`/api/v1/catalog/products/${pRes.body.product.id}`)
      .set('Origin', ORIGIN)
      .set('Cookie', await authHeaders(api, email))
      .send({ status: 'ACTIVE' });
    expect(activateRes.status).toBe(200);

    // Try to create variant for non-approved merchant - should fail
    const vRes = await api
      .post(`/api/v1/catalog/products/${pRes.body.product.id}/variants`)
      .set('Origin', ORIGIN)
      .set('Cookie', await authHeaders(api, email))
      .send({ sku: `U-${Date.now()}`, priceMinor: 1000, currency: 'PKR', isActive: true });
    expect(vRes.status).toBe(400);
  });

  it('rejects cross-tenant stock adjustment', async () => {
    const emailA = `crossa-${Date.now()}@example.com`;
    const { variantId: variantIdA } = await setupMerchantAndVariant(api, prisma, emailA);
    const cookieA = await authHeaders(api, emailA);

    // Receive stock for merchant A's variant
    await api
      .post(`/api/v1/inventory/variants/${variantIdA}/adjust`)
      .set('Origin', ORIGIN)
      .set('Cookie', cookieA)
      .send({ delta: 10, reason: 'RECEIVE' });

    // Merchant B tries to adjust merchant A's variant
    const emailB = `crossb-${Date.now()}@example.com`;
    await setupMerchantAndVariant(api, prisma, emailB);
    // Use merchant A's variantId but merchant B's auth cookie
    const res = await api
      .post(`/api/v1/inventory/variants/${variantIdA}/adjust`)
      .set('Origin', ORIGIN)
      .set('Cookie', await authHeaders(api, emailB))
      .send({ delta: 5, reason: 'RECEIVE' });
    expect(res.status).toBe(403);
  });
});

describe('M6 Cart', () => {
  it('allows guest to add item to cart', async () => {
    const email = `cartowner-${Date.now()}@example.com`;
    const { variantId } = await setupMerchantAndVariant(api, prisma, email);
    const cookie = await authHeaders(api, email);

    // Receive stock
    await api
      .post(`/api/v1/inventory/variants/${variantId}/adjust`)
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .send({ delta: 10, reason: 'RECEIVE' });

    const guestToken = randomUUID();
    const addRes = await api
      .post('/api/v1/cart/items')
      .set('Origin', ORIGIN)
      .set('X-Guest-Token', guestToken)
      .send({ variantId, quantity: 3 });
    expect(addRes.status).toBe(200);
    expect(addRes.body.cartItem.quantity).toBe(3);

    const getRes = await api
      .get('/api/v1/cart')
      .set('Origin', ORIGIN)
      .set('X-Guest-Token', guestToken);
    expect(getRes.status).toBe(200);
    expect(getRes.body.items.length).toBe(1);
    expect(getRes.body.items[0].quantity).toBe(3);
  });

  it('updates quantity instead of creating duplicate line', async () => {
    const email = `dupowner-${Date.now()}@example.com`;
    const { variantId } = await setupMerchantAndVariant(api, prisma, email);
    const cookie = await authHeaders(api, email);

    await api
      .post(`/api/v1/inventory/variants/${variantId}/adjust`)
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .send({ delta: 10, reason: 'RECEIVE' });

    const guestToken = randomUUID();
    await api
      .post('/api/v1/cart/items')
      .set('Origin', ORIGIN)
      .set('X-Guest-Token', guestToken)
      .send({ variantId, quantity: 2 });
    const add2 = await api
      .post('/api/v1/cart/items')
      .set('Origin', ORIGIN)
      .set('X-Guest-Token', guestToken)
      .send({ variantId, quantity: 3 });
    expect(add2.status).toBe(200);
    expect(add2.body.cartItem.quantity).toBe(5);
  });

  it('rejects quantity exceeding available stock', async () => {
    const email = `stockowner-${Date.now()}@example.com`;
    const { variantId } = await setupMerchantAndVariant(api, prisma, email);
    const cookie = await authHeaders(api, email);

    await api
      .post(`/api/v1/inventory/variants/${variantId}/adjust`)
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .send({ delta: 2, reason: 'RECEIVE' });

    const guestToken = randomUUID();
    const res = await api
      .post('/api/v1/cart/items')
      .set('Origin', ORIGIN)
      .set('X-Guest-Token', guestToken)
      .send({ variantId, quantity: 5 });
    expect(res.status).toBe(400);
  });

  it('allows guest to update and remove cart item', async () => {
    const email = `modowner-${Date.now()}@example.com`;
    const { variantId } = await setupMerchantAndVariant(api, prisma, email);
    const cookie = await authHeaders(api, email);

    await api
      .post(`/api/v1/inventory/variants/${variantId}/adjust`)
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .send({ delta: 10, reason: 'RECEIVE' });

    const guestToken = randomUUID();
    await api
      .post('/api/v1/cart/items')
      .set('Origin', ORIGIN)
      .set('X-Guest-Token', guestToken)
      .send({ variantId, quantity: 2 });

    const updRes = await api
      .patch(`/api/v1/cart/items/${variantId}`)
      .set('Origin', ORIGIN)
      .set('X-Guest-Token', guestToken)
      .send({ quantity: 5 });
    expect(updRes.status).toBe(200);
    expect(updRes.body.cartItem.quantity).toBe(5);

    const delRes = await api
      .delete(`/api/v1/cart/items/${variantId}`)
      .set('Origin', ORIGIN)
      .set('X-Guest-Token', guestToken);
    expect(delRes.status).toBe(200);
    expect(delRes.body.removed).toBe(true);

    const getRes = await api
      .get('/api/v1/cart')
      .set('Origin', ORIGIN)
      .set('X-Guest-Token', guestToken);
    expect(getRes.body.items.length).toBe(0);
  });
});
