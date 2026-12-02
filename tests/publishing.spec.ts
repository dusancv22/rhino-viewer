import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import pg from 'pg';
import { hashPassword } from '../server/passwords';
import { LocalStorage } from '../server/storage';

const env = await readFile('.env', 'utf8').then(parseEnv, () => ({}) as Record<string, string>);
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? env.DATABASE_URL });
const ownerId = randomUUID(),
  email = `test-${ownerId}@example.test`,
  password = `test-only-${randomUUID()}`;
test.beforeAll(async () => {
  await pool.query('INSERT INTO owners(id,email,password_hash) VALUES($1,$2,$3)', [
    ownerId,
    email,
    await hashPassword(password),
  ]);
});
test.afterAll(async () => {
  const assets = (
    await pool.query(
      'SELECT a.storage_key FROM assets a JOIN revisions r ON r.id=a.revision_id JOIN projects p ON p.id=r.project_id WHERE p.owner_id=$1',
      [ownerId],
    )
  ).rows;
  await pool.query(
    'DELETE FROM share_links WHERE revision_id IN (SELECT r.id FROM revisions r JOIN projects p ON p.id=r.project_id WHERE p.owner_id=$1)',
    [ownerId],
  );
  await pool.query(
    'DELETE FROM revisions WHERE project_id IN (SELECT id FROM projects WHERE owner_id=$1)',
    [ownerId],
  );
  await pool.query('DELETE FROM projects WHERE owner_id=$1', [ownerId]);
  await pool.query("DELETE FROM sessions WHERE data->>'ownerId'=$1", [ownerId]);
  await pool.query('DELETE FROM owners WHERE id=$1', [ownerId]);
  const storage = new LocalStorage(process.env.STORAGE_PATH ?? env.STORAGE_PATH ?? 'data/assets');
  for (const asset of assets) await storage.remove(asset.storage_key);
  await pool.end();
});
test('publish selected Rhino content, reopen a durable project, and use/revoke its link in a fresh browser', async ({
  page,
  browser,
}) => {
  test.setTimeout(90000);
  page.setDefaultTimeout(15000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByLabel('Choose model (.3dm or .3ds)')).toBeAttached({ timeout: 10000 });
  await page
    .getByLabel('Choose model (.3dm or .3ds)')
    .setInputFiles('tests/generated/compatibility.3dm');
  await expect(page.getByRole('heading', { name: 'compatibility', exact: true })).toBeVisible();
  await page.getByLabel('Choose renderings').setInputFiles('tests/generated/rendering.png');
  await page.getByRole('button', { name: 'Open rendering rendering', exact: true }).click();
  await page.getByRole('combobox').selectOption('rhino-view-0');
  await page.getByRole('button', { name: 'Close rendering', exact: true }).click();
  await page.getByRole('button', { name: 'Publish proposal', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Make it a proposal.' });
  await dialog.getByLabel('Proposal title').fill('Client proposal test');
  await dialog
    .getByLabel('Description', { exact: true })
    .fill('A saved model with selected geometry.');
  await dialog.getByLabel('Roof', { exact: true }).uncheck();
  await dialog.getByLabel('View name 1').fill('Welcome');
  await dialog.getByLabel('Include view Interior perspective').uncheck();
  await dialog.getByLabel('Starting view', { exact: true }).selectOption({ label: 'Plan view' });
  const notices = dialog.getByRole('checkbox', {
    name: "I've reviewed the import notices and the model",
  });
  if (await notices.count()) await notices.check();
  await dialog.getByRole('button', { name: 'Preview proposal', exact: true }).click();
  const review = page.getByRole('dialog', { name: 'Review your proposal.' });
  await expect(review.getByTestId('model-canvas')).toBeVisible();
  await expect(review.getByRole('button', { name: /Welcome PERSPECTIVE/ })).toBeVisible();
  await review.getByRole('tab', { name: /Layers/ }).click();
  await expect(review.getByRole('button', { name: 'Hide Roof', exact: true })).toHaveCount(0);
  await review.getByRole('button', { name: 'Publish and create link', exact: true }).click();
  const linkField = page.getByLabel('Proposal share link');
  await expect(linkField).toBeVisible();
  const link = await linkField.inputValue();
  const recipient = await browser.newContext({ viewport: { width: 1440, height: 1000 } }),
    guest = await recipient.newPage();
  const requests: string[] = [];
  guest.on('request', (request) => requests.push(request.url()));
  guest.on('pageerror', (e) => errors.push(e.message));
  await guest.goto(link);
  await expect(
    guest.getByRole('heading', { name: 'Client proposal test', exact: true }),
  ).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Publish proposal', exact: true })).toHaveCount(0);
  await expect(guest.getByRole('button', { name: 'Open model', exact: true })).toHaveCount(0);
  await expect(guest.getByRole('button', { name: /Welcome PERSPECTIVE/ })).toBeVisible();
  await expect(guest.getByRole('button', { name: /Interior perspective PERSPECTIVE/ })).toHaveCount(
    0,
  );
  await expect(
    guest.getByRole('button', { name: 'Open rendering rendering', exact: true }),
  ).toBeVisible();
  await guest.getByRole('button', { name: 'Open rendering rendering', exact: true }).click();
  await guest.getByRole('button', { name: 'Explore this view', exact: true }).click();
  await expect(guest.getByRole('heading', { name: 'Welcome', exact: true })).toBeVisible();
  await guest.getByRole('button', { name: /Welcome PERSPECTIVE/ }).click();
  await guest.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await guest.getByRole('button', { name: 'Reset view', exact: true }).click();
  await guest.getByRole('tab', { name: /Layers/ }).click();
  await expect(guest.getByRole('button', { name: 'Hide Roof', exact: true })).toHaveCount(0);
  expect(requests.some((url) => url.includes('rhino-metadata') || url.includes('/rhino/'))).toBe(
    false,
  );
  const assetUrl = requests.find((url) => url.includes('/api/shared/assets/'))!;
  expect((await recipient.request.get(assetUrl)).status()).toBe(404);
  expect((await recipient.request.get(new URL('/api/projects', link).href)).status()).toBe(401);
  await guest.screenshot({ path: 'artifacts/shared-proposal.png', fullPage: true });
  await page.goto('/projects');
  await page.getByRole('button', { name: /Client proposal test/ }).click();
  await expect(page.getByText('Revision 1', { exact: true })).toBeVisible();
  const ownerRevisionUrl = await page
    .getByRole('link', { name: 'Open revision' })
    .getAttribute('href');
  await page.reload();
  await page.getByRole('button', { name: /Client proposal test/ }).click();
  await page.getByRole('button', { name: 'Revoke link', exact: true }).click();
  await expect(page.getByText('Revoked', { exact: true })).toBeVisible();
  await guest.reload();
  await expect(guest.getByRole('heading', { name: 'Proposal unavailable' })).toBeVisible();
  await page.goto(ownerRevisionUrl!);
  await expect(
    page.getByRole('heading', { name: 'Client proposal test', exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
  await recipient.close();
});

test('exported preview retains display colors, original render materials, and coplanar linework', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(90000);
  page.setDefaultTimeout(15000);
  const login = await page.request.post('/api/auth/login', {
    headers: { origin: baseURL!, 'x-rhino-request': '1' },
    data: { email, password },
  });
  expect(login.status()).toBe(200);
  for (const fixture of ['display-colors', 'linework-mm']) {
    await page.goto('/');
    await page
      .getByLabel('Choose model (.3dm or .3ds)')
      .setInputFiles(`tests/generated/${fixture}.3dm`);
    await expect(page.getByRole('heading', { name: fixture, exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Publish proposal', exact: true }).click();
    const setup = page.getByRole('dialog', { name: 'Make it a proposal.' });
    const notices = setup.getByRole('checkbox', {
      name: "I've reviewed the import notices and the model",
    });
    if (await notices.count()) await notices.check();
    await setup.getByRole('button', { name: 'Preview proposal', exact: true }).click();
    const preview = page.getByRole('dialog', { name: 'Review your proposal.' });
    await expect(preview.getByTestId('model-canvas')).toBeVisible();
    for (const mode of ['Colors', 'Materials']) {
      await preview.getByRole('button', { name: mode, exact: true }).click();
      const png = await preview
        .getByTestId('model-canvas')
        .screenshot({ path: `artifacts/published-${fixture}-${mode}.png` });
      const hues = await page.evaluate(async (base64) => {
        const bitmap = await createImageBitmap(
          new Blob([Uint8Array.from(atob(base64), (v) => v.charCodeAt(0))], { type: 'image/png' }),
        );
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height),
          hues = { cyan: 0, gold: 0, red: 0 };
        for (let i = 0; i < data.length; i += 4) {
          const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
          if (g > r * 1.3 && b > r * 1.3 && g > 40) hues.cyan++;
          if (r > g * 1.2 && g > b * 1.3 && r > 40) hues.gold++;
          if (r - g > 20 && r - b > 20) hues.red++;
        }
        return hues;
      }, png.toString('base64'));
      if (fixture === 'display-colors' && mode === 'Colors') {
        expect(hues.cyan).toBeGreaterThan(200);
        expect(hues.gold).toBeGreaterThan(200);
      } else expect(hues.red).toBeGreaterThan(200);
    }
  }
});
