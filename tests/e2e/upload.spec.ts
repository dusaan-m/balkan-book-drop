import zlib from 'node:zlib';
import { test, expect } from '@playwright/test';
import JSZip from 'jszip';
import { SUPPRESS_HOWTO_STORAGE } from '../../playwright.config';
import { fakeEpub, realEpub } from './fakeEpub';

test('shows upload page for desktop user-agent', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#upload-form')).toBeVisible();
});

test('theme toggle switches between dark and light', async ({ page }) => {
  await page.goto('/');
  const html = page.locator('html');
  const btn = page.locator('#theme-toggle');

  const initial = await html.getAttribute('data-theme');
  await btn.click();
  const toggled = await html.getAttribute('data-theme');
  expect(toggled).not.toBe(initial);
  expect(['dark', 'light']).toContain(toggled);
});

test('upload form submit button is disabled without a key', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#submit-btn')).toBeDisabled();
});

test('upload a text file and see success message', async ({ page }) => {
  const apiRes = await page.request.post('/generate', {
    headers: { 'User-Agent': 'Kobo/4.0 Test', 'X-Requested-With': 'XMLHttpRequest' },
  });
  const key = (await apiRes.json()).key as string;

  await page.goto('/');
  await page.locator('#keyinput').fill(key);
  await page.locator('#file-input').setInputFiles({
    name: 'test.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hello ebook'),
  });
  await page.locator('#submit-btn').click();

  await expect(page.locator('.toast')).toContainText('Sent to', { timeout: 10_000 });
});

test('success message names the conversion tool and a failed metadata lookup', async ({ page }) => {
  await page.route('/upload', (route) =>
    route.fulfill({
      json: {
        device: 'Kobo',
        filename: 'book.kepub.epub',
        conversionTool: 'Kepubify',
        url: null,
        metadataFailed: true,
      },
    })
  );
  await page.goto('/');
  await page.locator('#keyinput').fill('ABCD');
  await page.locator('#file-input').setInputFiles({
    name: 'book.epub',
    mimeType: 'application/epub+zip',
    buffer: fakeEpub('fake epub'),
  });
  await page.locator('#submit-btn').click();

  const toast = page.locator('.toast');
  await expect(toast).toContainText('Sent to Kobo (converted with Kepubify)');
  await expect(toast).toContainText('\u2022 book.kepub.epub');
  await expect(toast).toContainText('(Metadata lookup failed \u2014 original metadata kept.)');
});

test('success message lists a URL sent along with a file', async ({ page }) => {
  await page.route('/upload', (route) => {
    const isFile = (route.request().postData() ?? '').includes('name="file"');
    return route.fulfill({
      json: isFile
        ? { device: 'Kobo', filename: 'test.txt', conversionTool: null, url: null }
        : { url: 'https://example.com/book' },
    });
  });
  await page.goto('/');
  await page.locator('#keyinput').fill('ABCD');
  await page.locator('#urlinput').fill('https://example.com/book');
  await page.locator('#file-input').setInputFiles({
    name: 'test.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hello ebook'),
  });
  await page.locator('#submit-btn').click();

  const toast = page.locator('.toast');
  await expect(toast).toContainText('Sent to Kobo');
  await expect(toast).toContainText('\u2022 test.txt');
  await expect(toast).toContainText('URL added: https://example.com/book');
});

test('success message for a URL on its own', async ({ page }) => {
  await page.route('/upload', (route) =>
    route.fulfill({ json: { url: 'https://example.com/book' } })
  );
  await page.goto('/');
  await page.locator('#keyinput').fill('ABCD');
  await page.locator('#urlinput').fill('https://example.com/book');
  await page.locator('#submit-btn').click();

  await expect(page.locator('.toast')).toHaveText('URL added: https://example.com/book');
});

test('autoselects kindlegen when key belongs to a Kindle device', async ({ page }) => {
  const apiRes = await page.request.post('/generate', {
    headers: {
      'User-Agent': 'Mozilla/5.0 (X11; Linux armv7l) Kindle/3.0',
      'X-Requested-With': 'XMLHttpRequest',
    },
  });
  const key = (await apiRes.json()).key as string;

  await page.goto('/');
  await page.locator('#keyinput').fill(key);

  await expect(page.locator('#kindlegen')).toBeChecked({ timeout: 3_000 });
  await expect(page.locator('#kepubify')).not.toBeChecked();
});

test('autoselects kepubify when key belongs to a Kobo device', async ({ page }) => {
  const apiRes = await page.request.post('/generate', {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Linux; Kobo Touch 4.39) AppleWebKit/537.36',
      'X-Requested-With': 'XMLHttpRequest',
    },
  });
  const key = (await apiRes.json()).key as string;

  await page.goto('/');
  await page.locator('#kindlegen').check();
  await expect(page.locator('#kepubify')).not.toBeChecked();
  await page.locator('#keyinput').fill(key);

  await expect(page.locator('#kepubify')).toBeChecked({ timeout: 3_000 });
  await expect(page.locator('#kindlegen')).not.toBeChecked();
});

test('clears format converters when key belongs to a Tolino device', async ({ page }) => {
  const apiRes = await page.request.post('/generate', {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Linux; Android 4.4; Tolino)',
      'X-Requested-With': 'XMLHttpRequest',
    },
  });
  const key = (await apiRes.json()).key as string;

  await page.goto('/');
  await page.locator('#keyinput').fill(key);

  await expect(page.locator('#kepubify')).not.toBeChecked({ timeout: 3_000 });
  await expect(page.locator('#kindlegen')).not.toBeChecked();
});

test('key input is preserved after a successful upload', async ({ page }) => {
  const apiRes = await page.request.post('/generate', {
    headers: { 'User-Agent': 'Kobo/4.0 Test', 'X-Requested-With': 'XMLHttpRequest' },
  });
  const key = (await apiRes.json()).key as string;

  await page.goto('/');
  await page.locator('#keyinput').fill(key);
  await page.locator('#file-input').setInputFiles({
    name: 'test.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hello ebook'),
  });
  await page.locator('#submit-btn').click();
  await expect(page.locator('.toast')).toContainText('Sent to', { timeout: 10_000 });

  await expect(page.locator('#keyinput')).toHaveValue(key);
});

test('pre-fills key from URL parameter and auto-selects device', async ({ page }) => {
  const apiRes = await page.request.post('/generate', {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Linux; Kobo Touch 4.39) AppleWebKit/537.36',
      'X-Requested-With': 'XMLHttpRequest',
    },
  });
  const key = (await apiRes.json()).key as string;

  await page.goto(`/?key=${key}`);
  await expect(page.locator('#keyinput')).toHaveValue(key);
  await expect(page.locator('#kepubify')).toBeChecked({ timeout: 5_000 });
});

test('update metadata option is enabled when no file is selected', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#fetchmetadata')).toBeEnabled();
});

test('update metadata option is disabled for non-EPUB files', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles({
    name: 'test.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('fake pdf'),
  });
  await expect(page.locator('#fetchmetadata')).toBeDisabled();
});

test('update metadata option is enabled for EPUB files', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles({
    name: 'test.epub',
    mimeType: 'application/epub+zip',
    buffer: fakeEpub('fake epub'),
  });
  await expect(page.locator('#fetchmetadata')).toBeEnabled();
});

