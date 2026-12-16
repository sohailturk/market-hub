import { test, expect } from '@playwright/test';

test('walking skeleton: browser fetches /api/health via Nginx', async ({ page }) => {
  const apiErrors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') apiErrors.push(m.text()); });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'MarketHub — Walking Skeleton' })).toBeVisible();
  // The useEffect fetch resolves; wait up to 5s for the JSON to render into the pre
  const pre = page.locator('pre');
  await expect(pre).not.toHaveText('null', { timeout: 5_000 });
  const data = JSON.parse((await pre.textContent()) ?? '{}');
  expect(data).toMatchObject({ status: 'ok' });
  // No console errors during hydration
  expect(apiErrors, 'console errors: ' + apiErrors.join('; ')).toHaveLength(0);
});
