import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';

// Exercise the built files without a Vite server that could mask missing assets or API calls.
const site = process.env.PAGES_URL || 'https://example.test/Shared-Soundscape/';
test.use({ channel: process.env.CHROME_CHANNEL, reducedMotion: 'reduce' });
test.setTimeout(90000);

test('Pages renders the tower, plays a preset and reopens a shared arrangement', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400) errors.push(response.url());
  });
  await page.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET' || !url.href.startsWith(site) || url.pathname.includes('/api/')) {
      errors.push(request.url());
      return route.abort();
    }
    if (process.env.PAGES_URL) return route.continue();
    const relative = url.pathname.slice(new URL(site).pathname.length) || 'index.html';
    const path = resolve('dist', relative);
    return existsSync(path) ? route.fulfill({ path }) : route.fulfill({ status: 404 });
  });
  await page.goto(site);
  await expect(page.locator('#loader')).toBeHidden({ timeout: 30000 });
  await expect(page.locator('#sheet')).toBeHidden();
  await expect(page.locator('#stage')).toBeVisible();
  await expect(page.locator('#tiles button:enabled')).toHaveCount(6, { timeout: 20000 });
  await page.screenshot({ path: test.info().outputPath('tower.png') });
  await page.locator('#add').click();
  await page.locator('#catalog button').first().click();
  await expect(page.locator('#audition')).toHaveAttribute('aria-label', 'Stop preview', { timeout: 10000 });
  await page.locator('#submit-sound').click();
  await expect(page.locator('#count')).toHaveText('01 / 54');
  await page.locator('#save').click();
  await page.getByText('Save & assemble').click();
  await page.locator('#carrier-share').click();
  const url = await page.getByLabel('Saved carrier link').inputValue();
  expect(url.startsWith(site + '?share=v1-')).toBeTruthy();
  await page.goto(url);
  await expect(page.locator('#carrier-index')).toHaveText('01 contribution', { timeout: 20000 });
  await expect(page.locator('#carrier')).toBeVisible();
  expect(errors).toEqual([]);
});