test('uploads multiple files sequentially and both appear on download page', async ({
  browser,
}) => {
  const koboUA = 'Mozilla/5.0 (Linux; Kobo Touch 4.39) AppleWebKit/537.36';

  const koboCtx = await browser.newContext({
    userAgent: koboUA,
    baseURL: `http://localhost:${process.env.E2E_PORT ?? '3001'}`,
  });
  const koboPage = await koboCtx.newPage();
  await koboPage.goto('/');
  await expect(koboPage.locator('#key-display')).not.toHaveText('\u2013\u2013\u2013\u2013', {
    timeout: 5_000,
  });
  const key = (await koboPage.locator('#key-display').textContent())?.trim() as string;

  const uploadCtx = await browser.newContext({
    baseURL: `http://localhost:${process.env.E2E_PORT ?? '3001'}`,
    storageState: SUPPRESS_HOWTO_STORAGE,
  });
  const uploadPage = await uploadCtx.newPage();
  await uploadPage.goto('/');
  await uploadPage.locator('#keyinput').fill(key);
  await uploadPage.locator('#file-input').setInputFiles([
    { name: 'first.txt', mimeType: 'text/plain', buffer: Buffer.from('first file') },
    { name: 'second.txt', mimeType: 'text/plain', buffer: Buffer.from('second file') },
  ]);
  await uploadPage.locator('#submit-btn').click();
  await expect(uploadPage.locator('.toast')).toContainText('sent', {
    timeout: 15_000,
    ignoreCase: true,
  });
  await uploadCtx.close();

  await expect(koboPage.locator('#download-list a')).toHaveCount(2, { timeout: 10_000 });
  const names = await koboPage
    .locator('#download-list a')
    .evaluateAll((links) => (links as HTMLAnchorElement[]).map((a) => a.textContent?.trim() ?? ''));
  expect(names).toContain('first.txt');
  expect(names).toContain('second.txt');
  await koboCtx.close();
});

test('downloads a Chinese-named EPUB under its original name on Kobo', async ({ browser }) => {
  const baseURL = `http://localhost:${process.env.E2E_PORT ?? '3001'}`;
  const koboCtx = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Linux; Kobo Touch 4.39) AppleWebKit/537.36',
    baseURL,
  });
  const koboPage = await koboCtx.newPage();
  await koboPage.goto('/');
  await expect(koboPage.locator('#key-display')).not.toHaveText('\u2013\u2013\u2013\u2013', {
    timeout: 5_000,
  });
  const key = (await koboPage.locator('#key-display').textContent())?.trim() as string;

  const uploadCtx = await browser.newContext({ baseURL, storageState: SUPPRESS_HOWTO_STORAGE });
  const uploadPage = await uploadCtx.newPage();
  await uploadPage.goto('/');
  await uploadPage.locator('#keyinput').fill(key);
  await expect(uploadPage.locator('#kepubify')).toBeChecked({ timeout: 5_000 });
  await uploadPage.locator('#kepubify').uncheck();
  await uploadPage.locator('#file-input').setInputFiles({
    name: '三体.epub',
    mimeType: 'application/epub+zip',
    buffer: fakeEpub('fake epub'),
  });
  await uploadPage.locator('#submit-btn').click();
  await expect(uploadPage.locator('.toast')).toContainText('Sent to', { timeout: 10_000 });
  await uploadCtx.close();

  const link = koboPage.locator('#download-list a', { hasText: '三体.epub' });
  await expect(link).toBeVisible({ timeout: 10_000 });
  const [download] = await Promise.all([koboPage.waitForEvent('download'), link.click()]);
  expect(download.suggestedFilename()).toBe('三体.epub');
  await koboCtx.close();
});

test('enables conversion options when multiple files of the same type are selected', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles([
    {
      name: 'first.epub',
      mimeType: 'application/epub+zip',
      buffer: fakeEpub('fake epub 1'),
    },
    {
      name: 'second.epub',
      mimeType: 'application/epub+zip',
      buffer: fakeEpub('fake epub 2'),
    },
  ]);
  await expect(page.locator('#kepubify')).toBeEnabled();
  await expect(page.locator('#kindlegen')).toBeEnabled();
  await expect(page.locator('#options-note')).toBeVisible();
  await expect(page.locator('#options-note')).toHaveText(
    '2 .epub files selected — options apply to all.'
  );
});

test('disables conversion options when multiple files have different formats', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles([
    {
      name: 'first.epub',
      mimeType: 'application/epub+zip',
      buffer: fakeEpub('fake epub'),
    },
    { name: 'second.pdf', mimeType: 'application/pdf', buffer: Buffer.from('fake pdf') },
  ]);
  await expect(page.locator('#kepubify')).toBeDisabled();
  await expect(page.locator('#kindlegen')).toBeDisabled();
  await expect(page.locator('#pdfcropmargins')).toBeDisabled();
  await expect(page.locator('#options-note')).toHaveText(
    'Conversion options are unavailable when files have different formats.'
  );
});

test('treats mixed-case extensions as same type', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles([
    { name: 'one.EPUB', mimeType: 'application/epub+zip', buffer: fakeEpub('fake 1') },
    { name: 'two.epub', mimeType: 'application/epub+zip', buffer: fakeEpub('fake 2') },
  ]);
  await expect(page.locator('#kepubify')).toBeEnabled();
  await expect(page.locator('#kindlegen')).toBeEnabled();
});

test('removing a file re-evaluates option availability', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles([
    {
      name: 'book.epub',
      mimeType: 'application/epub+zip',
      buffer: fakeEpub('fake epub'),
    },
    { name: 'doc.pdf', mimeType: 'application/pdf', buffer: Buffer.from('fake pdf') },
  ]);
  await expect(page.locator('#kepubify')).toBeDisabled();
  // Queue order matches setInputFiles order, so the .pdf is index 1.
  await page.locator('#file-queue li[data-index="1"] .fq-remove').click();
  await expect(page.locator('#kepubify')).toBeEnabled();
  await expect(page.locator('#options-note')).toBeHidden();
});

test('conversion option propagates to every request in multi-file upload', async ({ page }) => {
  const apiRes = await page.request.post('/generate', {
    headers: { 'User-Agent': 'Kobo/4.0 Test', 'X-Requested-With': 'XMLHttpRequest' },
  });
  const key = (await apiRes.json()).key as string;

  await page.goto('/');
  await page.locator('#keyinput').fill(key);
  await page.locator('#file-input').setInputFiles([
    {
      name: 'first.epub',
      mimeType: 'application/epub+zip',
      buffer: fakeEpub('fake epub 1'),
    },
    {
      name: 'second.epub',
      mimeType: 'application/epub+zip',
      buffer: fakeEpub('fake epub 2'),
    },
  ]);
  await page.locator('#kepubify').check();

  const seen: string[] = [];
  await page.route('/upload', async (route) => {
    const body = route.request().postData() ?? '';
    seen.push(body);
    await route.fulfill({
      status: 200,
      json: { device: 'Kobo', filename: 'out.epub', conversionTool: null, url: null },
    });
  });

  await page.locator('#submit-btn').click();
  await expect(page.locator('.toast')).toContainText('sent', {
    timeout: 15_000,
    ignoreCase: true,
  });

  expect(seen).toHaveLength(2);
  for (const body of seen) {
    expect(body).toContain('name="kepubify"');
  }
});

