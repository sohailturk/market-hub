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
import { CheckoutModule } from '../src/checkout/checkout.module';

const ORIGIN = 'http://localhost:18080';
const PASSWORD = 'CorrectHorseBattery1!';

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.DATABASE_URL ??=
  'postgresql://markethub_owner:markethub_owner_dev@localhost:5432/markethub';
process.env.ACCESS_TOKEN_SECRET =
  'test-only-access-secret-0123456789abcdef0123456789';
process.env.APP_ORIGIN = ORIGIN;

let counter = 0;
function uniqEmail(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now()}-${counter}@example.com`;
}

function setCookies(res: request.Response): string {
  const header = res.headers['set-cookie'] as unknown;
  if (!header) return '';
  return (Array.isArray(header) ? header : [String(header)]).join('; ');
}

type Api = ReturnType<typeof request>;

async function registerAndLogin(
  api: Api,
  email: string,
): Promise<{ cookie: string; userId: string }> {
  await api
    .post('/api/v1/auth/register')
    .set('Origin', ORIGIN)
    .send({ fullName: 'Test User', email, password: PASSWORD });
  const res = await api
    .post('/api/v1/auth/login')
    .set('Origin', ORIGIN)
    .send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return { cookie: setCookies(res), userId: res.body.user.id };
}

interface ShopSetup {
  merchantId: string;
  productId: string;
  variantId: string;
}

async function setupShop(
  api: Api,
  prisma: PrismaService,
  opts: {
    email: string;
    priceMinor: number;
    stock: number;
    commissionBps?: number;
    sku?: string;
    title?: string;
  },
): Promise<ShopSetup> {
  const { cookie } = await registerAndLogin(api, opts.email);

  const slug = `shop-${opts.email.split('@')[0]}`;
  const mRes = await api
    .post('/api/v1/merchants')
    .set('Origin', ORIGIN)
    .set('Cookie', cookie)
    .send({
      slug,
      name: 'Test Shop',
      contactEmail: opts.email,
      contactPhone: '+923000000000',
    });
  expect(mRes.status).toBe(201);
  const merchantId = mRes.body.merchant.id as string;

  await prisma.merchant.update({
    where: { id: merchantId },
    data: {
      status: 'APPROVED',
      commissionBps: opts.commissionBps ?? 0,
    },
  });

  const pRes = await api
    .post('/api/v1/catalog/products')
    .set('Origin', ORIGIN)
    .set('Cookie', cookie)
    .send({
      merchantId,
      title: opts.title ?? 'Test Product',
      slug: `p-${randomUUID().slice(0, 8)}`,
    });
  expect(pRes.status).toBe(201);
  const productId = pRes.body.product.id as string;

  // Activate product so variants can be created
  const activateRes = await api
    .patch(`/api/v1/catalog/products/${productId}`)
    .set('Origin', ORIGIN)
    .set('Cookie', cookie)
    .send({ status: 'ACTIVE' });
  expect(activateRes.status).toBe(200);

  const vRes = await api
    .post(`/api/v1/catalog/products/${productId}/variants`)
    .set('Origin', ORIGIN)
    .set('Cookie', cookie)
    .send({
      sku: opts.sku ?? `SKU-${randomUUID().slice(0, 8)}`,
      priceMinor: opts.priceMinor,
      currency: 'PKR',
      isActive: true,
    });
  expect(vRes.status).toBe(201);
  const variantId = vRes.body.variant.id as string;

  if (opts.stock > 0) {
    const sRes = await api
      .post(`/api/v1/inventory/variants/${variantId}/adjust`)
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .send({ delta: opts.stock, reason: 'RECEIVE' });
    expect(sRes.status).toBe(200);
  }

  return { merchantId, productId, variantId };
}

async function createAddress(api: Api, cookie: string): Promise<string> {
  const res = await api
    .post('/api/v1/addresses')
    .set('Origin', ORIGIN)
    .set('Cookie', cookie)
    .send({
      recipientName: 'Test Buyer',
      phone: '03001234567',
      line1: '1 Main Street',
      city: 'Karachi',
      province: 'Sindh',
      country: 'PK',
      isDefault: true,
    });
  expect(res.status).toBe(201);
  return res.body.address.id as string;
}

async function addToCart(
  api: Api,
  cookie: string,
  variantId: string,
  quantity: number,
): Promise<void> {
  const res = await api
    .post('/api/v1/cart/items')
    .set('Origin', ORIGIN)
    .set('Cookie', cookie)
    .send({ variantId, quantity });
  expect(res.status).toBe(200);
}

function checkoutRequest(
  api: Api,
  cookie: string,
  addressId: string,
  idempotencyKey?: string,
  extraBody?: Record<string, unknown>,
) {
  let req = api
    .post('/api/v1/checkout')
    .set('Origin', ORIGIN)
    .set('Cookie', cookie);
  if (idempotencyKey) {
    req = req.set('Idempotency-Key', idempotencyKey);
  }
  return req.send({ addressId, ...extraBody });
}

let app: INestApplication;
let api: Api;
let prisma: PrismaService;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ClsModule.forRoot({
        global: true,
        middleware: { mount: false, generateId: false },
      }),
      LoggerModule.forRoot({ pinoHttp: { level: 'silent' } }),
      AppConfigModule,
      PrismaModule,
      IdentityModule,
      MerchantsModule,
      CatalogModule,
      InventoryModule,
      CartModule,
      CheckoutModule,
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

describe('M7 Checkout', () => {
  it('checks out a multi-merchant cart in one transaction (US-13)', async () => {
    const shopA = await setupShop(api, prisma, {
      email: uniqEmail('shopa'),
      priceMinor: 100000,
      stock: 10,
      commissionBps: 1000,
      sku: 'A-SKU-1',
      title: 'Alpha Widget',
    });
    const shopB = await setupShop(api, prisma, {
      email: uniqEmail('shopb'),
      priceMinor: 50000,
      stock: 10,
      commissionBps: 500,
      sku: 'B-SKU-1',
      title: 'Beta Gadget',
    });
    const { cookie } = await registerAndLogin(api, uniqEmail('buyer'));
    const addressId = await createAddress(api, cookie);
    await addToCart(api, cookie, shopA.variantId, 2);
    await addToCart(api, cookie, shopB.variantId, 1);

    const res = await checkoutRequest(api, cookie, addressId, randomUUID());
    expect(res.status).toBe(201);

    const order = res.body.order;
    expect(order.orderNumber).toMatch(/^MH-\d+$/);
    expect(order.status).toBe('PENDING_PAYMENT');
    expect(order.currency).toBe('PKR');
    expect(order.subtotalMinor).toBe(250000);
    expect(order.shippingMinor).toBe(0);
    expect(order.discountMinor).toBe(0);
    expect(order.totalMinor).toBe(250000);
    expect(order.shippingAddress.city).toBe('Karachi');
    expect(order.merchantOrders).toHaveLength(2);
    expect(order.payment.status).toBe('PENDING');
    expect(order.payment.amountMinor).toBe(250000);
    expect(order.payment.provider).toBe('FAKE');

    const moA = order.merchantOrders.find(
      (m: { merchantId: string }) => m.merchantId === shopA.merchantId,
    );
    const moB = order.merchantOrders.find(
      (m: { merchantId: string }) => m.merchantId === shopB.merchantId,
    );
    expect(moA.status).toBe('PENDING');
    expect(moA.subtotalMinor).toBe(200000);
    expect(moA.commissionBps).toBe(1000);
    expect(moA.commissionMinor).toBe(20000);
    expect(moA.payoutMinor).toBe(180000);
    expect(moA.items).toHaveLength(1);
    expect(moA.items[0].productTitle).toBe('Alpha Widget');
    expect(moA.items[0].sku).toBe('A-SKU-1');
    expect(moA.items[0].unitPriceMinor).toBe(100000);
    expect(moA.items[0].quantity).toBe(2);
    expect(moA.items[0].lineTotalMinor).toBe(200000);

    expect(moB.subtotalMinor).toBe(50000);
    expect(moB.commissionBps).toBe(500);
    expect(moB.commissionMinor).toBe(2500);
    expect(moB.payoutMinor).toBe(47500);

    // 15-minute hold (US-15).
    const holdMs =
      Date.parse(order.expiresAt) - Date.parse(order.placedAt);
    expect(holdMs).toBeGreaterThan(14 * 60 * 1000);
    expect(holdMs).toBeLessThan(16 * 60 * 1000);

    // Cart cleared, stock reserved, durable outbox event + history written.
    const cartRes = await api
      .get('/api/v1/cart')
      .set('Origin', ORIGIN)
      .set('Cookie', cookie);
    expect(cartRes.body.items).toHaveLength(0);

    const invA = await prisma.inventoryItem.findUnique({
      where: { variantId: shopA.variantId },
    });
    expect(invA?.reserved).toBe(2);
    expect(invA?.onHand).toBe(10);

    const reservations = await prisma.inventoryReservation.findMany({
      where: { orderId: order.id },
    });
    expect(reservations).toHaveLength(2);
    expect(reservations.every((r) => r.status === 'HELD')).toBe(true);

    const outbox = await prisma.outboxEvent.findFirst({
      where: { aggregateId: order.id, type: 'ORDER_PLACED' },
    });
    expect(outbox).not.toBeNull();

    const history = await prisma.orderStatusHistory.findMany({
      where: { entityId: order.id },
    });
    expect(history.length).toBeGreaterThanOrEqual(1);
  });

  it('rejects checkout without an Idempotency-Key and creates no order', async () => {
    const shop = await setupShop(api, prisma, {
      email: uniqEmail('nokey'),
      priceMinor: 1000,
      stock: 5,
    });
    const { cookie, userId } = await registerAndLogin(api, uniqEmail('buyer'));
    const addressId = await createAddress(api, cookie);
    await addToCart(api, cookie, shop.variantId, 1);

    const before = await prisma.order.count({ where: { customerId: userId } });
    const res = await checkoutRequest(api, cookie, addressId);
    expect(res.status).toBe(400);
    const after = await prisma.order.count({ where: { customerId: userId } });
    expect(after).toBe(before);
  });

  it('double submit with the same key returns the stored order once (US-13)', async () => {
    const shop = await setupShop(api, prisma, {
      email: uniqEmail('dbl'),
      priceMinor: 7500,
      stock: 5,
    });
    const { cookie, userId } = await registerAndLogin(api, uniqEmail('buyer'));
    const addressId = await createAddress(api, cookie);
    await addToCart(api, cookie, shop.variantId, 1);
    const key = randomUUID();

    const first = await checkoutRequest(api, cookie, addressId, key);
    expect(first.status).toBe(201);

    const second = await checkoutRequest(api, cookie, addressId, key);
    expect(second.status).toBe(201);
    expect(second.body.order.id).toBe(first.body.order.id);

    const orders = await prisma.order.count({
      where: { customerId: userId },
    });
    expect(orders).toBe(1);
    const payments = await prisma.payment.count({
      where: { orderId: first.body.order.id },
    });
    expect(payments).toBe(1);
  });

  it('same key with a different request body is rejected (OPEN-CHECKOUT-1)', async () => {
    const shop = await setupShop(api, prisma, {
      email: uniqEmail('diffbody'),
      priceMinor: 7500,
      stock: 5,
    });
    const { cookie } = await registerAndLogin(api, uniqEmail('buyer'));
    const addressId = await createAddress(api, cookie);
    const otherAddressId = await createAddress(api, cookie);
    await addToCart(api, cookie, shop.variantId, 1);
    const key = randomUUID();

    const first = await checkoutRequest(api, cookie, addressId, key);
    expect(first.status).toBe(201);

    // Cart was cleared by the first checkout; restock the cart so only the
    // body difference can fail.
    await addToCart(api, cookie, shop.variantId, 1);
    const second = await checkoutRequest(api, cookie, otherAddressId, key);
    expect(second.status).toBe(409);
  });

  it('two buyers competing for one unit: exactly one order (US-14)', async () => {
    const shop = await setupShop(api, prisma, {
      email: uniqEmail('race'),
      priceMinor: 9900,
      stock: 1,
    });
    const buyerA = await registerAndLogin(api, uniqEmail('buyera'));
    const buyerB = await registerAndLogin(api, uniqEmail('buyerb'));
    const addressA = await createAddress(api, buyerA.cookie);
    const addressB = await createAddress(api, buyerB.cookie);
    await addToCart(api, buyerA.cookie, shop.variantId, 1);
    await addToCart(api, buyerB.cookie, shop.variantId, 1);

    const [resA, resB] = await Promise.all([
      checkoutRequest(api, buyerA.cookie, addressA, randomUUID()),
      checkoutRequest(api, buyerB.cookie, addressB, randomUUID()),
    ]);
    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([201, 400]);

    const inv = await prisma.inventoryItem.findUnique({
      where: { variantId: shop.variantId },
    });
    expect(inv?.onHand).toBe(1);
    expect(inv?.reserved).toBe(1);

    const orders = await prisma.order.count({
      where: { customerId: { in: [buyerA.userId, buyerB.userId] } },
    });
    expect(orders).toBe(1);
  });

  it('concurrent double submit with the same key creates one order (US-14)', async () => {
    const shop = await setupShop(api, prisma, {
      email: uniqEmail('conc'),
      priceMinor: 5000,
      stock: 5,
    });
    const { cookie, userId } = await registerAndLogin(api, uniqEmail('buyer'));
    const addressId = await createAddress(api, cookie);
    await addToCart(api, cookie, shop.variantId, 1);
    const key = randomUUID();

    const [r1, r2] = await Promise.all([
      checkoutRequest(api, cookie, addressId, key),
      checkoutRequest(api, cookie, addressId, key),
    ]);
    const ok = [r1, r2].filter((r) => r.status === 201);
    expect(ok.length).toBeGreaterThanOrEqual(1);

    const orders = await prisma.order.count({
      where: { customerId: userId },
    });
    expect(orders).toBe(1);
  });

  it('insufficient stock rolls back: no order, no reservation, cart intact', async () => {
    const shop = await setupShop(api, prisma, {
      email: uniqEmail('insuff'),
      priceMinor: 5000,
      stock: 3,
    });
    const { cookie, userId } = await registerAndLogin(api, uniqEmail('buyer'));
    const addressId = await createAddress(api, cookie);
    await addToCart(api, cookie, shop.variantId, 2);

    // Another buyer takes 2 of the 3 units, leaving 1 available.
    const other = await registerAndLogin(api, uniqEmail('other'));
    const otherAddress = await createAddress(api, other.cookie);
    await addToCart(api, other.cookie, shop.variantId, 2);
    const taken = await checkoutRequest(
      api,
      other.cookie,
      otherAddress,
      randomUUID(),
    );
    expect(taken.status).toBe(201);

    const res = await checkoutRequest(api, cookie, addressId, randomUUID());
    expect(res.status).toBe(400);

    const orders = await prisma.order.count({
      where: { customerId: userId },
    });
    expect(orders).toBe(0);

    const inv = await prisma.inventoryItem.findUnique({
      where: { variantId: shop.variantId },
    });
    expect(inv?.reserved).toBe(2);

    const cartRes = await api
      .get('/api/v1/cart')
      .set('Origin', ORIGIN)
      .set('Cookie', cookie);
    expect(cartRes.body.items).toHaveLength(1);
    expect(cartRes.body.items[0].quantity).toBe(2);
  });

  it('rejects checkout with an empty cart', async () => {
    const { cookie } = await registerAndLogin(api, uniqEmail('buyer'));
    const addressId = await createAddress(api, cookie);
    const res = await checkoutRequest(api, cookie, addressId, randomUUID());
    expect(res.status).toBe(400);
  });

  it('order snapshot keeps its price after the variant price changes (US-16)', async () => {
    const shop = await setupShop(api, prisma, {
      email: uniqEmail('snap'),
      priceMinor: 12345,
      stock: 5,
    });
    const { cookie } = await registerAndLogin(api, uniqEmail('buyer'));
    const addressId = await createAddress(api, cookie);
    await addToCart(api, cookie, shop.variantId, 1);

    const res = await checkoutRequest(api, cookie, addressId, randomUUID());
    expect(res.status).toBe(201);
    const orderId = res.body.order.id;

    await prisma.productVariant.update({
      where: { id: shop.variantId },
      data: { priceMinor: 99999 },
    });

    const getRes = await api
      .get(`/api/v1/orders/${orderId}`)
      .set('Origin', ORIGIN)
      .set('Cookie', cookie);
    expect(getRes.status).toBe(200);
    expect(getRes.body.order.merchantOrders[0].items[0].unitPriceMinor).toBe(
      12345,
    );
    expect(getRes.body.order.totalMinor).toBe(12345);
  });

  it('another customer cannot read the order; list shows only own orders (US-16)', async () => {
    const shop = await setupShop(api, prisma, {
      email: uniqEmail('iso'),
      priceMinor: 5000,
      stock: 5,
    });
    const owner = await registerAndLogin(api, uniqEmail('owner'));
    const intruder = await registerAndLogin(api, uniqEmail('intruder'));
    const addressId = await createAddress(api, owner.cookie);
    await addToCart(api, owner.cookie, shop.variantId, 1);
    const res = await checkoutRequest(api, owner.cookie, addressId, randomUUID());
    expect(res.status).toBe(201);

    const getRes = await api
      .get(`/api/v1/orders/${res.body.order.id}`)
      .set('Origin', ORIGIN)
      .set('Cookie', intruder.cookie);
    expect(getRes.status).toBe(404);

    const listRes = await api
      .get('/api/v1/orders')
      .set('Origin', ORIGIN)
      .set('Cookie', intruder.cookie);
    expect(listRes.status).toBe(200);
    expect(listRes.body.items).toHaveLength(0);

    const ownList = await api
      .get('/api/v1/orders')
      .set('Origin', ORIGIN)
      .set('Cookie', owner.cookie);
    expect(ownList.body.items).toHaveLength(1);
    expect(ownList.body.items[0].id).toBe(res.body.order.id);
  });

  it('requires authentication', async () => {
    const res = await api
      .post('/api/v1/checkout')
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', randomUUID())
      .send({ addressId: randomUUID() });
    expect(res.status).toBe(401);

    const listRes = await api.get('/api/v1/orders').set('Origin', ORIGIN);
    expect(listRes.status).toBe(401);
  });

  it('rechecks sellability inside the transaction (archived product)', async () => {
    const shop = await setupShop(api, prisma, {
      email: uniqEmail('arch'),
      priceMinor: 5000,
      stock: 5,
    });
    const { cookie, userId } = await registerAndLogin(api, uniqEmail('buyer'));
    const addressId = await createAddress(api, cookie);
    await addToCart(api, cookie, shop.variantId, 1);

    await prisma.product.update({
      where: { id: shop.productId },
      data: { status: 'ARCHIVED' },
    });

    const res = await checkoutRequest(api, cookie, addressId, randomUUID());
    expect(res.status).toBe(400);

    const orders = await prisma.order.count({
      where: { customerId: userId },
    });
    expect(orders).toBe(0);
    const inv = await prisma.inventoryItem.findUnique({
      where: { variantId: shop.variantId },
    });
    expect(inv?.reserved).toBe(0);
  });

  it('ignores client-supplied totals', async () => {
    const shop = await setupShop(api, prisma, {
      email: uniqEmail('totals'),
      priceMinor: 4200,
      stock: 5,
    });
    const { cookie } = await registerAndLogin(api, uniqEmail('buyer'));
    const addressId = await createAddress(api, cookie);
    await addToCart(api, cookie, shop.variantId, 2);

    const res = await checkoutRequest(api, cookie, addressId, randomUUID(), {
      totalMinor: 1,
      subtotalMinor: 1,
      commissionMinor: 0,
    });
    expect(res.status).toBe(201);
    expect(res.body.order.totalMinor).toBe(8400);
    expect(res.body.order.subtotalMinor).toBe(8400);
  });

  it('addresses are owner-scoped with a single default', async () => {
    const alice = await registerAndLogin(api, uniqEmail('alice'));
    const bob = await registerAndLogin(api, uniqEmail('bob'));

    const firstId = await createAddress(api, alice.cookie);
    const secondRes = await api
      .post('/api/v1/addresses')
      .set('Origin', ORIGIN)
      .set('Cookie', alice.cookie)
      .send({
        recipientName: 'Alice Two',
        phone: '03007654321',
        line1: '2 Second Street',
        city: 'Lahore',
        province: 'Punjab',
        country: 'PK',
        isDefault: true,
      });
    expect(secondRes.status).toBe(201);
    const secondId = secondRes.body.address.id;

    const list = await api
      .get('/api/v1/addresses')
      .set('Origin', ORIGIN)
      .set('Cookie', alice.cookie);
    expect(list.status).toBe(200);
    const defaults = list.body.items.filter(
      (a: { isDefault: boolean }) => a.isDefault,
    );
    expect(defaults).toHaveLength(1);
    expect(defaults[0].id).toBe(secondId);

    // Bob cannot read Alice's address, and cannot check out with it.
    const bobGet = await api
      .get(`/api/v1/addresses/${firstId}`)
      .set('Origin', ORIGIN)
      .set('Cookie', bob.cookie);
    expect(bobGet.status).toBe(404);

    const shop = await setupShop(api, prisma, {
      email: uniqEmail('addrshop'),
      priceMinor: 1000,
      stock: 5,
    });
    await addToCart(api, bob.cookie, shop.variantId, 1);
    const bobCheckout = await checkoutRequest(
      api,
      bob.cookie,
      firstId,
      randomUUID(),
    );
    expect(bobCheckout.status).toBe(404);

    // Update and delete own address.
    const patch = await api
      .patch(`/api/v1/addresses/${firstId}`)
      .set('Origin', ORIGIN)
      .set('Cookie', alice.cookie)
      .send({ city: 'Islamabad' });
    expect(patch.status).toBe(200);
    expect(patch.body.address.city).toBe('Islamabad');

    const del = await api
      .delete(`/api/v1/addresses/${firstId}`)
      .set('Origin', ORIGIN)
      .set('Cookie', alice.cookie);
    expect(del.status).toBe(200);
    const gone = await api
      .get(`/api/v1/addresses/${firstId}`)
      .set('Origin', ORIGIN)
      .set('Cookie', alice.cookie);
    expect(gone.status).toBe(404);
  });
});
