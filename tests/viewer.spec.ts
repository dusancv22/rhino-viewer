import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

test('Colors preserves Rhino layer/object colors and Materials restores the assigned render material', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page
    .getByLabel('Choose model (.3dm or .3ds)')
    .setInputFiles('tests/generated/display-colors.3dm');
  await expect(page.getByRole('heading', { name: 'display-colors', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Colors', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const canvas = page.getByTestId('model-canvas');
  await mkdir('artifacts', { recursive: true });
  async function countHues(name: string) {
    const png = await canvas.screenshot({ path: `artifacts/display-${name}.png` });
    return page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (value) => value.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      const { data } = ctx.getImageData(20, 170, canvas.width - 120, canvas.height - 270);
      const hues = { cyan: 0, gold: 0, red: 0 };
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
        if (g > r * 1.3 && b > r * 1.3 && g > 40) hues.cyan++;
        if (r > g * 1.2 && g > b * 1.3 && r > 40) hues.gold++;
        if (r > g * 1.6 && r > b * 1.6 && r > 40) hues.red++;
      }
      return hues;
    }, png.toString('base64'));
  }
  const colors = await countHues('colors');
  expect(colors.cyan).toBeGreaterThan(500);
  expect(colors.gold).toBeGreaterThan(500);
  await page.getByRole('button', { name: 'Materials', exact: true }).click();
  const materials = await countHues('materials');
  expect(materials.red).toBeGreaterThan(1000);
  expect(materials.cyan).toBeLessThan(colors.cyan * 0.1);
  await page.getByRole('button', { name: 'Clay', exact: true }).click();
  const clay = await countHues('clay');
  expect(clay.cyan + clay.gold + clay.red).toBeLessThan(100);
  await page.getByRole('button', { name: 'Colors', exact: true }).click();
  const restored = await countHues('restored-colors');
  expect(restored.cyan).toBeGreaterThan(colors.cyan * 0.9);
  expect(restored.gold).toBeGreaterThan(colors.gold * 0.9);
  await page.getByRole('tab', { name: /Layers/ }).click();
  await page.getByRole('button', { name: 'Hide Glass', exact: true }).click();
  const hidden = await countHues('hidden-layer');
  expect(hidden.cyan + hidden.gold).toBeLessThan(100);
  await page.getByRole('button', { name: 'Show Glass', exact: true }).click();
  await page.getByRole('button', { name: 'Materials', exact: true }).click();
  expect((await countHues('restored-materials')).red).toBeGreaterThan(1000);
  expect(errors).toEqual([]);
});

for (const fixture of ['compatibility', 'compatibility-mm'])
  test(`depth shading defines room junctions across modes and camera types: ${fixture}`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.goto('/');
    await page
      .getByLabel('Choose model (.3dm or .3ds)')
      .setInputFiles(`tests/generated/${fixture}.3dm`);
    await expect(page.getByRole('heading', { name: fixture, exact: true })).toBeVisible({
      timeout: 45_000,
    });
    await page.getByRole('tab', { name: /Layers/ }).click();
    await page.getByRole('button', { name: 'Hide Roof', exact: true }).click();
    const depth = page.getByRole('button', { name: 'Depth shading and edges', exact: true });
    const canvas = page.getByTestId('model-canvas');
    await expect(depth).toHaveAttribute('aria-pressed', 'true');
    await mkdir('artifacts', { recursive: true });
    for (const mode of ['Materials', 'Clay']) {
      await page.getByRole('button', { name: mode, exact: true }).click();
      const shaded = await canvas.screenshot({
        path: `artifacts/${fixture}-${mode.toLowerCase()}-shaded.png`,
      });
      await depth.click();
      const plain = await canvas.screenshot({
        path: `artifacts/${fixture}-${mode.toLowerCase()}-plain.png`,
      });
      // Compare just the WebGL canvas, excluding the toggle itself. Contact shading
      // should darken a localized part of the model, without darkening the whole scene.
      const difference = await page.evaluate(
        async ({ shaded, plain }) => {
          async function pixels(base64: string) {
            const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
            const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
            const canvas = document.createElement('canvas');
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            const context = canvas.getContext('2d')!;
            context.drawImage(bitmap, 0, 0);
            bitmap.close();
            // Exclude the heading and toolbars that overlap the canvas.
            return context.getImageData(20, 170, canvas.width - 120, canvas.height - 270).data;
          }
          const [a, b] = await Promise.all([pixels(shaded), pixels(plain)]);
          let darkened = 0;
          let unchanged = 0;
          for (let i = 0; i < a.length; i += 4) {
            const delta = (b[i] + b[i + 1] + b[i + 2] - a[i] - a[i + 1] - a[i + 2]) / 3;
            if (delta > 8) darkened++;
            if (Math.abs(delta) < 3) unchanged++;
          }
          return { darkened, unchangedFraction: unchanged / (a.length / 4) };
        },
        { shaded: shaded.toString('base64'), plain: plain.toString('base64') },
      );
      expect(difference.darkened).toBeGreaterThan(500);
      expect(difference.unchangedFraction).toBeGreaterThan(0.65);
      await depth.click();
    }
    await page.getByRole('button', { name: 'Wireframe', exact: true }).click();
    await expect(depth).toBeDisabled();
    await expect(depth).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: 'Materials', exact: true }).click();
    await expect(depth).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('tab', { name: /Saved views/ }).click();
    for (const name of ['Plan view', 'Interior perspective', 'Exterior perspective']) {
      await page.getByRole('button', { name: new RegExp(name) }).click();
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
      await canvas.screenshot({
        path: `artifacts/${fixture}-shading-${name.replaceAll(' ', '-').toLowerCase()}.png`,
      });
    }
    const bounds = (await canvas.boundingBox())!;
    await page.mouse.move(bounds.x + bounds.width * 0.5, bounds.y + bounds.height * 0.5);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(bounds.x + bounds.width * 0.65, bounds.y + bounds.height * 0.55, {
      steps: 12,
    });
    await page.mouse.up({ button: 'right' });
    await canvas.screenshot({ path: `artifacts/${fixture}-shading-rotated.png` });
    await page.setViewportSize({ width: 900, height: 700 });
    await canvas.screenshot({ path: `artifacts/${fixture}-shading-resized.png` });
    expect(errors).toEqual([]);
  });