test('shows animated processing state while server processes upload', async ({ page }) => {
  const apiRes = await page.request.post('/generate', {
    headers: { 'User-Agent': 'Kobo/4.0 Test', 'X-Requested-With': 'XMLHttpRequest' },
  });
  const key = (await apiRes.json()).key as string;

  await page.goto('/');
  await page.locator('#keyinput').fill(key);
  await page.locator('#file-input').setInputFiles({
    name: 'test.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hello ebook'),
  });

  // The delay opens a window between upload completion and response where is-processing is visible.
  await page.route('/upload', async (route) => {
    await new Promise((r) => setTimeout(r, 2_000));
    await route.fulfill({
      status: 200,
      json: { device: 'Kobo', filename: 'test.txt', conversionTool: null, url: null },
    });
  });
  await page.locator('#submit-btn').click();

  await expect(page.locator('#status-msg')).toHaveClass(/is-processing/, { timeout: 5_000 });
});

test('re-enables submit button and shows actionable hint after a network-level upload failure', async ({
  page,
}) => {
  const apiRes = await page.request.post('/generate', {
    headers: { 'User-Agent': 'Kobo/4.0 Test', 'X-Requested-With': 'XMLHttpRequest' },
  });
  const key = (await apiRes.json()).key as string;

  await page.goto('/');
  await page.locator('#keyinput').fill(key);
  await page.locator('#file-input').setInputFiles({
    name: 'test.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hello ebook'),
  });

  await page.route('/upload', (route) => route.abort());
  await page.locator('#submit-btn').click();

  // Extra time: the handler retries once (arrayBuffer + second XHR) before giving up.
  await expect(page.locator('#status-msg')).toHaveClass(/status-error/, { timeout: 10_000 });
  await expect(page.locator('#submit-btn')).toBeEnabled();
});

test('shows the upload size limit in the drop zone', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#zone-limit')).toHaveText('Up to 100 MB per file');
});

test('rejects a file over the size limit before uploading it', async ({ page }) => {
  // Shrink the limit the page advertises so the test needn't build a 100 MB buffer.
  await page.route('/', async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /<meta name="max-file-size" content="\d+"/,
      '<meta name="max-file-size" content="1024"'
    );
    await route.fulfill({ response, body });
  });
  let uploads = 0;
  await page.route('/upload', (route) => {
    uploads++;
    return route.abort();
  });

  await page.goto('/');
  await page.locator('#keyinput').fill('ABCD');
  await page.locator('#file-input').setInputFiles({
    name: 'volume-01.cbz',
    mimeType: 'application/vnd.comicbook+zip',
    buffer: Buffer.alloc(4096),
  });

  await expect(page.locator('#status-msg')).toHaveClass(/status-error/);
  await expect(page.locator('#status-msg')).toContainText(
    '“volume-01.cbz” is 4 KB — the limit is 1 KB per file.'
  );
  await expect(page.locator('#submit-btn')).toBeDisabled();
  expect(uploads).toBe(0);
});

test('rejects a cut-off EPUB before uploading it', async ({ page }) => {
  let uploads = 0;
  await page.route('/upload', (route) => {
    uploads++;
    return route.abort();
  });

  await page.goto('/');
  await page.locator('#keyinput').fill('ABCD');
  await page.locator('#file-input').setInputFiles({
    name: 'book.epub',
    mimeType: 'application/epub+zip',
    buffer: Buffer.from('PK\x03\x04 cut off before the end'),
  });

  await expect(page.locator('#status-msg')).toHaveClass(/status-error/);
  await expect(page.locator('#status-msg')).toHaveText(
    '“book.epub” isn’t a valid EPUB file. It may be damaged or not fully downloaded. Try downloading it again.'
  );
  await expect(page.locator('#submit-btn')).toBeDisabled();
  expect(uploads).toBe(0);
});

test('delivers an EPUB whose name lost its extension under a .epub name', async ({ browser }) => {
  const baseURL = `http://localhost:${process.env.E2E_PORT ?? '3001'}`;
  const koboCtx = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Linux; Kobo Touch 4.39) AppleWebKit/537.36',
    baseURL,
  });
  const koboPage = await koboCtx.newPage();
  await koboPage.goto('/');
  await expect(koboPage.locator('#key-display')).not.toHaveText('\u2013\u2013\u2013\u2013', {
    timeout: 5_000,
  });
  const key = (await koboPage.locator('#key-display').textContent())?.trim() as string;

  const uploadCtx = await browser.newContext({ baseURL, storageState: SUPPRESS_HOWTO_STORAGE });
  const uploadPage = await uploadCtx.newPage();
  await uploadPage.goto('/');
  await uploadPage.locator('#keyinput').fill(key);
  await expect(uploadPage.locator('#kepubify')).toBeChecked({ timeout: 5_000 });
  await uploadPage.locator('#kepubify').uncheck();
  await uploadPage.locator('#file-input').setInputFiles({
    name: 'Example (example.sk)',
    mimeType: '',
    buffer: await realEpub(),
  });
  await expect(uploadPage.locator('#zone-file-name')).toHaveText('Example (example.sk).epub');
  await expect(uploadPage.locator('#status-msg')).not.toHaveClass(/status-error/);
  await uploadPage.locator('#submit-btn').click();
  await expect(uploadPage.locator('.toast')).toContainText('Sent to', { timeout: 10_000 });
  await uploadCtx.close();

  await expect(
    koboPage.locator('#download-list a', { hasText: 'Example (example.sk).epub' })
  ).toBeVisible({ timeout: 10_000 });
  await koboCtx.close();
});

for (const { ext, bytes } of [
  { ext: '.pdf', bytes: Buffer.from('%PDF-1.7\n%\u00e2\u00e3\n1 0 obj\n') },
  { ext: '.png', bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]) },
  { ext: '.jpg', bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]) },
]) {
  test(`adds ${ext} to a ${ext.slice(1).toUpperCase()} whose name lost its extension`, async ({
    page,
  }) => {
    await page.goto('/');
    await page
      .locator('#file-input')
      .setInputFiles({ name: 'Scan 12', mimeType: '', buffer: bytes });
    await expect(page.locator('#zone-file-name')).toHaveText(`Scan 12${ext}`);
    await expect(page.locator('#status-msg')).not.toHaveClass(/status-error/);
  });
}

test('offers EPUB options for an EPUB whose name lost its extension and sends the new name', async ({
  page,
}) => {
  await page.route('/device/ABCD', (route) => route.fulfill({ json: { device: 'Kobo' } }));
  let sentName = '';
  await page.route('/upload', (route) => {
    sentName = (route.request().postData() ?? '').match(/filename="([^"]+)"/)?.[1] ?? '';
    return route.fulfill({
      json: { device: 'Kobo', filename: sentName, conversionTool: null, url: null },
    });
  });

  await page.goto('/');
  await page.locator('#keyinput').fill('ABCD');
  await expect(page.locator('#kepubify')).toBeChecked();
  await page.locator('#file-input').setInputFiles({
    name: 'Example (example.sk)',
    mimeType: '',
    buffer: await realEpub(),
  });
  await expect(page.locator('#kepubify')).toBeEnabled();
  await expect(page.locator('#kindlegen')).toBeEnabled();
  await expect(page.locator('#fetchmetadata')).toBeEnabled();
  await page.locator('#submit-btn').click();

  await expect(page.locator('.toast')).toContainText('Sent to Kobo');
  expect(sentName).toBe('Example (example.sk).epub');
});

test('rejects a cut-off EPUB whose name lost its extension', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles({
    name: 'Example (example.sk)',
    mimeType: '',
    buffer: (await realEpub()).subarray(0, 120),
  });

  await expect(page.locator('#status-msg')).toHaveClass(/status-error/);
  await expect(page.locator('#status-msg')).toHaveText(
    '“Example (example.sk).epub” isn’t a valid EPUB file. It may be damaged or not fully downloaded. Try downloading it again.'
  );
});

