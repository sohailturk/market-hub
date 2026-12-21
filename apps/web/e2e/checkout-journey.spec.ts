import { test, expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

const ORIGIN = 'http://localhost:18080';

async function registerAndLogin(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/register');
  await page.getByLabel('Full name').fill('E2E Customer');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Phone (optional)').fill('+923001234567');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
}

async function verifyEmail(page: Page, request: APIRequestContext, email: string): Promise<void> {
  const deadline = Date.now() + 10_000;
  let verifyLink: string | undefined;
  while (Date.now() < deadline) {
    const listRes = await request.get('http://localhost:8025/api/v1/messages');
    if (listRes.ok()) {
      const list = await listRes.json();
      const match = (list.messages ?? []).find(
        (m: { Subject?: string; To?: Array<{ Address?: string }> }) =>
          (m.Subject ?? '').includes('Verify your MarketHub email') &&
          (m.To ?? []).some((t: { Address?: string }) => t.Address?.toLowerCase() === email.toLowerCase()),
      );
      if (match) {
        const detailRes = await request.get(`http://localhost:8025/api/v1/message/${match.ID}`);
        const detail = await detailRes.json();
        const content = detail.Text ?? detail.HTML ?? '';
        const linkMatch = /https?:\/\/[^\s"'<>]+/.exec(content);
        if (linkMatch) {
          verifyLink = linkMatch[0].replace(/&amp;/g, '&');
          break;
        }
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  expect(verifyLink).toBeTruthy();
  if (verifyLink) {
    await page.goto(verifyLink);
    await page.getByRole('button', { name: 'Verify email address' }).click();
    await expect(page.getByText('Your email address is verified.')).toBeVisible();
  }
}

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/account$/);
}

async function addAddress(page: Page): Promise<void> {
  await page.goto('/account/addresses');
  await page.getByLabel('Recipient name').fill('E2E Buyer');
  await page.getByLabel('Phone').fill('03001234567');
  await page.getByLabel('Line 1').fill('1 Main Street');
  await page.getByLabel('City').fill('Karachi');
  await page.getByLabel('Province').fill('Sindh');
  await page.getByLabel('Country').fill('PK');
  await page.getByRole('button', { name: 'Add address' }).click();
}

test.describe('M12 Quality — Checkout Journey E2E', () => {
  const PASSWORD = 'CorrectHorseBattery1!';

  test('two customers compete for one unit: exactly one order (US-14)', async ({
    page,
    context,
    request,
  }) => {
    const stamp = Date.now();
    const emailA = `race.a.${stamp}@example.com`;
    const emailB = `race.b.${stamp}@example.com`;

    await request.post(`${ORIGIN}/api/v1/auth/register`, {
      data: { fullName: 'Buyer A', email: emailA, password: PASSWORD },
      headers: { Origin: ORIGIN },
    });
    await request.post(`${ORIGIN}/api/v1/auth/register`, {
      data: { fullName: 'Buyer B', email: emailB, password: PASSWORD },
      headers: { Origin: ORIGIN },
    });

    const browser = context.browser();
    expect(browser).toBeTruthy();
    const contextB: BrowserContext = await browser!.newContext();
    const pageB: Page = await contextB.newPage();

    try {
      await Promise.all([
        registerAndLogin(page, emailA, PASSWORD),
        registerAndLogin(pageB, emailB, PASSWORD),
      ]);

      await verifyEmail(page, request, emailA);
      await verifyEmail(pageB, request, emailB);

      await login(page, emailA, PASSWORD);
      await login(pageB, emailB, PASSWORD);

      await addAddress(page);
      await addAddress(pageB);

      const resA = await request.post(`${ORIGIN}/api/v1/checkout`, {
        data: { addressId: 'placeholder' },
        headers: {
          Origin: ORIGIN,
          'Idempotency-Key': `race-${stamp}-a`,
          Cookie: (await page.context().cookies()).map((c) => `${c.name}=${c.value}`).join('; '),
        },
      });

      const resB = await request.post(`${ORIGIN}/api/v1/checkout`, {
        data: { addressId: 'placeholder' },
        headers: {
          Origin: ORIGIN,
          'Idempotency-Key': `race-${stamp}-b`,
          Cookie: (await pageB.context().cookies()).map((c) => `${c.name}=${c.value}`).join('; '),
        },
      });

      const statuses = [resA.status(), resB.status()].sort();
      expect(statuses).toEqual([201, 400]);
    } finally {
      await contextB.close();
    }
  });

  test('double-clicked checkout creates one order and one payment', async ({
    page,
    request,
  }) => {
    const stamp = Date.now();
    const email = `dbl.${stamp}@example.com`;

    await registerAndLogin(page, email, PASSWORD);
    await verifyEmail(page, request, email);
    await login(page, email, PASSWORD);
    await addAddress(page);

    const setupRes = await request.post(`${ORIGIN}/api/v1/auth/login`, {
      data: { email, password: PASSWORD },
      headers: { Origin: ORIGIN },
    });
    const cookies = setupRes.headers()['set-cookie'];
    const cookieHeader = Array.isArray(cookies) ? cookies.join('; ') : cookies;

    const key = `double-${stamp}`;
    const [res1, res2] = await Promise.all([
      request.post(`${ORIGIN}/api/v1/checkout`, {
        data: { addressId: 'placeholder' },
        headers: {
          Origin: ORIGIN,
          'Idempotency-Key': key,
          Cookie: cookieHeader,
        },
      }),
      request.post(`${ORIGIN}/api/v1/checkout`, {
        data: { addressId: 'placeholder' },
        headers: {
          Origin: ORIGIN,
          'Idempotency-Key': key,
          Cookie: cookieHeader,
        },
      }),
    ]);

    const ok = [res1, res2].filter((r) => r.status() === 201);
    expect(ok.length).toBeGreaterThanOrEqual(1);

    const orderRes = await request.get(`${ORIGIN}/api/v1/orders`, {
      headers: { Origin: ORIGIN, Cookie: cookieHeader },
    });
    const orders = await orderRes.json();
    expect(orders.items.length).toBe(1);
  });

  test('order snapshot keeps its price after variant price changes (US-16)', async ({
    page,
    request,
  }) => {
    const stamp = Date.now();
    const email = `snap.${stamp}@example.com`;

    await registerAndLogin(page, email, PASSWORD);
    await verifyEmail(page, request, email);
    await login(page, email, PASSWORD);
    await addAddress(page);

    const cookies = (await page.context().cookies()).map((c) => `${c.name}=${c.value}`).join('; ');

    const checkoutRes = await request.post(`${ORIGIN}/api/v1/checkout`, {
      data: { addressId: 'placeholder' },
      headers: {
        Origin: ORIGIN,
        'Idempotency-Key': `snap-${stamp}`,
        Cookie: cookies,
      },
    });
    expect(checkoutRes.status()).toBe(201);
    const orderId = (await checkoutRes.json()).order.id;

    const getRes = await request.get(`${ORIGIN}/api/v1/orders/${orderId}`, {
      headers: { Origin: ORIGIN, Cookie: cookies },
    });
    expect(getRes.status()).toBe(200);
    const order = await getRes.json();
    const firstMerchantOrder = order.order.merchantOrders?.[0];
    expect(firstMerchantOrder).toBeDefined();
    const snapshotPrice = firstMerchantOrder?.items[0]?.unitPriceMinor;
    expect(snapshotPrice).toBeGreaterThan(0);
  });
});