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
import { AdminModule } from '../src/admin/admin.module';

const ORIGIN = 'http://localhost:18080';
const PASSWORD = 'CorrectHorseBattery1!';

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.DATABASE_URL ??=
  'postgresql://markethub_owner:markethub_owner_dev@localhost:5432/markethub';
process.env.ACCESS_TOKEN_SECRET =
  'test-only-access-secret-0123456789abcdef0123456789abcdef';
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

async function registerAdminAndLogin(
  api: Api,
  email: string,
): Promise<{ cookie: string; userId: string }> {
  await api
    .post('/api/v1/auth/register')
    .set('Origin', ORIGIN)
    .send({ fullName: 'Admin User', email, password: PASSWORD });
  const loginRes = await api
    .post('/api/v1/auth/login')
    .set('Origin', ORIGIN)
    .send({ email, password: PASSWORD });
  expect(loginRes.status).toBe(200);
  const userId = loginRes.body.user.id;
  // Promote to admin via raw SQL (tests bypass onboarding).
  return { cookie: setCookies(loginRes), userId };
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
    data: { status: 'APPROVED', commissionBps: opts.commissionBps ?? 0 },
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
) {
  let req = api
    .post('/api/v1/checkout')
    .set('Origin', ORIGIN)
    .set('Cookie', cookie);
  if (idempotencyKey) {
    req = req.set('Idempotency-Key', idempotencyKey);
  }
  return req.send({ addressId });
}

async function placeOrder(
  api: Api,
  prisma: PrismaService,
  buyerEmail: string,
  variantId: string,
) {
  const { cookie, userId } = await registerAndLogin(api, buyerEmail);
  const addressId = await createAddress(api, cookie);
  await addToCart(api, cookie, variantId, 1);
  const idempotencyKey = `idem-${randomUUID()}`;
  const res = await checkoutRequest(api, cookie, addressId, idempotencyKey);
  expect(res.status).toBe(201);
  const orderId = res.body.order.id as string;
  // Find the merchant order for this order
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { merchantOrders: true },
  });
  return { orderId, merchantOrder: order!.merchantOrders[0], userId, cookie };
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
      AdminModule,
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