test('keeps the name of a file that already has a supported extension', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles({
    name: 'book.pdf',
    mimeType: 'application/pdf',
    buffer: await realEpub(),
  });
  await expect(page.locator('#zone-file-name')).toHaveText('book.pdf');
});

test('explains a missing extension when a file can’t be recognised', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles({
    name: 'README',
    mimeType: '',
    buffer: Buffer.from('Just some notes.'),
  });

  await expect(page.locator('#status-msg')).toHaveClass(/status-error/);
  await expect(page.locator('#status-msg')).toHaveText(
    'Unsupported format: README\n' +
      'Allowed: .epub, .mobi, .azw3, .pdf, .txt, .html, .cbz, .cbr, .png, .jpg, .jpeg, .zip, .rar, .7z, .tar\n' +
      'If this is a book, its name may be missing its extension (such as .epub). Try choosing it from Files.'
  );
  await expect(page.locator('#submit-btn')).toBeDisabled();
});

test('lists every file left out of a selection in one message', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles([
    { name: 'good.epub', mimeType: 'application/epub+zip', buffer: fakeEpub('ok') },
    { name: 'bad.epub', mimeType: 'application/epub+zip', buffer: Buffer.from('<html>') },
    { name: 'song.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('ID3') },
  ]);

  await expect(page.locator('#zone-file-name')).toHaveText('good.epub');
  const status = page.locator('#status-msg');
  await expect(status).toHaveClass(/status-error/);
  await expect(status).toContainText('2 files weren’t added:');
  await expect(status).toContainText('• “bad.epub” isn’t a valid EPUB file.');
  await expect(status).toContainText('• “song.mp3” is an unsupported format.');
  await expect(status).toContainText('Allowed: .epub');
  await expect(status).toContainText('If this is a book, its name may be missing its extension');
  await expect(status).toContainText('Invalid EPUB files may be damaged or not fully downloaded.');
});

test('keeps uploading the rest of the files after one is rejected', async ({ page }) => {
  const sent: string[] = [];
  await page.route('/upload', (route) => {
    const body = route.request().postData() ?? '';
    const name = body.match(/filename="([^"]+)"/)?.[1] ?? '';
    sent.push(name);
    return name === 'second.txt'
      ? route.fulfill({ status: 500, json: { error: 'Conversion failed' } })
      : route.fulfill({
          json: { device: 'Kobo', filename: name, conversionTool: null, url: null },
        });
  });

  await page.goto('/');
  await page.locator('#keyinput').fill('ABCD');
  await page.locator('#file-input').setInputFiles([
    { name: 'first.txt', mimeType: 'text/plain', buffer: Buffer.from('a') },
    { name: 'second.txt', mimeType: 'text/plain', buffer: Buffer.from('b') },
    { name: 'third.txt', mimeType: 'text/plain', buffer: Buffer.from('c') },
  ]);
  await page.locator('#submit-btn').click();

  await expect(page.locator('.toast')).toContainText('2 files sent to Kobo');
  expect(sent).toEqual(['first.txt', 'second.txt', 'third.txt']);
  await expect(page.locator('#status-msg')).toHaveText('“second.txt”: Conversion failed');
  await expect(page.locator('#zone-file-name')).toHaveText('second.txt');
});

test('links a failure with a reference to a prefilled bug report', async ({ page }) => {
  await page.route('/device/ABCD', (route) => route.fulfill({ json: { device: 'Kobo' } }));
  await page.route('/upload', (route) =>
    route.fulfill({ status: 500, json: { error: 'Conversion failed', ref: '7F3A9C21' } })
  );

  await page.goto('/');
  await page.locator('#keyinput').fill('ABCD');
  await expect(page.locator('#kepubify')).toBeChecked();
  await page.locator('#file-input').setInputFiles({
    name: 'Private Title.epub',
    mimeType: 'application/epub+zip',
    buffer: fakeEpub(),
  });
  await page.locator('#submit-btn').click();

  const status = page.locator('#status-msg');
  await expect(status).toContainText('Conversion failed\nReference: 7F3A9C21');
  const href = await status.getByRole('link', { name: 'Report this problem' }).getAttribute('href');
  const url = new URL(href!);
  expect(url.origin + url.pathname).toBe('https://github.com/dusaan-m/balkan-book-drop/issues/new');
  expect(url.searchParams.get('template')).toBe('bug_report.yml');
  expect(url.searchParams.get('error')).toBe('Conversion failed\nReference: 7F3A9C21');
  expect(url.searchParams.get('time')).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/);
  expect(url.searchParams.get('device-file')).toMatch(/^Kobo; EPUB, .+, Kobo format$/);
  expect(url.searchParams.get('install')).toBe('Self-hosted, version dev');
  expect(href).not.toContain('Private');
});

test('counts only files in the toast when a URL is sent with them', async ({ page }) => {
  await page.route('/upload', (route) => {
    const name = (route.request().postData() ?? '').match(/filename="([^"]+)"/)?.[1];
    return route.fulfill({
      json: name
        ? { device: 'Kobo', filename: name, conversionTool: null, url: null }
        : { url: 'https://example.com/book' },
    });
  });

  await page.goto('/');
  await page.locator('#keyinput').fill('ABCD');
  await page.locator('#urlinput').fill('https://example.com/book');
  await page.locator('#file-input').setInputFiles([
    { name: 'first.txt', mimeType: 'text/plain', buffer: Buffer.from('a') },
    { name: 'second.txt', mimeType: 'text/plain', buffer: Buffer.from('b') },
  ]);
  await page.locator('#submit-btn').click();

  await expect(page.locator('.toast')).toHaveText('2 files sent to Kobo, URL added');
});

test('keeps the files selected when only the URL went through', async ({ page }) => {
  await page.route('/upload', (route) => {
    const isFile = (route.request().postData() ?? '').includes('filename="');
    return isFile
      ? route.fulfill({ status: 500, json: { error: 'Conversion failed' } })
      : route.fulfill({ json: { url: 'https://example.com/book' } });
  });

  await page.goto('/');
  await page.locator('#keyinput').fill('ABCD');
  await page.locator('#urlinput').fill('https://example.com/book');
  await page.locator('#file-input').setInputFiles([
    { name: 'first.txt', mimeType: 'text/plain', buffer: Buffer.from('a') },
    { name: 'second.txt', mimeType: 'text/plain', buffer: Buffer.from('b') },
  ]);
  await page.locator('#submit-btn').click();

  await expect(page.locator('.toast')).toHaveText('URL added');
  await expect(page.locator('#status-msg')).toContainText('2 files weren’t sent:');
  await expect(page.locator('#zone-file-name')).toHaveText('2 files selected');
  await expect(page.locator('#urlinput')).toHaveValue('');
  await expect(page.locator('#submit-btn')).toBeEnabled();
});

test("shows the server's own message when it rejects an upload", async ({ page }) => {
  await page.goto('/');
  await page.locator('#keyinput').fill('ZZZZ');
  await page.locator('#file-input').setInputFiles({
    name: 'test.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hello ebook'),
  });
  await page.locator('#submit-btn').click();

  await expect(page.locator('#status-msg')).toHaveClass(/status-error/);
  await expect(page.locator('#status-msg')).toHaveText('Unknown key: ZZZZ');
});

