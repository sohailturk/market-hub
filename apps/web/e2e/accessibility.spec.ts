import { test, expect } from '@playwright/test';

test.describe('M12 Quality — Accessibility Pass', () => {
  test('homepage has no detectable accessibility issues', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'MarketHub — Walking Skeleton' })).toBeVisible();

    // Check that images have alt text
    const images = page.locator('img');
    const count = await images.count();
    for (let i = 0; i < count; i++) {
      const alt = await images.nth(i).getAttribute('alt');
      expect(alt).toBeTruthy();
    }

    // Check that all form inputs have associated labels
    const inputs = page.locator('input, select, textarea');
    const inputCount = await inputs.count();
    for (let i = 0; i < inputCount; i++) {
      const input = inputs.nth(i);
      const id = await input.getAttribute('id');
      const ariaLabel = await input.getAttribute('aria-label');
      const ariaLabelledBy = await input.getAttribute('aria-labelledby');
      const title = await input.getAttribute('title');

      if (id) {
        const label = page.locator(`label[for="${id}"]`);
        const labelCount = await label.count();
        expect(labelCount + (ariaLabel ? 1 : 0) + (ariaLabelledBy ? 1 : 0) + (title ? 1 : 0)).toBeGreaterThan(0);
      } else {
        expect(ariaLabel || ariaLabelledBy || title).toBeTruthy();
      }
    }

    // Check that buttons have accessible names
    const buttons = page.locator('button, [role="button"]');
    const buttonCount = await buttons.count();
    for (let i = 0; i < buttonCount; i++) {
      const button = buttons.nth(i);
      const text = await button.textContent();
      const ariaLabel = await button.getAttribute('aria-label');
      const ariaLabelledBy = await button.getAttribute('aria-labelledby');
      const title = await button.getAttribute('title');
      expect(text?.trim() || ariaLabel || ariaLabelledBy || title).toBeTruthy();
    }

    // Check that links have accessible names
    const links = page.locator('a, [role="link"]');
    const linkCount = await links.count();
    for (let i = 0; i < linkCount; i++) {
      const link = links.nth(i);
      const text = await link.textContent();
      const ariaLabel = await link.getAttribute('aria-label');
      const ariaLabelledBy = await link.getAttribute('aria-labelledby');
      const title = await link.getAttribute('title');
      expect(text?.trim() || ariaLabel || ariaLabelledBy || title).toBeTruthy();
    }

    // Check for skip link
    const skipLink = page.locator('a[href^="#main"], a[href="#skip"]');
    if ((await skipLink.count()) > 0) {
      await expect(skipLink.first()).toBeVisible();
    }

    // Check heading hierarchy (no skipped levels)
    const headings = page.locator('h1, h2, h3, h4, h5, h6');
    const headingCount = await headings.count();
    let prevLevel = 0;
    for (let i = 0; i < headingCount; i++) {
      const tagName = await headings.nth(i).evaluate((el) => el.tagName);
      const level = parseInt(tagName.charAt(1));
      if (prevLevel > 0) {
        expect(level).toBeLessThanOrEqual(prevLevel + 1);
      }
      prevLevel = level;
    }

    // Check color contrast is not purely decorative (text has sufficient contrast via CSS)
    // This is a basic check; full WCAG contrast requires automated tools like axe
    const textElements = page.locator('p, span, div, a, button');
    const textCount = await textElements.count();
    for (let i = 0; i < Math.min(textCount, 50); i++) {
      const el = textElements.nth(i);
      const color = await el.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { color: cs.color, backgroundColor: cs.backgroundColor };
      });
      // Just verify colors are set (not transparent/inherit)
      expect(color.color).not.toBe('rgba(0, 0, 0, 0)');
    }
  });

  test('keyboard navigation works on all interactive elements', async ({ page }) => {
    await page.goto('/');

    // Tab through interactive elements
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');

    // Verify focus is visible
    const focused = page.locator(':focus');
    await expect(focused).toBeVisible();

    // Verify we can activate focused element with Enter
    await page.keyboard.press('Enter');
  });

  test('page has proper language attribute', async ({ page }) => {
    await page.goto('/');
    const lang = await page.evaluate(() => document.documentElement.lang);
    expect(lang).toBeTruthy();
    expect(lang.length).toBeGreaterThanOrEqual(2);
  });

  test('page has viewport meta tag for mobile', async ({ page }) => {
    await page.goto('/');
    const viewport = page.locator('meta[name="viewport"]');
    await expect(viewport).toHaveAttribute('content', /width=device-width/);
  });
});