import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'scratch', 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

// Full matrix of requested portrait & landscape sizes
const VIEWPORTS: Array<{ label: string; width: number; height: number }> = [
  { label: '320x568-portrait', width: 320, height: 568 },
  { label: '568x320-landscape', width: 568, height: 320 },
  { label: '360x640-portrait', width: 360, height: 640 },
  { label: '360x800-portrait', width: 360, height: 800 },
  { label: '375x667-portrait', width: 375, height: 667 },
  { label: '375x812-portrait', width: 375, height: 812 },
  { label: '390x844-portrait', width: 390, height: 844 },
  { label: '844x390-landscape', width: 844, height: 390 },
  { label: '393x852-portrait', width: 393, height: 852 },
  { label: '402x874-portrait', width: 402, height: 874 },
  { label: '414x896-portrait', width: 414, height: 896 },
  { label: '430x932-portrait', width: 430, height: 932 },
  { label: '768x1024-portrait', width: 768, height: 1024 },
  { label: '1024x768-landscape', width: 1024, height: 768 },
  { label: '820x1180-portrait', width: 820, height: 1180 },
  { label: '1024x1366-portrait', width: 1024, height: 1366 },
  { label: '1280x720-desktop', width: 1280, height: 720 },
  { label: '1366x768-desktop', width: 1366, height: 768 },
  { label: '1440x900-desktop', width: 1440, height: 900 },
  { label: '1920x1080-desktop', width: 1920, height: 1080 },
];

async function dismissMicPromptIfVisible(page: Page) {
  const notNow = page.getByRole('button', { name: /Not now/i });
  if (await notNow.isVisible().catch(() => false)) {
    await notNow.click();
  }
}

async function navTo(page: Page, tabLabel: 'Home' | 'Chat' | 'Tasks' | 'Plans' | 'Profile', desktopName?: RegExp) {
  const mobileNav = page.getByRole('navigation', { name: 'Mobile navigation' });
  if (await mobileNav.isVisible().catch(() => false)) {
    await mobileNav.getByRole('button', { name: new RegExp(`^${tabLabel}(?:,|$)`, 'i') }).click();
    return;
  }
  const sidebar = page.locator('aside');
  await sidebar.getByRole('button', { name: desktopName ?? new RegExp(`^${tabLabel}$`, 'i') }).first().click();
}

function attachErrorCollectors(page: Page) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      if (!/fonts\.googleapis|fonts\.gstatic|ERR_INTERNET_DISCONNECTED|Failed to load resource.*api/i.test(txt)) {
        consoleErrors.push(txt);
      }
    }
  });
  return { pageErrors, consoleErrors };
}

