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
import { PaymentsModule } from '../src/payments/payments.module';
import {
  createFakeWebhookSignature,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_TIMESTAMP_HEADER,
} from '../src/payments/fake-payment.adapter';

const ORIGIN = 'http://localhost:18080';
const PASSWORD = 'CorrectHorseBattery1!';
const WEBHOOK_SECRET = 'test-only-webhook-secret-0123456789abcdef0123';

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.DATABASE_URL ??=
  'postgresql://markethub_owner:markethub_owner_dev@localhost:5432/markethub';
process.env.ACCESS_TOKEN_SECRET =
  'test-only-access-secret-0123456789abcdef0123456789';
process.env.PAYMENT_WEBHOOK_SECRET = WEBHOOK_SECRET;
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
  opts: { email: string; priceMinor: number; stock: number },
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
    data: { status: 'APPROVED', commissionBps: 1000 },
  });

  const pRes = await api
    .post('/api/v1/catalog/products')
    .set('Origin', ORIGIN)
    .set('Cookie', cookie)
    .send({
      merchantId,
      title: 'Payable Product',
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
      sku: `SKU-${randomUUID().slice(0, 8)}`,
      priceMinor: opts.priceMinor,
      currency: 'PKR',
      isActive: true,
    });
  expect(vRes.status).toBe(201);
  const variantId = vRes.body.variant.id as string;

  const sRes = await api
    .post(`/api/v1/inventory/variants/${variantId}/adjust`)
    .set('Origin', ORIGIN)
    .set('Cookie', cookie)
    .send({ delta: opts.stock, reason: 'RECEIVE' });
  expect(sRes.status).toBe(200);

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

interface PendingOrder {
  shop: ShopSetup;
  buyerCookie: string;
  orderId: string;
  orderNumber: string;
  totalMinor: number;
  providerPaymentId: string;
}

/** Creates an order via checkout; the post-commit fake initiation has run. */
async function setupPendingOrder(opts: {
  stock: number;
  priceMinor?: number;
  quantity?: number;
}): Promise<PendingOrder> {
  const shop = await setupShop(api, prisma, {
    email: uniqEmail('payshop'),
    priceMinor: opts.priceMinor ?? 5000,
    stock: opts.stock,
  });
  const buyer = await registerAndLogin(api, uniqEmail('buyer'));
  const addressId = await createAddress(api, buyer.cookie);
  await addToCart(api, buyer.cookie, shop.variantId, opts.quantity ?? 1);

  const res = await api
    .post('/api/v1/checkout')
    .set('Origin', ORIGIN)
    .set('Cookie', buyer.cookie)
    .set('Idempotency-Key', randomUUID())
    .send({ addressId });
  expect(res.status).toBe(201);

  return {
    shop,
    buyerCookie: buyer.cookie,
    orderId: res.body.order.id,
    orderNumber: res.body.order.orderNumber,
    totalMinor: res.body.order.totalMinor,
    providerPaymentId: res.body.order.payment.providerPaymentId,
  };
}

interface SignedWebhook {
  rawBody: string;
  timestamp: string;
  signature: string;
}

function signWebhook(
  payload: Record<string, unknown>,
  opts?: { timestamp?: number; secret?: string },
): SignedWebhook {
  const rawBody = JSON.stringify(payload);
  const timestamp = String(
    opts?.timestamp ?? Math.floor(Date.now() / 1000),
  );
  const signature = createFakeWebhookSignature(
    opts?.secret ?? WEBHOOK_SECRET,
    timestamp,
    rawBody,
  );
  return { rawBody, timestamp, signature };
}

function postSignedWebhook(signed: SignedWebhook) {
  return api
    .post('/api/v1/payments/webhook')
    .set('Content-Type', 'application/json')
    .set(WEBHOOK_TIMESTAMP_HEADER, signed.timestamp)
    .set(WEBHOOK_SIGNATURE_HEADER, signed.signature)
    .send(signed.rawBody);
}

function successPayload(ctx: PendingOrder, eventId = `evt_${randomUUID()}`) {
  return {
    providerEventId: eventId,
    type: 'payment.succeeded',
    providerPaymentId: ctx.providerPaymentId,
    orderId: ctx.orderId,
    amountMinor: ctx.totalMinor,
    currency: 'PKR',
  };
}

