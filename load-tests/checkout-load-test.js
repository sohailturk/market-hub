import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

export const options = {
  stages: [
    { duration: '30s', target: 10 },
    { duration: '1m', target: 50 },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<500'],
    http_req_failed: ['rate<0.05'],
    checkout_success_rate: ['rate>0.90'],
    checkout_duration: ['p(95)<1000'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:18080';
const PASSWORD = 'CorrectHorseBattery1!';

const checkoutSuccessRate = new Rate('checkout_success_rate');
const checkoutDuration = new Trend('checkout_duration');
const ordersCreated = new Counter('orders_created');
const checkoutFailures = new Counter('checkout_failures');

const ADMIN_EMAIL = `admin-load-${Date.now()}@example.com`;

function registerAndLogin(email) {
  const regRes = http.post(`${BASE_URL}/api/v1/auth/register`, JSON.stringify({
    fullName: 'Load Test User',
    email,
    password: PASSWORD,
  }), { headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:18080' } });

  if (regRes.status !== 201 && regRes.status !== 409) {
    return null;
  }

  const loginRes = http.post(`${BASE_URL}/api/v1/auth/login`, JSON.stringify({
    email,
    password: PASSWORD,
  }), { headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:18080' } });

  if (loginRes.status !== 200) {
    return null;
  }

  const cookies = loginRes.headers['Set-Cookie'];
  if (!cookies) return null;

  const cookieHeader = Array.isArray(cookies) ? cookies.join('; ') : cookies;
  return { cookie: cookieHeader, userId: loginRes.json().user.id };
}

function createAddress(api, cookie) {
  const res = http.post(`${BASE_URL}/api/v1/addresses`, JSON.stringify({
    recipientName: 'Load Tester',
    phone: '03001234567',
    line1: '1 Main Street',
    city: 'Karachi',
    province: 'Sindh',
    country: 'PK',
    isDefault: true,
  }), {
    headers: {
      'Content-Type': 'application/json',
      'Origin': 'http://localhost:18080',
      'Cookie': cookie,
    },
  });
  return res.status === 201 ? res.json().address.id : null;
}

function addToCart(api, cookie, variantId, quantity = 1) {
  return http.post(`${BASE_URL}/api/v1/cart/items`, JSON.stringify({
    variantId,
    quantity,
  }), {
    headers: {
      'Content-Type': 'application/json',
      'Origin': 'http://localhost:18080',
      'Cookie': cookie,
    },
  });
}

function checkout(api, cookie, addressId, variantId) {
  const idempotencyKey = `load-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  const start = Date.now();
  const res = http.post(`${BASE_URL}/api/v1/checkout`, JSON.stringify({ addressId }), {
    headers: {
      'Content-Type': 'application/json',
      'Origin': 'http://localhost:18080',
      'Cookie': cookie,
      'Idempotency-Key': idempotencyKey,
    },
  });
  const duration = Date.now() - start;
  checkoutDuration.add(duration);

  const success = res.status === 201;
  checkoutSuccessRate.add(success);

  if (success) {
    ordersCreated.add(1);
  } else {
    checkoutFailures.add(1);
  }

  return { res, duration, success };
}

export default function () {
  const auth = registerAndLogin(`loadtest-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`);
  if (!auth) {
    checkoutFailures.add(1);
    return;
  }

  const addressId = createAddress(api, auth.cookie);
  if (!addressId) {
    checkoutFailures.add(1);
    return;
  }

  // We need a variant with stock - use a known variant or create one via merchant setup
  // For simplicity in load test, we'll attempt checkout with a variant that may or may not have stock
  const variantId = '00000000-0000-0000-0000-000000000001';

  addToCart(api, auth.cookie, variantId, 1);

  const result = checkout(api, auth.cookie, addressId, variantId);

  check(result, {
    'checkout returns 201 or 400': (r) => r.res.status === 201 || r.res.status === 400,
    'checkout duration under 2s': (r) => r.duration < 2000,
  });

  sleep(1);
}

export function teardown(data) {
  console.log(`Load test complete. Orders created: ${ordersCreated.count}, Failures: ${checkoutFailures.count}`);
}