test('shows a plain message when a proxy rejects an upload with an HTML page', async ({ page }) => {
  const apiRes = await page.request.post('/generate', {
    headers: { 'User-Agent': 'Kobo/4.0 Test', 'X-Requested-With': 'XMLHttpRequest' },
  });
  const key = (await apiRes.json()).key as string;

  await page.goto('/');
  await page.locator('#keyinput').fill(key);
  await page.locator('#file-input').setInputFiles({
    name: 'test.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hello ebook'),
  });
  await page.route('/upload', (route) =>
    route.fulfill({
      status: 413,
      contentType: 'text/html',
      body: '<html><head><title>413 Request Entity Too Large</title></head><body>cloudflare</body></html>',
    })
  );
  await page.locator('#submit-btn').click();

  await expect(page.locator('#status-msg')).toHaveText(
    'File too large — the limit is 100 MB per file.'
  );
});

test('shows a retry hint when a proxy times out the upload', async ({ page }) => {
  await page.goto('/');
  await page.locator('#keyinput').fill('ABCD');
  await page.locator('#file-input').setInputFiles({
    name: 'test.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hello ebook'),
  });
  await page.route('/upload', (route) =>
    route.fulfill({
      status: 524,
      contentType: 'text/html',
      body: '<html><head><title>A timeout occurred</title></head><body>cloudflare</body></html>',
    })
  );
  await page.locator('#submit-btn').click();

  await expect(page.locator('#status-msg')).toHaveText(
    'Upload failed. (HTTP 524) Please try again in a moment.'
  );
});

test('shows per-file queue list when multiple files are selected', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles([
    {
      name: 'first.epub',
      mimeType: 'application/epub+zip',
      buffer: fakeEpub('fake epub 1'),
    },
    {
      name: 'second.epub',
      mimeType: 'application/epub+zip',
      buffer: fakeEpub('fake epub 2'),
    },
    { name: 'third.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') },
  ]);

  await expect(page.locator('#file-queue')).toBeVisible();
  await expect(page.locator('#file-queue li')).toHaveCount(3);
  await expect(page.locator('#file-queue li').nth(0)).toContainText('first.epub');
  await expect(page.locator('#file-queue li').nth(1)).toContainText('second.epub');
  await expect(page.locator('#file-queue li').nth(2)).toContainText('third.txt');
  await expect(page.locator('#file-queue .fq-status').nth(0)).toHaveText('queued');
});

test('queue list is hidden when a single file is selected', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles({
    name: 'solo.epub',
    mimeType: 'application/epub+zip',
    buffer: fakeEpub('fake epub'),
  });

  await expect(page.locator('#file-queue')).toBeHidden();
});

test('remove button in queue removes file from selection', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file-input').setInputFiles([
    {
      name: 'first.epub',
      mimeType: 'application/epub+zip',
      buffer: fakeEpub('fake epub 1'),
    },
    {
      name: 'second.epub',
      mimeType: 'application/epub+zip',
      buffer: fakeEpub('fake epub 2'),
    },
  ]);

  await expect(page.locator('#file-queue li')).toHaveCount(2);
  await page.locator('#file-queue li').nth(0).locator('.fq-remove').click();

  await expect(page.locator('#file-queue')).toBeHidden();
  await expect(page.locator('#zone-file-name')).toHaveText('second.epub');
});

test('updates file queue status during upload', async ({ browser }) => {
  const koboUA = 'Mozilla/5.0 (Linux; Kobo Touch 4.39) AppleWebKit/537.36';
  const koboCtx = await browser.newContext({
    userAgent: koboUA,
    baseURL: `http://localhost:${process.env.E2E_PORT ?? '3001'}`,
  });
  const koboPage = await koboCtx.newPage();
  await koboPage.goto('/');
  await expect(koboPage.locator('#key-display')).not.toHaveText('\u2013\u2013\u2013\u2013', {
    timeout: 5_000,
  });
  const key = (await koboPage.locator('#key-display').textContent())?.trim() as string;

  const uploadCtx = await browser.newContext({
    baseURL: `http://localhost:${process.env.E2E_PORT ?? '3001'}`,
    storageState: SUPPRESS_HOWTO_STORAGE,
  });
  const uploadPage = await uploadCtx.newPage();
  await uploadPage.goto('/');
  await uploadPage.locator('#keyinput').fill(key);
  await uploadPage.locator('#file-input').setInputFiles([
    { name: 'alpha.txt', mimeType: 'text/plain', buffer: Buffer.from('alpha') },
    { name: 'beta.txt', mimeType: 'text/plain', buffer: Buffer.from('beta') },
  ]);

  await uploadPage.locator('#submit-btn').click();
  await expect(uploadPage.locator('.toast')).toContainText('sent', {
    timeout: 15_000,
    ignoreCase: true,
  });

  await expect(uploadPage.locator('#file-queue')).toBeVisible();
  await expect(uploadPage.locator('#file-queue .fq-status.fq-done')).toHaveCount(2);

  await koboCtx.close();
  await uploadCtx.close();
});

test('history is hidden on first visit with no uploads', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#history')).toBeHidden();
});

test('shows recently sent file after successful upload', async ({ page }) => {
  const apiRes = await page.request.post('/generate', {
    headers: { 'User-Agent': 'Kobo/4.0 Test', 'X-Requested-With': 'XMLHttpRequest' },
  });
  const key = (await apiRes.json()).key as string;

  await page.goto('/');
  await page.locator('#keyinput').fill(key);
  await page.locator('#file-input').setInputFiles({
    name: 'my-book.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hello ebook'),
  });
  await page.locator('#submit-btn').click();
  await expect(page.locator('.toast')).toContainText('Sent to', { timeout: 10_000 });

  await expect(page.locator('#history')).toBeVisible();
  await expect(page.locator('#history-list li').nth(0)).toContainText('my-book.txt');
  await expect(page.locator('#history-list .history-time').nth(0)).toContainText('just now');
});

test('history is capped at 5 entries', async ({ page }) => {
  const apiRes = await page.request.post('/generate', {
    headers: { 'User-Agent': 'Kobo/4.0 Test', 'X-Requested-With': 'XMLHttpRequest' },
  });
  const key = (await apiRes.json()).key as string;

  await page.goto('/');
  await page.locator('#keyinput').fill(key);

  await page.evaluate(() => {
    const entries = Array.from({ length: 6 }, (_, i) => ({
      name: `book${i + 1}.epub`,
      sentAt: Date.now() - i * 1000,
    }));
    sessionStorage.setItem('bookdrop-sent', JSON.stringify(entries));
  });
  await page.reload();

  await expect(page.locator('#history-list li')).toHaveCount(5);
});

test('shows toast for successes and inline error on partial failure', async ({ page }) => {
  const apiRes = await page.request.post('/generate', {
    headers: { 'User-Agent': 'Kobo/4.0 Test', 'X-Requested-With': 'XMLHttpRequest' },
  });
  const key = (await apiRes.json()).key as string;

  await page.goto('/');
  await page.locator('#keyinput').fill(key);

  let uploadCount = 0;
  await page.route('/upload', async (route) => {
    uploadCount++;
    if (uploadCount === 1) {
      await route.fulfill({
        status: 200,
        json: { device: 'Kobo', filename: 'first.txt', conversionTool: null, url: null },
      });
    } else {
      await route.fulfill({
        status: 400,
        json: { error: 'File limit reached - this session supports up to 5 files' },
      });
    }
  });

  await page.locator('#file-input').setInputFiles([
    { name: 'first.txt', mimeType: 'text/plain', buffer: Buffer.from('a') },
    { name: 'second.txt', mimeType: 'text/plain', buffer: Buffer.from('b') },
    { name: 'third.txt', mimeType: 'text/plain', buffer: Buffer.from('c') },
  ]);
  await page.locator('#submit-btn').click();

  await expect(page.locator('.toast')).toContainText('1 file sent to Kobo', { timeout: 5_000 });
  await expect(page.locator('#status-msg')).toHaveText(
    '“second.txt”: File limit reached - this session supports up to 5 files\nNot sent: “third.txt”'
  );
  expect(uploadCount).toBe(2);
  await expect(page.locator('#zone-file-name')).toHaveText('2 files selected');
});