test('example model, views, visibility, display controls, and local gallery', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Courtyard House', exact: true })).toBeVisible();
  await expect(page.locator('.view-preview img')).toHaveCount(3);
  await page.getByRole('button', { name: /From the courtyard/ }).click();
  await expect(
    page.getByRole('heading', { name: 'From the courtyard', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Room to discover.' })).toBeVisible();
  await page.getByRole('tab', { name: /Layers/ }).click();
  await page.getByRole('button', { name: 'Hide Roof', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Show Roof', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.locator('.workspace-footer')).toContainText('4 of 5 layers');
  await page.getByRole('button', { name: 'Show all', exact: true }).click();
  await page.getByRole('button', { name: 'Clay', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Clay', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Materials', exact: true }).click();
  await page.getByRole('tab', { name: /Saved views/ }).click();
  await mkdir('artifacts', { recursive: true });
  await page.screenshot({ path: 'artifacts/viewer-desktop.png' });
  await page.getByLabel('Choose renderings').setInputFiles('tests/generated/rendering.png');
  await page.getByRole('button', { name: 'Open rendering rendering', exact: true }).click();
  await page.getByRole('combobox').selectOption('courtyard');
  await page.getByRole('button', { name: 'Explore this view' }).click();
  await expect(
    page.getByRole('heading', { name: 'From the courtyard', exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test('reads a real generated 3DM, its layers and perspective/orthographic views, locally', async ({
  page,
}) => {
  const requests: string[] = [];
  const errors: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page
    .getByLabel('Choose model (.3dm or .3ds)')
    .setInputFiles('tests/generated/compatibility.3dm');
  await expect(page.getByRole('heading', { name: 'compatibility', exact: true })).toBeVisible({
    timeout: 45_000,
  });
  await expect(page.locator('.view-preview img')).toHaveCount(3);
  await page.getByRole('button', { name: /Exterior perspective/ }).click();
  await expect(page.getByRole('heading', { name: 'Exterior perspective' })).toBeVisible();
  await page.getByRole('button', { name: /Plan view/ }).click();
  await expect(page.getByRole('heading', { name: 'Plan view' })).toBeVisible();
  await page.getByRole('button', { name: /Interior perspective/ }).click();
  await expect(page.getByRole('heading', { name: 'Interior perspective' })).toBeVisible();
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.getByRole('tab', { name: /Layers/ }).click();
  await page.getByRole('button', { name: 'Hide Architecture', exact: true }).click();
  await expect(page.locator('.workspace-footer')).toContainText('0 of 2 layers');
  await page.getByRole('button', { name: 'Show all', exact: true }).click();
  await expect(page.locator('.units-label')).toContainText('Meters');
  await page.getByRole('button', { name: 'Ready to explore' }).click();
  await expect(page.getByRole('heading', { name: 'Model import report' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download report' }).click();
  expect((await download).suggestedFilename()).toBe('compatibility-import-report.json');
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await mkdir('artifacts', { recursive: true });
  await page.screenshot({ path: 'artifacts/viewer-rhino.png' });
  expect(
    requests.filter((url) => /^https?:/.test(url) && !url.startsWith('http://127.0.0.1:5188')),
  ).toEqual([]);
  expect(errors).toEqual([]);
});

test('reports missing render meshes and preserves the last model after invalid input', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .getByLabel('Choose model (.3dm or .3ds)')
    .setInputFiles('tests/generated/missing-mesh.3dm');
  await expect(page.getByRole('heading', { name: 'missing-mesh', exact: true })).toBeVisible({
    timeout: 45_000,
  });
  await page.getByRole('button', { name: /import notices/ }).click();
  await expect(page.locator('.warning-list')).toContainText(/mesh|missing/i);
  await page.keyboard.press('Escape');
  await page.getByLabel('Choose model (.3dm or .3ds)').setInputFiles('tests/generated/invalid.3dm');
  await expect(page.getByRole('alert')).toContainText('not a valid Rhino model');
  await expect(page.getByRole('heading', { name: 'missing-mesh', exact: true })).toBeVisible();
});

test('mobile workspace fits the screen and its panels can be opened and closed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.view-preview img')).toHaveCount(3);
  await expect(page.getByRole('complementary', { name: 'Model details' })).not.toBeVisible();
  await page.getByRole('button', { name: 'Show model panel' }).click();
  await expect(page.getByRole('complementary', { name: 'Model details' })).toBeVisible();
  await page.getByRole('button', { name: /From the courtyard/ }).click();
  await page.getByRole('button', { name: 'Hide model panel' }).click();
  await expect(
    page.getByRole('heading', { name: 'From the courtyard', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await mkdir('artifacts', { recursive: true });
  await page.screenshot({ path: 'artifacts/viewer-mobile.png' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