test.describe('SHIELD Cross-Platform QA', () => {
  test('zero horizontal overflow across all 20 portrait, landscape, tablet & desktop viewports', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const errors = attachErrorCollectors(page);
    await page.addInitScript(() => {
      window.localStorage.setItem('shield_mic_pref_v1', 'dismissed');
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('h1');
    await dismissMicPromptIfVisible(page);

    const overflowFailures: string[] = [];
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(40);
      for (const screen of ['dashboard', 'chat', 'tasks', 'plans', 'profile'] as const) {
        if (screen === 'dashboard') {
          const isMobile = vp.width < 1024;
          if (isMobile) {
            await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: /^Home(?:,|$)/i }).click();
          } else {
            await page.locator('aside').getByRole('button', { name: /Dashboard/i }).click();
          }
        } else if (screen === 'chat') {
          await navTo(page, 'Chat', /New conversation/i);
        } else if (screen === 'tasks') {
          await navTo(page, 'Tasks', /My Tasks/i);
        } else if (screen === 'plans') {
          await navTo(page, 'Plans', /My Plans/i);
        } else if (screen === 'profile') {
          const mobileNav = page.getByRole('navigation', { name: 'Mobile navigation' });
          if (await mobileNav.isVisible().catch(() => false)) {
            await mobileNav.getByRole('button', { name: /^Profile(?:,|$)/i }).click();
          } else {
            await page.locator('aside button').last().click();
          }
        }
        await page.waitForTimeout(40);
        const dims = await page.evaluate(() => ({
          scrollW: document.documentElement.scrollWidth,
          innerW: window.innerWidth,
        }));
        if (dims.scrollW > dims.innerW + 1) {
          overflowFailures.push(`${vp.label} [${screen}]: scrollWidth=${dims.scrollW} > innerWidth=${dims.innerW}`);
        }
      }
    }

    // Capture settled screenshots for Chrome, WebKit, and Firefox
    if (testInfo.project.name === 'chrome' || testInfo.project.name === 'chromium') {
      await page.setViewportSize({ width: 320, height: 568 });
      await navTo(page, 'Home');
      await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening)/i })).toBeVisible();
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'home-320x568-dark.png') });

      await page.setViewportSize({ width: 390, height: 844 });
      await navTo(page, 'Home');
      await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening)/i })).toBeVisible();
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'home-390x844-dark.png') });

      await navTo(page, 'Chat');
      await expect(page.getByLabel('Message SHIELD')).toBeVisible();
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'chat-390x844-dark.png') });

      await navTo(page, 'Tasks');
      await expect(page.getByRole('heading', { name: 'Tasks', exact: true })).toBeVisible();
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'tasks-390x844-dark.png') });

      await navTo(page, 'Plans');
      await expect(page.getByRole('heading', { name: 'Plans', exact: true })).toBeVisible();
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'plans-390x844-dark.png') });

      await navTo(page, 'Profile');
      await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible();
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'profile-390x844-dark.png') });

      await page.setViewportSize({ width: 844, height: 390 });
      await navTo(page, 'Home');
      await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening)/i })).toBeVisible();
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'home-844x390-landscape.png') });

      await page.setViewportSize({ width: 1440, height: 900 });
      await navTo(page, 'Home', /Dashboard/i);
      await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening)/i })).toBeVisible();
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'home-1440x900-dark.png') });
    } else if (testInfo.project.name === 'webkit' || testInfo.project.name === 'firefox') {
      await page.setViewportSize({ width: 390, height: 844 });
      await navTo(page, 'Home');
      await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening)/i })).toBeVisible();
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `home-${testInfo.project.name}-390x844.png`) });

      await navTo(page, 'Chat');
      await expect(page.getByLabel('Message SHIELD')).toBeVisible();
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `chat-${testInfo.project.name}-390x844.png`) });
    }

    expect(overflowFailures, `Horizontal overflow detected:\n${overflowFailures.join('\n')}`).toEqual([]);
    expect(errors.pageErrors, `Uncaught page errors: ${errors.pageErrors.join(' | ')}`).toEqual([]);
    expect(errors.consoleErrors, `Console errors: ${errors.consoleErrors.join(' | ')}`).toEqual([]);
  });

  test('navigation, Android back button, theme switch, task CRUD, detail sheet & duplicate submit guard', async ({ page }, testInfo) => {
    const errors = attachErrorCollectors(page);
    await page.addInitScript(() => {
      window.localStorage.setItem('shield_mic_pref_v1', 'dismissed');
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForSelector('h1');

    // Touch target sanity check on primary mobile navigation buttons (>= 44px)
    const navButtons = page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button');
    const navCount = await navButtons.count();
    expect(navCount).toBe(5);
    for (let i = 0; i < navCount; i += 1) {
      const box = await navButtons.nth(i).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    }

    // Navigate Home -> Tasks -> Back returns to Home
    await navTo(page, 'Tasks');
    await expect(page.getByRole('heading', { name: 'Tasks', exact: true })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening)/i })).toBeVisible();

    // Task creation + detail sheet + completion
    await navTo(page, 'Tasks');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByPlaceholder('What needs to get done?').fill('QA Playwright task check');
    await page.getByRole('button', { name: 'Save task' }).click();
    await expect(page.getByText('QA Playwright task check')).toBeVisible();

    // Open Task Detail bottom sheet
    await page.getByText('QA Playwright task check').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    if (testInfo.project.name === 'chrome' || testInfo.project.name === 'chromium') {
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'task-detail-sheet-390x844.png') });
    }
    await page.keyboard.press('Escape');

    // Theme switching (Dark -> Light) via Profile -> Settings
    await navTo(page, 'Profile');
    await page.getByRole('button', { name: /Settings & Privacy/i }).click();
    await expect(page.getByRole('button', { name: /^light$/i })).toBeVisible();
    await page.getByRole('button', { name: /^light$/i }).click();
    await expect(page.locator('html')).toHaveClass(/light/);
    if (testInfo.project.name === 'chrome' || testInfo.project.name === 'chromium') {
      await navTo(page, 'Home');
      await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening)/i })).toBeVisible();
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'home-390x844-light.png') });
    }

    // Chat message send (in fresh conversation) + composer clear + duplicate submit prevention + Light mode user bubble verification
    await navTo(page, 'Chat');
    await page.getByRole('button', { name: 'New', exact: true }).click();
    const composer = page.getByLabel('Message SHIELD');
    await expect(composer).toBeVisible();
    const fontSize = await composer.evaluate((el) => parseFloat(window.getComputedStyle(el).fontSize));
    expect(fontSize).toBeGreaterThanOrEqual(16);

    await page.getByRole('button', { name: 'Open attachment menu' }).click();
    await expect(page.getByRole('menu', { name: 'Attachment options' })).toBeVisible();
    await page.getByRole('button', { name: 'Open attachment menu' }).click();

    await composer.fill('I need to complete my maths assignment Monday 9:00 p.m.');
    const sendBtn = page.getByRole('button', { name: 'Send message' });
    await sendBtn.click();
    // Assert composer actually cleared after tapping Send (catches blur/layout-jump bugs!)
    await expect(composer).toHaveValue('');
    // Assert user bubble rendered exactly once (white text on dark bubble in Light Mode)
    const userBubble = page.getByText('I need to complete my maths assignment Monday 9:00 p.m.', { exact: true });
    await expect(userBubble).toHaveCount(1);
    const bubbleColors = await userBubble.evaluate((el) => {
      let cur: HTMLElement | null = el as HTMLElement;
      let bg = 'rgba(0, 0, 0, 0)';
      while (cur && bg === 'rgba(0, 0, 0, 0)') {
        bg = getComputedStyle(cur).backgroundColor;
        cur = cur.parentElement;
      }
      return { color: getComputedStyle(el).color, bg };
    });
    expect(bubbleColors.color).toBe('rgb(255, 255, 255)');
    expect(bubbleColors.bg).toBe('rgb(17, 17, 17)');
    await expect(page.getByRole('button', { name: /Confirm/i }).first()).toBeVisible({ timeout: 8_000 });
    if (testInfo.project.name === 'chrome' || testInfo.project.name === 'chromium') {
      await page.waitForTimeout(350);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'chat-light-bubble-390x844.png') });
    }

    // Voice task modal opens cleanly
    await page.getByRole('button', { name: 'Open attachment menu' }).click();
    await page.getByRole('menuitem', { name: /Voice task with alarm/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');

    // Offline banner indicator check
    await page.context().setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await expect(page.getByText(/Offline/i)).toBeVisible();
    await page.context().setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));

    expect(errors.pageErrors, `Uncaught page errors: ${errors.pageErrors.join(' | ')}`).toEqual([]);
    expect(errors.consoleErrors, `Console errors: ${errors.consoleErrors.join(' | ')}`).toEqual([]);
  });

  test('secondary agent screens render cleanly without overflow or runtime errors', async ({ page }) => {
    const errors = attachErrorCollectors(page);
    await page.addInitScript(() => {
      window.localStorage.setItem('shield_mic_pref_v1', 'dismissed');
    });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('h1');

    const sidebar = page.locator('aside');
    const secondary = ['Reminders', 'Dependencies', 'Documents', 'Drafts', 'Calendar', 'Activity', 'Settings'];
    for (const label of secondary) {
      await sidebar.getByRole('button', { name: new RegExp(`^${label}`, 'i') }).first().click();
      await page.waitForTimeout(160);
      const dims = await page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
      }));
      expect(dims.scrollW, `${label} desktop overflow`).toBeLessThanOrEqual(dims.innerW + 1);
    }

    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(120);
    await navTo(page, 'Plans');
    for (const pill of ['Reminders', 'Calendar', 'Graph']) {
      await page.getByRole('button', { name: pill, exact: true }).click();
      await page.waitForTimeout(150);
      const dims = await page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
      }));
      expect(dims.scrollW, `${pill} 320px overflow`).toBeLessThanOrEqual(dims.innerW + 1);
      await navTo(page, 'Plans');
    }

    expect(errors.pageErrors, `Uncaught page errors: ${errors.pageErrors.join(' | ')}`).toEqual([]);
    expect(errors.consoleErrors, `Console errors: ${errors.consoleErrors.join(' | ')}`).toEqual([]);
  });

  test('PWA manifest, icons, service worker & WCAG AA dark/light contrast check', async ({ page, request }) => {
    const manifestRes = await request.get('/manifest.webmanifest');
    expect(manifestRes.ok()).toBeTruthy();
    const manifest = await manifestRes.json();
    expect(manifest.short_name).toBe('SHIELD');
    expect(manifest.display).toBe('standalone');

    expect((await request.get('/icon-192.png')).ok()).toBeTruthy();
    expect((await request.get('/icon-512.png')).ok()).toBeTruthy();
    expect((await request.get('/icon.svg')).ok()).toBeTruthy();
    expect((await request.get('/sw.js')).ok()).toBeTruthy();

    await page.addInitScript(() => {
      window.localStorage.setItem('shield_mic_pref_v1', 'dismissed');
    });
    await page.goto('/', { waitUntil: 'load' });
    const hasManifestLink = await page.locator('link[rel="manifest"]').count();
    expect(hasManifestLink).toBeGreaterThanOrEqual(1);
    const hasViewportFit = await page.locator('meta[name="viewport"]').getAttribute('content');
    expect(hasViewportFit).toContain('viewport-fit=cover');

    const measure = () =>
      page.evaluate(() => {
        const parse = (hex: string) => {
          let h = hex.replace('#', '').trim();
          if (h.length === 3) h = h.split('').map((c) => c + c).join('');
          const r = parseInt(h.slice(0, 2), 16) / 255;
          const g = parseInt(h.slice(2, 4), 16) / 255;
          const b = parseInt(h.slice(4, 6), 16) / 255;
          const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
          return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
        };
        const ratio = (a: string, b: string) => {
          const l1 = parse(a);
          const l2 = parse(b);
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        };
        const cs = getComputedStyle(document.documentElement);
        return {
          mutedOnSurface: ratio(cs.getPropertyValue('--text-muted').trim(), cs.getPropertyValue('--bg-surface').trim()),
          userBubble: ratio(cs.getPropertyValue('--text-user-bubble').trim(), cs.getPropertyValue('--bg-user-bubble').trim()),
        };
      });

    const darkContrasts = await measure();
    expect(darkContrasts.mutedOnSurface).toBeGreaterThanOrEqual(4.5);
    expect(darkContrasts.userBubble).toBeGreaterThanOrEqual(4.5);

    await page.evaluate(() => {
      document.documentElement.classList.add('light');
      document.documentElement.classList.remove('dark');
    });
    const lightContrasts = await measure();
    expect(lightContrasts.mutedOnSurface).toBeGreaterThanOrEqual(4.5);
    expect(lightContrasts.userBubble).toBeGreaterThanOrEqual(4.5);
  });
});