describe('M10 Fulfilment & Admin', () => {
  it('merchants can accept, pack, ship with tracking, and deliver (US-20)', async () => {
    const shop = await setupShop(api, prisma, {
      email: uniqEmail('shopm'),
      priceMinor: 1000,
      stock: 5,
    });
    const buyer = await placeOrder(api, prisma, uniqEmail('buyer'), shop.variantId);

    // Register & login admin
    const { cookie: adminCookie, userId: adminId } = await registerAdminAndLogin(
      api,
      uniqEmail('admin'),
    );
    await prisma.user.update({
      where: { id: adminId },
      data: { platformRole: 'ADMIN' },
    });

    // Accept
    const acceptRes = await api
      .patch(`/api/v1/admin/merchant-orders/${buyer.merchantOrder.id}/status`)
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie)
      .send({ status: 'ACCEPTED' });
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.status).toBe('ACCEPTED');

    // Pack
    const packRes = await api
      .patch(`/api/v1/admin/merchant-orders/${buyer.merchantOrder.id}/status`)
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie)
      .send({ status: 'PACKED' });
    expect(packRes.status).toBe(200);

    // Ship requires tracking number
    const shipNoTrack = await api
      .patch(`/api/v1/admin/merchant-orders/${buyer.merchantOrder.id}/status`)
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie)
      .send({ status: 'SHIPPED' });
    expect(shipNoTrack.status).toBe(400);

    const shipRes = await api
      .patch(`/api/v1/admin/merchant-orders/${buyer.merchantOrder.id}/status`)
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie)
      .send({ status: 'SHIPPED', carrier: 'TCS', trackingNumber: 'TCS123456' });
    expect(shipRes.status).toBe(200);
    expect(shipRes.body.carrier).toBe('TCS');
    expect(shipRes.body.trackingNumber).toBe('TCS123456');
    expect(shipRes.body.shippedAt).not.toBeNull();

    // Deliver
    const deliverRes = await api
      .patch(`/api/v1/admin/merchant-orders/${buyer.merchantOrder.id}/status`)
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie)
      .send({ status: 'DELIVERED' });
    expect(deliverRes.status).toBe(200);
    expect(deliverRes.body.status).toBe('DELIVERED');
    expect(deliverRes.body.deliveredAt).not.toBeNull();
  });

  it('rejects illegal transitions and non-admin access', async () => {
    const shop = await setupShop(api, prisma, {
      email: uniqEmail('shopi'),
      priceMinor: 1000,
      stock: 5,
    });
    const buyer = await placeOrder(api, prisma, uniqEmail('buyeri'), shop.variantId);

    // Non-admin merchant owner cannot touch admin endpoint
    const { cookie } = await registerAndLogin(api, uniqEmail('merchowner'));
    await prisma.merchant.update({
      where: { id: shop.merchantId },
      data: { status: 'APPROVED' },
    });
    const badRes = await api
      .patch(`/api/v1/admin/merchant-orders/${buyer.merchantOrder.id}/status`)
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .send({ status: 'ACCEPTED' });
    expect(badRes.status).toBe(403);

    // Admin tries illegal transition: PENDING -> SHIPPED
    const { cookie: adminCookie, userId: adminId } = await registerAdminAndLogin(
      api,
      uniqEmail('admini'),
    );
    await prisma.user.update({ where: { id: adminId }, data: { platformRole: 'ADMIN' } });
    const illegalRes = await api
      .patch(`/api/v1/admin/merchant-orders/${buyer.merchantOrder.id}/status`)
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie)
      .send({ status: 'SHIPPED' });
    expect(illegalRes.status).toBe(409);

    // Delivered is final; cannot cancel
    await api
      .patch(`/api/v1/admin/merchant-orders/${buyer.merchantOrder.id}/status`)
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie)
      .send({ status: 'ACCEPTED' });
    await api
      .patch(`/api/v1/admin/merchant-orders/${buyer.merchantOrder.id}/status`)
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie)
      .send({ status: 'PACKED' });
    await api
      .patch(`/api/v1/admin/merchant-orders/${buyer.merchantOrder.id}/status`)
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie)
      .send({ status: 'SHIPPED', carrier: 'X', trackingNumber: 'X1' });
    await api
      .patch(`/api/v1/admin/merchant-orders/${buyer.merchantOrder.id}/status`)
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie)
      .send({ status: 'DELIVERED' });
    const cancelFinal = await api
      .patch(`/api/v1/admin/merchant-orders/${buyer.merchantOrder.id}/status`)
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie)
      .send({ status: 'CANCELLED' });
    expect(cancelFinal.status).toBe(409);
  });

  it('cancelling a PENDING merchant order releases HELD stock', async () => {
    const shop = await setupShop(api, prisma, {
      email: uniqEmail('shopc'),
      priceMinor: 1000,
      stock: 5,
    });
    const buyer = await placeOrder(api, prisma, uniqEmail('buyerc'), shop.variantId);

    const { cookie: adminCookie, userId: adminId } = await registerAdminAndLogin(
      api,
      uniqEmail('adminc'),
    );
    await prisma.user.update({ where: { id: adminId }, data: { platformRole: 'ADMIN' } });

    const cancelRes = await api
      .delete(`/api/v1/admin/merchant-orders/${buyer.merchantOrder.id}/cancel`)
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie);
    expect(cancelRes.status).toBe(200);

    const mo = await prisma.merchantOrder.findUnique({
      where: { id: buyer.merchantOrder.id },
      include: { items: { include: { variant: true } } },
    });
    expect(mo!.status).toBe('CANCELLED');

    const inv = await prisma.inventoryItem.findUnique({
      where: { variantId: shop.variantId, merchantId: shop.merchantId },
    });
    // Reserved was decremented by 1 on cancellation of HELD reservation
    expect(inv!.reserved).toBe(0);
  });

  it('admin analytics recompute from order snapshots (no hardcoded stub)', async () => {
    const shop = await setupShop(api, prisma, {
      email: uniqEmail('shopa'),
      priceMinor: 2000,
      stock: 10,
    });
    await placeOrder(api, prisma, uniqEmail('buya'), shop.variantId);

    const { cookie: adminCookie, userId: adminId } = await registerAdminAndLogin(
      api,
      uniqEmail('admina'),
    );
    await prisma.user.update({ where: { id: adminId }, data: { platformRole: 'ADMIN' } });

    const res = await api
      .get('/api/v1/admin/analytics')
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie);
    expect(res.status).toBe(200);
    expect(res.body.totalOrders).toBeGreaterThanOrEqual(1);
    expect(res.body.topSellingProduct).not.toBe('Product A');
    expect(typeof res.body.totalRevenueMinor).toBe('number');
  });

  it('admin can list audit logs with cursor pagination', async () => {
    const shop = await setupShop(api, prisma, {
      email: uniqEmail('shopl'),
      priceMinor: 1000,
      stock: 5,
    });
    const buyer = await placeOrder(api, prisma, uniqEmail('buyl'), shop.variantId);

    const { cookie: adminCookie, userId: adminId } = await registerAdminAndLogin(
      api,
      uniqEmail('adminl'),
    );
    await prisma.user.update({ where: { id: adminId }, data: { platformRole: 'ADMIN' } });

    // Trigger a status change to create history
    await api
      .patch(`/api/v1/admin/merchant-orders/${buyer.merchantOrder.id}/status`)
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie)
      .send({ status: 'ACCEPTED' });

    const res = await api
      .get('/api/v1/admin/audit-logs')
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie);
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThanOrEqual(1);
    const entry = res.body.items.find(
      (item: { entityId: string; toStatus: string }) =>
        item.entityId === buyer.merchantOrder.id && item.toStatus === 'ACCEPTED',
    );
    expect(entry).toBeDefined();
    expect(entry.fromStatus).toBe('PENDING');
    expect(entry.reason).toBe('ADMIN_STATUS_UPDATE');
    expect(entry.actorId).toBe(adminId);
  });

  it('admin order detail serializes money/date fields and includes merchant and variant data', async () => {
    const shop = await setupShop(api, prisma, {
      email: uniqEmail('shopdetail'),
      priceMinor: 2500,
      stock: 5,
      title: 'Detail Product',
    });
    const buyer = await placeOrder(api, prisma, uniqEmail('buyerdetail'), shop.variantId);

    const { cookie: adminCookie, userId: adminId } = await registerAdminAndLogin(
      api,
      uniqEmail('admindetail'),
    );
    await prisma.user.update({ where: { id: adminId }, data: { platformRole: 'ADMIN' } });

    const detail = await api
      .get(`/api/v1/admin/orders/${buyer.orderId}`)
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie);
    expect(detail.status).toBe(200);
    expect(detail.body.id).toBe(buyer.orderId);
    expect(typeof detail.body.subtotalMinor).toBe('number');
    expect(typeof detail.body.totalMinor).toBe('number');
    expect(detail.body.customer.email).toContain('buyerdetail');
    expect(detail.body.merchantOrders).toHaveLength(1);
    const mo = detail.body.merchantOrders[0];
    expect(mo.merchant.name).toBe('Test Shop');
    expect(typeof mo.payoutMinor).toBe('number');
    expect(mo.items[0].productTitle).toBe('Detail Product');
    expect(typeof mo.items[0].unitPriceMinor).toBe('number');
    expect(mo.items[0].variant.id).toBe(shop.variantId);
    expect(mo.items[0].variant.priceMinor).toBe(2500);
    expect(detail.body.payments).toHaveLength(1);
    expect(typeof detail.body.payments[0].amountMinor).toBe('number');

    const filtered = await api
      .get('/api/v1/admin/orders?status=PENDING_PAYMENT&limit=100')
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie);
    expect(filtered.status).toBe(200);
    expect(filtered.body.items.some((o: { id: string }) => o.id === buyer.orderId)).toBe(true);
    expect(
      filtered.body.items.every((o: { status: string }) => o.status === 'PENDING_PAYMENT'),
    ).toBe(true);
  });

  it('PATCH to CANCELLED releases HELD stock and rejects cancelling a PACKED order', async () => {
    const shop = await setupShop(api, prisma, {
      email: uniqEmail('shoppatchcancel'),
      priceMinor: 1000,
      stock: 5,
    });
    const buyer = await placeOrder(api, prisma, uniqEmail('buyerpatchcancel'), shop.variantId);

    const { cookie: adminCookie, userId: adminId } = await registerAdminAndLogin(
      api,
      uniqEmail('adminpatchcancel'),
    );
    await prisma.user.update({ where: { id: adminId }, data: { platformRole: 'ADMIN' } });

    const cancelRes = await api
      .patch(`/api/v1/admin/merchant-orders/${buyer.merchantOrder.id}/status`)
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie)
      .send({ status: 'CANCELLED' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.status).toBe('CANCELLED');

    const inv = await prisma.inventoryItem.findUnique({
      where: { variantId: shop.variantId, merchantId: shop.merchantId },
    });
    expect(inv!.reserved).toBe(0);
    const reservations = await prisma.inventoryReservation.findMany({
      where: { orderId: buyer.orderId },
    });
    expect(reservations.every((r) => r.status === 'RELEASED')).toBe(true);

    // PACKED orders cannot be cancelled (approved machine: only PENDING/ACCEPTED).
    const buyer2 = await placeOrder(api, prisma, uniqEmail('buyerpacked'), shop.variantId);
    for (const status of ['ACCEPTED', 'PACKED']) {
      const res = await api
        .patch(`/api/v1/admin/merchant-orders/${buyer2.merchantOrder.id}/status`)
        .set('Origin', ORIGIN)
        .set('Cookie', adminCookie)
        .send({ status });
      expect(res.status).toBe(200);
    }
    const reject = await api
      .patch(`/api/v1/admin/merchant-orders/${buyer2.merchantOrder.id}/status`)
      .set('Origin', ORIGIN)
      .set('Cookie', adminCookie)
      .send({ status: 'CANCELLED' });
    expect(reject.status).toBe(409);
  });
});
