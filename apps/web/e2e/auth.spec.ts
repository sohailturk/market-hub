import { test, expect, type APIRequestContext, type BrowserContext } from '@playwright/test';

const MAILPIT = 'http://localhost:8025';
const PASSWORD = 'CorrectHorseBattery1!';
const NEW_PASSWORD = 'AnotherStrongPass2!';

interface MailpitMessage {
  ID: string;
  To?: Array<{ Address?: string }>;
  Subject?: string;
}

interface MailpitList {
  messages?: MailpitMessage[];
}

interface MailpitDetail {
  Text?: string;
  HTML?: string;
}

async function waitForMail(
  request: APIRequestContext,
  recipient: string,
  subjectContains: string,
): Promise<string> {
  const deadline = Date.now() + 10_000;
  let messageId: string | undefined;
  while (Date.now() < deadline) {
    const listResponse = await request.get(`${MAILPIT}/api/v1/messages`);
    if (listResponse.ok()) {
      const list = (await listResponse.json()) as MailpitList;
      const match = (list.messages ?? []).find(
        (message) =>
          (message.Subject ?? '').includes(subjectContains) &&
          (message.To ?? []).some(
            (to) => (to.Address ?? '').toLowerCase() === recipient.toLowerCase(),
          ),
      );
      if (match) {
        messageId = match.ID;
        break;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  expect(messageId, `no Mailpit message for ${recipient}`).toBeTruthy();

  const detailResponse = await request.get(
    `${MAILPIT}/api/v1/message/${messageId}`,
  );
  expect(detailResponse.ok()).toBeTruthy();
  const detail = (await detailResponse.json()) as MailpitDetail;
  const content = detail.Text ?? detail.HTML ?? '';
  const linkMatch = /https?:\/\/[^\s"'<>]+/.exec(content);
  expect(linkMatch, `no link found in mail: ${content}`).toBeTruthy();
  return linkMatch![0].replace(/&amp;/g, '&');
}

async function removeAccessCookie(context: BrowserContext): Promise<void> {
  const cookies = await context.cookies();
  const kept = cookies.filter((cookie) => cookie.name !== 'mh_access');
  await context.clearCookies();
  await context.addCookies(kept);
}

test('identity: register, verify email, login, refresh, logout, reset password', async ({
  page,
  context,
  request,
}) => {
  const stamp = Date.now();
  const email = `e2e.${stamp}@example.com`;

  // US-01 registration
  await page.goto('/register');
  await page.getByLabel('Full name').fill('E2E Customer');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Phone (optional)').fill('+923001234567');
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  // Email verification through Mailpit
  const verifyLink = await waitForMail(request, email, 'Verify your MarketHub email');
  expect(verifyLink).toContain('/verify-email?token=');
  await page.goto(verifyLink);
  await page.getByRole('button', { name: 'Verify email address' }).click();
  await expect(page.getByText('Your email address is verified.')).toBeVisible();

  // US-02 login sets httpOnly cookies and lands on account
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByText('Verified', { exact: true })).toBeVisible();

  const cookies = await context.cookies();
  const access = cookies.find((cookie) => cookie.name === 'mh_access');
  const refresh = cookies.find((cookie) => cookie.name === 'mh_refresh');
  expect(access?.httpOnly).toBe(true);
  expect(refresh?.httpOnly).toBe(true);
  expect(access?.sameSite).toBe('Lax');
  expect(refresh?.sameSite).toBe('Lax');
  // Browser JavaScript must not be able to read either token cookie.
  const visibleDocumentCookie = await page.evaluate(() => document.cookie);
  expect(visibleDocumentCookie).not.toContain('mh_access');
  expect(visibleDocumentCookie).not.toContain('mh_refresh');
  const refreshBefore = refresh?.value;

  // US-03: a request with a missing access cookie transparently refreshes.
  await removeAccessCookie(context);
  await page.reload();
  await expect(page.getByText(email)).toBeVisible();
  await expect
    .poll(async () => {
      const current = await context.cookies();
      return current.find((cookie) => cookie.name === 'mh_refresh')?.value;
    })
    .not.toBe(refreshBefore);

  // Logout returns to login
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);

  // US-04 forgot + reset password
  await page.goto('/forgot-password');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('status')).toContainText('If an account exists');

  const resetLink = await waitForMail(request, email, 'Reset your MarketHub password');
  expect(resetLink).toContain('/reset-password?token=');
  await page.goto(resetLink);
  await page.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel('Confirm new password', { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Reset password' }).click();
  await expect(page.getByRole('status')).toContainText('Your password has been reset');

  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('main [role="alert"]')).toContainText(
    'Invalid email or password',
  );

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText(email)).toBeVisible();
});