test('restores saved conversion options from localStorage on reload', async ({ page }) => {
  await page.goto('/');

  await page.locator('#transliteration').check();
  await page.locator('#pdfcropmargins').check();

  await page.reload();

  await expect(page.locator('#transliteration')).toBeChecked();
  await expect(page.locator('#pdfcropmargins')).toBeChecked();
  await expect(page.locator('#kepubify')).not.toBeChecked();
  await expect(page.locator('#kindlegen')).not.toBeChecked();
});

test('history clears between browser sessions', async ({ browser }) => {
  const ctx1 = await browser.newContext({
    baseURL: `http://localhost:${process.env.E2E_PORT ?? '3001'}`,
    storageState: SUPPRESS_HOWTO_STORAGE,
  });
  const page1 = await ctx1.newPage();

  const apiRes = await page1.request.post('/generate', {
    headers: { 'User-Agent': 'Kobo/4.0 Test', 'X-Requested-With': 'XMLHttpRequest' },
  });
  const key = (await apiRes.json()).key as string;

  await page1.goto('/');
  await page1.locator('#keyinput').fill(key);
  await page1.locator('#file-input').setInputFiles({
    name: 'session-book.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('test'),
  });
  await page1.locator('#submit-btn').click();
  await expect(page1.locator('#history')).toBeVisible({ timeout: 10_000 });
  await ctx1.close();

  const ctx2 = await browser.newContext({
    baseURL: `http://localhost:${process.env.E2E_PORT ?? '3001'}`,
    storageState: SUPPRESS_HOWTO_STORAGE,
  });
  const page2 = await ctx2.newPage();
  await page2.goto('/');
  await expect(page2.locator('#history')).toBeHidden();
  await ctx2.close();
});

async function makeZip(
  entries: Record<string, string | Buffer>,
  compression: 'STORE' | 'DEFLATE' = 'DEFLATE'
): Promise<Buffer> {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(entries)) {
    zip.file(name, content, { compression });
  }
  return zip.generateAsync({ type: 'nodebuffer' });
}

test('picking a ZIP lets you select supported files and upload only those', async ({ page }) => {
  const apiRes = await page.request.post('/generate', {
    headers: { 'User-Agent': 'Kobo/4.0 Test', 'X-Requested-With': 'XMLHttpRequest' },
  });
  const key = (await apiRes.json()).key as string;

  const archive = await makeZip({
    'Fiction/Dune.epub': fakeEpub('dune'),
    'Notes/readme.txt': 'hello from zip',
    'cover.docx': 'unsupported word file',
    '__MACOSX/Fiction/._Dune.epub': 'junk',
    '.DS_Store': 'junk',
  });

  await page.goto('/');
  await page.locator('#keyinput').fill(key);
  await page.locator('#file-input').setInputFiles({
    name: 'books.zip',
    mimeType: 'application/zip',
    buffer: archive,
  });

  const dialog = page.locator('#zip-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#zip-subtitle')).toContainText('books.zip');
  await expect(page.locator('#zip-subtitle')).toContainText('2 ebook files found');
  await expect(page.locator('#zip-subtitle')).toContainText('1 unsupported file hidden');

  const checkboxes = dialog.locator('input[type="checkbox"]');
  await expect(checkboxes).toHaveCount(2);
  await expect(checkboxes.nth(0)).toBeChecked();
  await expect(checkboxes.nth(1)).toBeChecked();
  await expect(page.locator('#zip-confirm')).toHaveText('Add 2 files');

  // Uncheck Dune.epub, leaving only readme.txt selected.
  await checkboxes.nth(0).uncheck();
  await expect(page.locator('#zip-confirm')).toHaveText('Add 1 file');

  await page.locator('#zip-confirm').click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#zone-file-name')).toHaveText('readme.txt');

  await page.locator('#submit-btn').click();
  await expect(page.locator('.toast')).toContainText('readme.txt', { timeout: 10_000 });
});

test('ZIP dialog Select all / Deselect all toggles checkboxes and Add button', async ({ page }) => {
  const archive = await makeZip({
    'a.txt': 'one',
    'b.txt': 'two',
  });

  await page.goto('/');
  await page.locator('#file-input').setInputFiles({
    name: 'pair.zip',
    mimeType: 'application/zip',
    buffer: archive,
  });

  const dialog = page.locator('#zip-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#zip-toggle-all')).toHaveText('Deselect all');

  await page.locator('#zip-toggle-all').click();
  await expect(page.locator('#zip-toggle-all')).toHaveText('Select all');
  await expect(page.locator('#zip-confirm')).toBeDisabled();
  await expect(page.locator('#zip-selection-summary')).toHaveText('0 of 2 selected');

  await page.locator('#zip-toggle-all').click();
  await expect(page.locator('#zip-toggle-all')).toHaveText('Deselect all');
  await expect(page.locator('#zip-confirm')).toBeEnabled();
  await expect(page.locator('#zip-confirm')).toHaveText('Add 2 files');
});

test('ZIP dialog warns when selection exceeds MAX_FILES_PER_KEY', async ({ page }) => {
  const archive = await makeZip({
    '1.txt': 'a',
    '2.txt': 'b',
    '3.txt': 'c',
    '4.txt': 'd',
    '5.txt': 'e',
    '6.txt': 'f',
  });

  await page.goto('/');
  await page.locator('#file-input').setInputFiles({
    name: 'six.zip',
    mimeType: 'application/zip',
    buffer: archive,
  });

  const dialog = page.locator('#zip-dialog');
  await expect(dialog).toBeVisible();
  const warning = page.locator('#zip-limit-warning');
  await expect(warning).toBeVisible();
  await expect(warning).toContainText('up to 5 files');

  // Uncheck one file to bring selection within the limit.
  await dialog.locator('input[type="checkbox"]').first().uncheck();
  await expect(warning).toBeHidden();
});

test('ZIP dialog disables oversized and encrypted entries with reasons', async ({ page }) => {
  await page.route('/', async (route) => {
    const res = await route.fetch();
    const html = (await res.text()).replace(
      /<meta name="max-file-size" content="\d+"/,
      '<meta name="max-file-size" content="100"'
    );
    await route.fulfill({ response: res, body: html });
  });

  const zip = new JSZip();
  zip.file('small.txt', 'ok', { compression: 'STORE' });
  zip.file('huge.txt', 'X'.repeat(200), { compression: 'STORE' });
  zip.file('locked.txt', 'secret', { compression: 'STORE' });
  const raw = Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));
  // Mark locked.txt encrypted in its central directory header.
  const lockedIdx = raw.lastIndexOf(Buffer.from('locked.txt'));
  const cdHeaderStart = raw.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), lockedIdx);
  raw.writeUInt16LE(raw.readUInt16LE(cdHeaderStart + 8) | 0x1, cdHeaderStart + 8);

  await page.goto('/');
  await page.locator('#file-input').setInputFiles({
    name: 'mixed-limits.zip',
    mimeType: 'application/zip',
    buffer: raw,
  });

  const dialog = page.locator('#zip-dialog');
  await expect(dialog).toBeVisible();
  const checkboxes = dialog.locator('input[type="checkbox"]');
  await expect(checkboxes).toHaveCount(3);
  await expect(checkboxes.nth(0)).toBeEnabled();
  await expect(checkboxes.nth(0)).toBeChecked();
  await expect(checkboxes.nth(1)).toBeDisabled();
  await expect(checkboxes.nth(2)).toBeDisabled();
  await expect(dialog).toContainText('Exceeds 1 KB limit');
  await expect(dialog).toContainText('Password-protected');
  await expect(page.locator('#zip-confirm')).toHaveText('Add 1 file');
});

