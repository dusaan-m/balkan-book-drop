import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';
import JSZip from 'jszip';

test('edits a copy of an EPUB before sending and preserves its chapters', async ({ page }) => {
  const key = (
    await (
      await page.request.post('/generate', { headers: { 'X-Requested-With': 'XMLHttpRequest' } })
    ).json()
  ).key;
  const buffer = await new JSZip()
    .file('mimetype', 'application/epub+zip', { compression: 'STORE' })
    .file(
      'META-INF/container.xml',
      '<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>'
    )
    .file(
      'OPS/book.opf',
      '<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Old &amp; New</dc:title><dc:creator>Author</dc:creator><dc:creator>Co-author</dc:creator></metadata></package>'
    )
    .file('OPS/one.xhtml', 'Chapter one')
    .generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto(`/?key=${key}`);
  await page
    .locator('#file-input')
    .setInputFiles({ name: 'book.epub', mimeType: 'application/epub+zip', buffer });
  await page.locator('#fetchmetadata').check();
  await page.getByRole('button', { name: 'Edit metadata' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Title')).toHaveValue('Old & New');
  const fields = dialog.locator('#metadata-fields');
  expect(await fields.evaluate((el) => el.scrollHeight > el.clientHeight)).toBeTruthy();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await dialog.getByLabel('Title').fill('Čitanje & <writing>');
  await dialog.getByLabel('Language code').fill('sr');
  await dialog.getByText('Save changes').click();
  await expect(dialog).toBeHidden();
  await page.getByText('Metadata edited').click();
  await expect(dialog.getByLabel('Language code')).toHaveValue('sr');
  await dialog.getByLabel('Title').fill('Discard me');
  await dialog.getByText('Cancel').click();
  const response = page.waitForResponse('**/upload');
  await page.locator('#submit-btn').click();
  const sent = await response;
  expect(sent.ok()).toBeTruthy();
  expect(
    sent.request().postDataBuffer()?.includes(Buffer.from('name="fetchmetadata"'))
  ).toBeFalsy();
  const data = await (await page.request.get(`/book.epub?key=${key}`)).body();
  expect(data.readUInt16LE(8)).toBe(0);
  const zip = await JSZip.loadAsync(data);
  expect(await zip.file('OPS/one.xhtml')?.async('string')).toBe('Chapter one');
  const opf = await zip.file('OPS/book.opf')!.async('string');
  expect(opf).toContain('Čitanje &amp; &lt;writing&gt;');
  expect(opf).toContain('Co-author');
  expect(opf).toContain('>sr<');
});

test('an unreadable EPUB can still be sent without edits', async ({ page }) => {
  await page.goto('/');
  const buffer = await new JSZip()
    .file('mimetype', 'application/epub+zip')
    .generateAsync({ type: 'nodebuffer' });
  await page
    .locator('#file-input')
    .setInputFiles({ name: 'broken.epub', mimeType: 'application/epub+zip', buffer });
  await page.getByText('Edit metadata').click();
  await expect(page.getByText(/Could not read this EPUB/)).toBeVisible();
  await page.getByText('Cancel', { exact: true }).filter({ visible: true }).click();
  await expect(page.locator('#zone-file-name')).toHaveText('broken.epub');
});