function failurePayload(
  ctx: PendingOrder,
  overrides: Record<string, unknown> = {},
) {
  return {
    providerEventId: `evt_${randomUUID()}`,
    type: 'payment.failed',
    providerPaymentId: ctx.providerPaymentId,
    orderId: ctx.orderId,
    amountMinor: ctx.totalMinor,
    currency: 'PKR',
    failureCode: 'card_declined',
    ...overrides,
  };
}

/** Simulates the M9 expiry worker: holds released, order expired. */
async function simulateExpiry(orderId: string, variantId: string, qty: number) {
  await prisma.inventoryReservation.updateMany({
    where: { orderId },
    data: { status: 'EXPIRED' },
  });
  await prisma.inventoryItem.update({
    where: { variantId },
    data: { reserved: { decrement: qty } },
  });
  await prisma.order.update({
    where: { id: orderId },
    data: { status: 'EXPIRED' },
  });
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
      PaymentsModule,
    ],
    providers: [{ provide: APP_FILTER, useClass: ProblemDetailsFilter }],
  }).compile();

  app = moduleRef.createNestApplication({ rawBody: true });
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

describe('M8 Payments and webhooks', () => {
  it('initiates the fake payment after checkout commit; browser success alone changes nothing', async () => {
    const ctx = await setupPendingOrder({ stock: 5, quantity: 2 });
    expect(ctx.providerPaymentId).toMatch(/^fake_[0-9a-f]{32}$/);

    const payment = await prisma.payment.findFirst({
      where: { orderId: ctx.orderId },
    });
    expect(payment?.providerPaymentId).toBe(ctx.providerPaymentId);
    expect(payment?.status).toBe('PENDING');

    const order = await prisma.order.findUnique({
      where: { id: ctx.orderId },
    });
    expect(order?.status).toBe('PENDING_PAYMENT');
  });

  it('verified success: PAID, reservations committed, SALE movements, history, outbox', async () => {
    const ctx = await setupPendingOrder({ stock: 5, quantity: 2 });
    const payload = successPayload(ctx);
    const signed = signWebhook(payload);

    const res = await postSignedWebhook(signed);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ received: true, duplicate: false });

    const payment = await prisma.payment.findFirst({
      where: { orderId: ctx.orderId },
    });
    expect(payment?.status).toBe('SUCCEEDED');

    const order = await prisma.order.findUnique({
      where: { id: ctx.orderId },
    });
    expect(order?.status).toBe('PAID');

    const reservations = await prisma.inventoryReservation.findMany({
      where: { orderId: ctx.orderId },
    });
    expect(reservations).toHaveLength(1);
    expect(reservations[0]?.status).toBe('COMMITTED');

    const inv = await prisma.inventoryItem.findUnique({
      where: { variantId: ctx.shop.variantId },
    });
    expect(inv?.onHand).toBe(3);
    expect(inv?.reserved).toBe(0);

    const movements = await prisma.stockMovement.findMany({
      where: { variantId: ctx.shop.variantId, reason: 'SALE' },
    });
    expect(movements).toHaveLength(1);
    expect(movements[0]?.delta).toBe(-2);
    expect(movements[0]?.refId).toBe(ctx.orderId);

    const history = await prisma.orderStatusHistory.findMany({
      where: { entityId: ctx.orderId, entityType: 'Order' },
    });
    const paidRow = history.find((h) => h.toStatus === 'PAID');
    expect(paidRow?.fromStatus).toBe('PENDING_PAYMENT');
    expect(paidRow?.actorId).toBeNull();

    const outbox = await prisma.outboxEvent.findMany({
      where: { aggregateId: ctx.orderId, type: 'ORDER_PAID' },
    });
    expect(outbox).toHaveLength(1);

    const event = await prisma.paymentEvent.findFirst({
      where: { providerEventId: payload.providerEventId },
    });
    expect(event?.processedAt).not.toBeNull();
    expect(event?.type).toBe('payment.succeeded');
  });

  it('replayed webhook is a duplicate 200 with no second effect', async () => {
    const ctx = await setupPendingOrder({ stock: 5, quantity: 1 });
    const signed = signWebhook(successPayload(ctx));

    const first = await postSignedWebhook(signed);
    expect(first.status).toBe(200);
    expect(first.body.duplicate).toBe(false);

    const second = await postSignedWebhook(signed);
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ received: true, duplicate: true });

    const inv = await prisma.inventoryItem.findUnique({
      where: { variantId: ctx.shop.variantId },
    });
    expect(inv?.onHand).toBe(4);
    expect(inv?.reserved).toBe(0);

    const movements = await prisma.stockMovement.count({
      where: { variantId: ctx.shop.variantId, reason: 'SALE' },
    });
    expect(movements).toBe(1);

    const outbox = await prisma.outboxEvent.count({
      where: { aggregateId: ctx.orderId, type: 'ORDER_PAID' },
    });
    expect(outbox).toBe(1);

    const history = await prisma.orderStatusHistory.count({
      where: { entityId: ctx.orderId, toStatus: 'PAID' },
    });
    expect(history).toBe(1);
  });

  it('rejects invalid signatures and stale timestamps before any change', async () => {
    const ctx = await setupPendingOrder({ stock: 5, quantity: 1 });
    const payload = successPayload(ctx);

    const badSecret = await postSignedWebhook(
      signWebhook(payload, { secret: 'wrong-secret-wrong-secret-wrong1' }),
    );
    expect(badSecret.status).toBe(401);

    const staleTs = Math.floor(Date.now() / 1000) - 3600;
    const stale = await postSignedWebhook(
      signWebhook(payload, { timestamp: staleTs }),
    );
    expect(stale.status).toBe(401);

    const noHeaders = await api
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify(payload));
    expect(noHeaders.status).toBe(401);

    const payment = await prisma.payment.findFirst({
      where: { orderId: ctx.orderId },
    });
    expect(payment?.status).toBe('PENDING');
    const order = await prisma.order.findUnique({
      where: { id: ctx.orderId },
    });
    expect(order?.status).toBe('PENDING_PAYMENT');
  });

  it('verified failure: FAILED payment, PAYMENT_FAILED order, holds released', async () => {
    const ctx = await setupPendingOrder({ stock: 5, quantity: 2 });

    const res = await postSignedWebhook(signWebhook(failurePayload(ctx)));
    expect(res.status).toBe(200);

    const payment = await prisma.payment.findFirst({
      where: { orderId: ctx.orderId },
    });
    expect(payment?.status).toBe('FAILED');
    expect(payment?.failureCode).toBe('card_declined');

    const order = await prisma.order.findUnique({
      where: { id: ctx.orderId },
    });
    expect(order?.status).toBe('PAYMENT_FAILED');

    const reservations = await prisma.inventoryReservation.findMany({
      where: { orderId: ctx.orderId },
    });
    expect(reservations[0]?.status).toBe('RELEASED');

    const inv = await prisma.inventoryItem.findUnique({
      where: { variantId: ctx.shop.variantId },
    });
    expect(inv?.onHand).toBe(5);
    expect(inv?.reserved).toBe(0);

    const movements = await prisma.stockMovement.count({
      where: { variantId: ctx.shop.variantId, reason: 'SALE' },
    });
    expect(movements).toBe(0);

    const history = await prisma.orderStatusHistory.findMany({
      where: { entityId: ctx.orderId, toStatus: 'PAYMENT_FAILED' },
    });
    expect(history).toHaveLength(1);
    expect(history[0]?.fromStatus).toBe('PENDING_PAYMENT');
  });

  it('final payment states never change on later events', async () => {
    const ctx = await setupPendingOrder({ stock: 5, quantity: 1 });
    const ok = await postSignedWebhook(signWebhook(successPayload(ctx)));
    expect(ok.status).toBe(200);

    const later = await postSignedWebhook(signWebhook(failurePayload(ctx)));
    expect(later.status).toBe(200);
    expect(later.body.duplicate).toBe(false);

    const payment = await prisma.payment.findFirst({
      where: { orderId: ctx.orderId },
    });
    expect(payment?.status).toBe('SUCCEEDED');
    const order = await prisma.order.findUnique({
      where: { id: ctx.orderId },
    });
    expect(order?.status).toBe('PAID');
  });

  it('amount mismatch is rejected with no state change and no event recorded', async () => {
    const ctx = await setupPendingOrder({ stock: 5, quantity: 1 });
    const payload = successPayload(ctx);
    payload.amountMinor = ctx.totalMinor + 1;

    const res = await postSignedWebhook(signWebhook(payload));
    expect(res.status).toBe(400);

    const payment = await prisma.payment.findFirst({
      where: { orderId: ctx.orderId },
    });
    expect(payment?.status).toBe('PENDING');
    const events = await prisma.paymentEvent.count({
      where: { providerEventId: payload.providerEventId },
    });
    expect(events).toBe(0);
  });

  it('unknown provider payment is 404 and records nothing', async () => {
    const ctx = await setupPendingOrder({ stock: 5, quantity: 1 });
    const payload = {
      providerEventId: `evt_${randomUUID()}`,
      type: 'payment.succeeded',
      providerPaymentId: 'fake_doesnotexist0000000000000',
      orderId: ctx.orderId,
      amountMinor: ctx.totalMinor,
      currency: 'PKR',
    };
    const res = await postSignedWebhook(signWebhook(payload));
    expect(res.status).toBe(404);

    const events = await prisma.paymentEvent.count({
      where: { providerEventId: payload.providerEventId },
    });
    expect(events).toBe(0);
  });

  it('late success with no stock left becomes REFUND_REQUIRED', async () => {
    const ctx = await setupPendingOrder({ stock: 1, quantity: 1 });
    await simulateExpiry(ctx.orderId, ctx.shop.variantId, 1);

    // Another buyer takes the freed unit.
    const other = await registerAndLogin(api, uniqEmail('latebuyer'));
    const otherAddress = await createAddress(api, other.cookie);
    await addToCart(api, other.cookie, ctx.shop.variantId, 1);
    const otherRes = await api
      .post('/api/v1/checkout')
      .set('Origin', ORIGIN)
      .set('Cookie', other.cookie)
      .set('Idempotency-Key', randomUUID())
      .send({ addressId: otherAddress });
    expect(otherRes.status).toBe(201);

    const res = await postSignedWebhook(signWebhook(successPayload(ctx)));
    expect(res.status).toBe(200);

    const payment = await prisma.payment.findFirst({
      where: { orderId: ctx.orderId },
    });
    expect(payment?.status).toBe('REFUND_REQUIRED');

    const order = await prisma.order.findUnique({
      where: { id: ctx.orderId },
    });
    expect(order?.status).toBe('EXPIRED');

    const inv = await prisma.inventoryItem.findUnique({
      where: { variantId: ctx.shop.variantId },
    });
    expect(inv?.reserved).toBe(1);
    expect(inv?.onHand).toBe(1);
  });

  it('late success that could re-reserve is blocked by OPEN-SM-4 (409, nothing applied)', async () => {
    const ctx = await setupPendingOrder({ stock: 5, quantity: 1 });
    await simulateExpiry(ctx.orderId, ctx.shop.variantId, 1);

    const payload = successPayload(ctx);
    const res = await postSignedWebhook(signWebhook(payload));
    expect(res.status).toBe(409);

    const payment = await prisma.payment.findFirst({
      where: { orderId: ctx.orderId },
    });
    expect(payment?.status).toBe('PENDING');

    const order = await prisma.order.findUnique({
      where: { id: ctx.orderId },
    });
    expect(order?.status).toBe('EXPIRED');

    const inv = await prisma.inventoryItem.findUnique({
      where: { variantId: ctx.shop.variantId },
    });
    expect(inv?.reserved).toBe(0);
    expect(inv?.onHand).toBe(5);

    const events = await prisma.paymentEvent.count({
      where: { providerEventId: payload.providerEventId },
    });
    expect(events).toBe(0);

    const movements = await prisma.stockMovement.count({
      where: { variantId: ctx.shop.variantId, reason: 'SALE' },
    });
    expect(movements).toBe(0);
  });
});
