import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import JSZip from 'jszip';
import { fakeEpub } from './fakeEpub';

const epub = (name: string) => ({
  name,
  mimeType: 'application/epub+zip',
  buffer: fakeEpub(),
});

const uploadPageStates: [string, (page: Page) => Promise<void>][] = [
  ['with nothing selected', async () => {}],
  [
    'with one file selected',
    async (page) => {
      await page.locator('#file-input').setInputFiles(epub('test.epub'));
      await expect(page.locator('#zone-selected')).toBeVisible();
    },
  ],
  [
    'with several files selected',
    async (page) => {
      await page.locator('#file-input').setInputFiles([epub('a.epub'), epub('b.epub')]);
      await expect(page.locator('#zone-file-name')).toHaveText('2 files selected');
    },
  ],
  [
    'after sending several files',
    async (page) => {
      await page.route('/upload', (route) =>
        route.fulfill({
          json: {
            device: 'Kobo',
            filename: 'a.epub',
            conversionTool: null,
            url: null,
            metadataFailed: false,
          },
        })
      );
      await page.locator('#keyinput').fill('ABCD');
      await page.locator('#file-input').setInputFiles([epub('a.epub'), epub('b.epub')]);
      await page.locator('#submit-btn').click();
      await expect(page.locator('.toast')).toContainText('2 files sent to Kobo');
      await expect(page.locator('#zone-empty')).toBeVisible();
    },
  ],
  [
    'with ZIP picker dialog open and limit warning visible',
    async (page) => {
      const zip = new JSZip();
      for (let i = 1; i <= 6; i++) {
        zip.file(`Series/book-${i}.epub`, fakeEpub(`book ${i}`));
      }
      const buffer = await zip.generateAsync({ type: 'nodebuffer' });
      await page.locator('#file-input').setInputFiles({
        name: 'collection.zip',
        mimeType: 'application/zip',
        buffer,
      });
      await expect(page.locator('#zip-dialog')).toBeVisible();
      await expect(page.locator('#zip-limit-warning')).toBeVisible();
    },
  ],
  [
    'with connected device key and active option badge',
    async (page) => {
      await page.route('/device/ABCD', (route) => route.fulfill({ json: { device: 'Kobo' } }));
      await page.locator('#keyinput').fill('ABCD');
      await expect(page.locator('#key-status')).toBeVisible();
      await expect(page.locator('#options-active-count')).toBeVisible();
    },
  ],
  [
    'with how-it-works dialog open',
    async (page) => {
      await page.locator('#howto-toggle').click();
      await expect(page.locator('#howto-dialog')).toBeVisible();
    },
  ],
  [
    'with BalkanDownload launcher and dialog open',
    async (page) => {
      await page.route('/', async (route) => {
        const res = await route.fetch();
        const html = (await res.text()).replace(
          '<meta name="balkandownload-enabled" content="0" />',
          '<meta name="balkandownload-enabled" content="1" />'
        );
        await route.fulfill({ response: res, body: html });
      });
      await page.route('/api/balkandownload/status', (route) =>
        route.fulfill({
          json: {
            enabled: true,
            syncing: false,
            topicCount: 42,
            lastSyncedAt: Date.now(),
            lastError: null,
            forums: [],
          },
        })
      );
      await page.route('/api/balkandownload/search?*', (route) =>
        route.fulfill({
          json: {
            query: 'andric',
            section: 'all',
            total: 1,
            topicCount: 42,
            syncing: false,
            lastSyncedAt: Date.now(),
            lastError: null,
            results: [
              {
                topicId: 101,
                title: 'Ivo Andrić',
                section: 'domace',
                forumId: 35,
                forumLabel: 'Domaće',
                url: 'https://www.balkandownload.org/topic/101-ivo-andric/',
              },
            ],
          },
        })
      );
      await page.goto('/');
      await expect(page.locator('#bd-launcher-card')).toBeVisible();
      const launcherScan = await new AxeBuilder({ page }).analyze();
      expect(launcherScan.violations).toEqual([]);

      await page.locator('#bd-launcher-input').fill('andric');
      await page.locator('#bd-launcher-form button[type="submit"]').click();
      await expect(page.locator('#bd-dialog')).toBeVisible();
      await expect(page.locator('#bd-topic-list .bd-topic-item')).toHaveCount(1);
    },
  ],
];

test.describe('Upload page (desktop)', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const [state, setUp] of uploadPageStates) {
      test(`passes axe accessibility scan ${state} (${colorScheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme });
        await page.goto('/');
        await setUp(page);
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
      });
    }
  }

  for (const key of ['Enter', 'Space']) {
    test(`${key} on the file picker button opens the file chooser`, async ({ page }) => {
      await page.goto('/');
      const chooserPromise = page.waitForEvent('filechooser');
      await page.locator('#zone-pick').focus();
      await page.keyboard.press(key);
      expect((await chooserPromise).isMultiple()).toBe(true);
    });
  }

  test('clicking anywhere in the drop zone opens the file chooser', async ({ page }) => {
    await page.goto('/');
    const chooserPromise = page.waitForEvent('filechooser');
    await page.locator('#zone-limit').click();
    await chooserPromise;
  });

  test('Clear empties the selection without opening the file chooser', async ({ page }) => {
    await page.goto('/');
    await page.locator('#file-input').setInputFiles(epub('test.epub'));
    let choosers = 0;
    page.on('filechooser', () => choosers++);
    await page.locator('#zone-clear-btn').click();
    await expect(page.locator('#zone-empty')).toBeVisible();
    await expect(page.locator('#zone-pick')).toBeFocused();
    expect(choosers).toBe(0);
  });

  test('dropping a file onto the drop zone selects it', async ({ page }) => {
    await page.goto('/');
    const dataTransfer = await page.evaluateHandle(
      (bytes) => {
        const dt = new DataTransfer();
        dt.items.add(
          new File([new Uint8Array(bytes)], 'dropped.epub', { type: 'application/epub+zip' })
        );
        return dt;
      },
      [...fakeEpub()]
    );
    await page.dispatchEvent('#drop-zone', 'drop', { dataTransfer });
    await expect(page.locator('#zone-file-name')).toHaveText('dropped.epub');
  });

  test('focuses status message after validation error', async ({ page }) => {
    await page.goto('/');
    await page.locator('#file-input').setInputFiles({
      name: 'test.epub',
      mimeType: 'application/epub+zip',
      buffer: fakeEpub(),
    });
    await page.locator('#keyinput').fill('AB');
    await page.locator('#submit-btn').click();
    await expect(page.locator('#status-msg')).toBeFocused();
    await expect(page.locator('#status-msg')).toContainText('4-character key');
  });

  test('heading hierarchy: one h1 and h2 for each card section and dialog', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h2')).toHaveCount(8);
    await expect(page.locator('#metadata-dialog h2')).toHaveText('Edit EPUB metadata');
  });
});

test.describe('Download page (e-reader UA)', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Linux; Kobo Touch 4.39) AppleWebKit/537.36' });

  test('passes axe accessibility scan', async ({ page }) => {
    await page.goto('/');
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });

  test('heading hierarchy: one h1', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveCount(1);
  });
});

test.describe('Download page (desktop /receive)', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`passes axe accessibility scan (${colorScheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto('/receive');
      await expect(page.locator('#key-display')).not.toHaveText('\u2013\u2013\u2013\u2013', {
        timeout: 5_000,
      });
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations).toEqual([]);
    });
  }
});