test('shows an error without opening modal for empty or corrupt ZIPs', async ({ page }) => {
  const noEbooksZip = await makeZip({ 'notes.docx': 'not an ebook' });

  await page.goto('/');
  await page.locator('#file-input').setInputFiles({
    name: 'empty-books.zip',
    mimeType: 'application/zip',
    buffer: noEbooksZip,
  });

  await expect(page.locator('#zip-dialog')).toBeHidden();
  await expect(page.locator('#status-msg')).toHaveClass(/status-error/);
  await expect(page.locator('#status-msg')).toContainText(
    '“empty-books.zip” doesn’t contain any supported ebook files.'
  );

  await page.locator('#file-input').setInputFiles({
    name: 'broken.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('not really a zip'),
  });

  await expect(page.locator('#zip-dialog')).toBeHidden();
  await expect(page.locator('#status-msg')).toContainText('“broken.zip” isn’t a valid archive.');
});

test('cancelling ZIP dialog keeps previous selection and allows re-selecting the same ZIP', async ({
  page,
}) => {
  const archive = await makeZip({ 'from-zip.txt': 'hello' });

  await page.goto('/');
  await page.locator('#file-input').setInputFiles({
    name: 'existing.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('already queued'),
  });
  await expect(page.locator('#zone-file-name')).toHaveText('existing.txt');

  await page.locator('#file-input').setInputFiles({
    name: 'pack.zip',
    mimeType: 'application/zip',
    buffer: archive,
  });
  await expect(page.locator('#zip-dialog')).toBeVisible();
  await page.locator('#zip-cancel').click();
  await expect(page.locator('#zip-dialog')).toBeHidden();
  await expect(page.locator('#zone-file-name')).toHaveText('existing.txt');

  // Re-selecting the exact same ZIP opens the modal again.
  await page.locator('#file-input').setInputFiles({
    name: 'pack.zip',
    mimeType: 'application/zip',
    buffer: archive,
  });
  await expect(page.locator('#zip-dialog')).toBeVisible();
});

test('dropping a ZIP together with a regular file combines both into the queue', async ({
  page,
}) => {
  const archive = await makeZip({ 'inside.txt': 'from zip' });

  await page.goto('/');
  await page.locator('#file-input').setInputFiles([
    { name: 'outside.txt', mimeType: 'text/plain', buffer: Buffer.from('regular') },
    { name: 'bundle.zip', mimeType: 'application/zip', buffer: archive },
  ]);

  await expect(page.locator('#zip-dialog')).toBeVisible();
  await page.locator('#zip-confirm').click();
  await expect(page.locator('#zip-dialog')).toBeHidden();

  await expect(page.locator('#zone-file-name')).toHaveText('2 files selected');
  await expect(page.locator('#file-queue')).toContainText('outside.txt');
  await expect(page.locator('#file-queue')).toContainText('inside.txt');
});

function makeTarGz(entries: Record<string, string | Buffer>): Buffer {
  const blocks: Buffer[] = [];
  for (const [name, content] of Object.entries(entries)) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const header = Buffer.alloc(512);
    header.write(name, 0, Math.min(name.length, 100), 'utf8');
    header.write('0000644\0', 100, 8, 'ascii');
    header.write('0000000\0', 108, 8, 'ascii');
    header.write('0000000\0', 116, 8, 'ascii');
    header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
    header.write('00000000000\0', 136, 12, 'ascii');
    header.fill(0x20, 148, 156);
    header.write('0', 156, 1, 'ascii');
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');
    let checksum = 0;
    for (let i = 0; i < 512; i++) {
      checksum += header[i];
    }
    header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
    blocks.push(header);
    const paddedSize = Math.ceil(data.length / 512) * 512;
    const padded = Buffer.alloc(paddedSize);
    data.copy(padded);
    blocks.push(padded);
  }
  blocks.push(Buffer.alloc(1024));
  return zlib.gzipSync(Buffer.concat(blocks));
}

test('extracts selected files from a .tar.gz archive via libarchive WASM worker', async ({
  page,
}) => {
  const apiRes = await page.request.post('/generate', {
    headers: { 'User-Agent': 'Kobo/4.0 Test', 'X-Requested-With': 'XMLHttpRequest' },
  });
  const key = (await apiRes.json()).key as string;

  const archive = makeTarGz({
    'Library/story.txt': 'hello from tar.gz',
    'Library/notes.docx': 'unsupported',
  });

  await page.goto('/');
  await page.locator('#keyinput').fill(key);
  await page.locator('#file-input').setInputFiles({
    name: 'books.tar.gz',
    mimeType: 'application/gzip',
    buffer: archive,
  });

  const dialog = page.locator('#zip-dialog');
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#zip-subtitle')).toContainText('books.tar.gz');
  await expect(page.locator('#zip-subtitle')).toContainText('1 ebook file found');
  await expect(page.locator('#zip-subtitle')).toContainText('1 unsupported file hidden');

  await page.locator('#zip-confirm').click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await expect(page.locator('#zone-file-name')).toHaveText('story.txt');

  await page.locator('#submit-btn').click();
  await expect(page.locator('.toast')).toContainText('story.txt', { timeout: 10_000 });
});

test('shows connected badge, active option count, and dynamic submit labels', async ({ page }) => {
  await page.route('/device/ABCD', (route) => route.fulfill({ json: { device: 'Kobo' } }));
  await page.route('/upload', (route) => {
    const isFile = (route.request().postData() ?? '').includes('name="file"');
    return route.fulfill({
      json: isFile
        ? {
            device: 'Kobo',
            filename: 'a.epub',
            conversionTool: 'Kepubify',
            url: null,
            metadataFailed: false,
          }
        : { url: 'https://example.com' },
    });
  });

  await page.goto('/');
  await expect(page.locator('#submit-btn')).toBeDisabled();
  await expect(page.locator('#submit-btn-label')).toHaveText('Upload and send');
  await expect(page.locator('#key-status')).toBeHidden();
  await expect(page.locator('#options-active-count')).toBeHidden();

  await page.locator('#keyinput').fill('ABCD');
  await expect(page.locator('#key-status')).toHaveText('Connected · Kobo');
  await expect(page.locator('#keyinput')).toHaveClass(/\bis-connected\b/);
  await expect(page.locator('#kepubify')).toBeChecked();
  await expect(page.locator('#options-active-count')).toHaveText('1 active');

  await page.locator('#urlinput').fill('https://example.com');
  await expect(page.locator('#submit-btn')).toBeEnabled();
  await expect(page.locator('#submit-btn-label')).toHaveText('Send link to Kobo');

  await page.locator('#urlinput').fill('');
  await page.locator('#file-input').setInputFiles({
    name: 'book.epub',
    mimeType: 'application/epub+zip',
    buffer: fakeEpub('book'),
  });
  await expect(page.locator('#submit-btn-label')).toHaveText('Send 1 file to Kobo');

  await page.locator('#file-input').setInputFiles({
    name: 'note.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hello'),
  });
  await expect(page.locator('#kepubify')).toBeDisabled();
  await expect(page.locator('#kepubify')).not.toBeChecked();
  await expect(page.locator('#options-active-count')).toBeHidden();

  await page.locator('#file-input').setInputFiles([
    { name: 'a.epub', mimeType: 'application/epub+zip', buffer: fakeEpub('a') },
    { name: 'b.epub', mimeType: 'application/epub+zip', buffer: fakeEpub('b') },
  ]);
  await expect(page.locator('#kepubify')).toBeEnabled();
  await expect(page.locator('#kepubify')).toBeChecked();
  await expect(page.locator('#options-active-count')).toHaveText('1 active');

  await page.locator('#urlinput').fill('https://example.com');
  await expect(page.locator('#submit-btn-label')).toHaveText('Send 2 files & link');

  await page.locator('#submit-btn').click();
  await expect(page.locator('.toast')).toContainText('2 files sent to Kobo, URL added');
  await expect(page.locator('#kepubify')).toBeChecked();
  await expect(page.locator('#options-active-count')).toHaveText('1 active');
});

test('keeps kepubify disabled while non-EPUB is selected, then checks it for EPUB or clear', async ({
  page,
}) => {
  await page.route('/device/KOBO', (route) => route.fulfill({ json: { device: 'Kobo' } }));

  await page.goto('/');
  await page.locator('#file-input').setInputFiles({
    name: 'doc.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4'),
  });
  await expect(page.locator('#kepubify')).toBeDisabled();
  await expect(page.locator('#kepubify')).not.toBeChecked();

  await page.locator('#keyinput').fill('KOBO');
  await expect(page.locator('#key-status')).toHaveText('Connected · Kobo');
  await expect(page.locator('#kepubify')).toBeDisabled();
  await expect(page.locator('#kepubify')).not.toBeChecked();

  await page.locator('#file-input').setInputFiles({
    name: 'book.epub',
    mimeType: 'application/epub+zip',
    buffer: fakeEpub('book'),
  });
  await expect(page.locator('#kepubify')).toBeEnabled();
  await expect(page.locator('#kepubify')).toBeChecked();

  await page.locator('#file-input').setInputFiles({
    name: 'doc.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4'),
  });
  await expect(page.locator('#kepubify')).toBeDisabled();

  await page.locator('#zone-clear-btn').click();
  await expect(page.locator('#kepubify')).toBeEnabled();
  await expect(page.locator('#kepubify')).toBeChecked();
});

test('extracts 4-character key when pasting a URL or labeled key into keyinput', async ({
  page,
}) => {
  await page.route('/device/ABCD', (route) => route.fulfill({ json: { device: 'Kobo' } }));
  await page.route('/device/WXYZ', (route) => route.fulfill({ json: { device: 'Kindle' } }));

  await page.goto('/');
  await page.locator('#keyinput').evaluate((el, text) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, cancelable: true }));
  }, 'http://localhost:3001/?key=abcd');

  await expect(page.locator('#keyinput')).toHaveValue('ABCD');
  await expect(page.locator('#key-status')).toHaveText('Connected · Kobo');

  await page.locator('#keyinput').evaluate((el, text) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, cancelable: true }));
  }, 'Key: wxyz');

  await expect(page.locator('#keyinput')).toHaveValue('WXYZ');
  await expect(page.locator('#key-status')).toHaveText('Connected · Kindle');
});

test('does not scroll the background page while the BalkanDownload dialog is open', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 600 });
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
        query: 'author',
        section: 'all',
        total: 30,
        topicCount: 42,
        syncing: false,
        lastSyncedAt: Date.now(),
        lastError: null,
        results: Array.from({ length: 30 }, (_, i) => ({
          topicId: i + 1,
          title: `Author ${i + 1}`,
          section: 'domace',
          forumId: 35,
          forumLabel: 'Domaće',
          url: `https://www.balkandownload.org/topic/${i + 1}-author/`,
        })),
      },
    })
  );

  await page.goto('/');
  await page.evaluate(() => window.scrollTo(0, 120));
  await page.locator('#bd-launcher-input').fill('author');
  await page.locator('#bd-launcher-form button[type="submit"]').click();
  await expect(page.locator('#bd-dialog')).toBeVisible();
  await expect(page.locator('#bd-topic-list .bd-topic-item')).toHaveCount(30);
  await expect(page.locator('html')).toHaveClass(/\bdialog-scroll-lock\b/);
  await expect(page.locator('body')).toHaveClass(/\bdialog-scroll-lock\b/);

  await page.mouse.move(10, 10);
  await page.mouse.wheel(0, 500);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

  const touchBlocked = await page.evaluate(() => {
    const check = (selector: string, dy: number) => {
      const el = document.querySelector(selector)!;
      const rect = el.getBoundingClientRect();
      const x = selector === '#bd-dialog' ? 5 : rect.left + rect.width / 2;
      const y = selector === '#bd-dialog' ? 5 : rect.top + rect.height / 2;
      const t1 = new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
      el.dispatchEvent(
        new TouchEvent('touchstart', {
          touches: [t1],
          targetTouches: [t1],
          changedTouches: [t1],
          bubbles: true,
          cancelable: true,
        })
      );
      const t2 = new Touch({ identifier: 1, target: el, clientX: x, clientY: y + dy });
      const ev = new TouchEvent('touchmove', {
        touches: [t2],
        targetTouches: [t2],
        changedTouches: [t2],
        bubbles: true,
        cancelable: true,
      });
      el.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    return {
      backdrop: check('#bd-dialog', -50),
      header: check('.bd-dialog-header', 50),
      listTopDown: check('#bd-topic-list', 50),
      listTopUp: check('#bd-topic-list', -50),
    };
  });
  expect(touchBlocked).toEqual({
    backdrop: true,
    header: true,
    listTopDown: true,
    listTopUp: false,
  });

  await page.locator('#bd-close').click();
  await expect(page.locator('#bd-dialog')).toBeHidden();
  await expect(page.locator('body')).not.toHaveClass(/\bdialog-scroll-lock\b/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(120);
});

test('sender sees a receipt after a full download, even after refreshing the page', async ({
  page,
}) => {
  const result = await page.request.post('/generate', {
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  });
  const { key } = await result.json();
  await page.goto(`/?key=${key}`);
  await page
    .locator('#file-input')
    .setInputFiles({ name: 'delivery.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await page.locator('#submit-btn').click();
  await expect(page.locator('.delivery-status')).toHaveText('Waiting for download');
  const url = `/delivery.txt?key=${key}`;
  await page.request.head(url);
  await page.request.get(url, { headers: { Range: 'bytes=0-1' } });
  const check = page.waitForResponse('**/delivery');
  await page.reload();
  await check;
  await page.locator('#history summary').click();
  await expect(page.locator('.delivery-status')).toHaveText('Waiting for download');
  await page.request.get(url);
  await expect(page.locator('.delivery-status')).toHaveText('Download complete', { timeout: 9000 });
  await page.reload();
  await expect(page.locator('.delivery-status')).toHaveText('Download complete');
});
