import { expect, test } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

for (const fixture of ['linework', 'linework-mm'])
  test(`coplanar lines stay visible through zoom and solid objects still occlude them: ${fixture}`, async ({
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
    await expect(page.getByRole('heading', { name: fixture, exact: true })).toBeVisible();
    await mkdir('artifacts', { recursive: true });
    const canvas = page.getByTestId('model-canvas');
    const cases = [
      { view: 'Drawing overview', mode: 'Colors', zoom: 0, depth: true },
      { view: 'Drawing overview', mode: 'Colors', zoom: 2, depth: true },
      { view: 'Grazing view', mode: 'Materials', zoom: 1, depth: false },
      { view: 'Drawing plan', mode: 'Clay', zoom: 1, depth: true },
    ];
    for (const [index, scenario] of cases.entries()) {
      await page.getByRole('tab', { name: /Saved views/ }).click();
      await page.getByRole('button', { name: new RegExp(scenario.view) }).click();
      await page.getByRole('button', { name: scenario.mode, exact: true }).click();
      for (let step = 0; step < scenario.zoom; step++)
        await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
      const depth = page.getByRole('button', { name: 'Depth shading and edges', exact: true });
      if ((await depth.getAttribute('aria-pressed')) !== String(scenario.depth))
        await depth.click();
      const solid = await canvas.screenshot({ path: `artifacts/${fixture}-${index}-floor.png` });
      await page.getByRole('tab', { name: /Layers/ }).click();
      await page.getByRole('button', { name: 'Hide Floor', exact: true }).click();
      const reference = await canvas.screenshot({
        path: `artifacts/${fixture}-${index}-no-floor.png`,
      });
      await page.getByRole('button', { name: 'Hide Furniture', exact: true }).click();
      const unobstructed = await canvas.screenshot();
      await page.getByRole('button', { name: 'Show Furniture', exact: true }).click();
      const result = await page.evaluate(
        async ({ solid, reference, unobstructed }) => {
          async function pixels(base64: string) {
            const bytes = Uint8Array.from(atob(base64), (v) => v.charCodeAt(0));
            const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
            const canvas = document.createElement('canvas');
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            const ctx = canvas.getContext('2d')!;
            ctx.drawImage(bitmap, 0, 0);
            bitmap.close();
            return ctx.getImageData(0, 0, canvas.width, canvas.height);
          }
          const [a, b, c] = await Promise.all([
            pixels(solid),
            pixels(reference),
            pixels(unobstructed),
          ]);
          // Native one-pixel lines blend with the pale background after AA.
          // Detect their chroma, including the resulting lighter edge pixels.
          const red = (data: Uint8ClampedArray, i: number) =>
            data[i] - data[i + 1] > 20 && data[i] - data[i + 2] > 20;
          const isBlue = (data: Uint8ClampedArray, i: number) =>
            data[i + 2] - data[i] > 20 && data[i + 2] - data[i + 1] > 20;
          let expected = 0;
          let visible = 0;
          let blue = 0;
          let expectedBlue = 0;
          // Avoid the heading and floating toolbars over the canvas.
          for (let y = 165; y < a.height - 85; y++)
            for (let x = 20; x < a.width - 100; x++) {
              const i = (y * a.width + x) * 4;
              if (isBlue(a.data, i)) blue++;
              if (isBlue(c.data, i)) expectedBlue++;
              if (red(b.data, i)) {
                expected++;
                if (red(a.data, i)) visible++;
              }
            }
          return { expected, coverage: visible / Math.max(expected, 1), blue, expectedBlue };
        },
        {
          solid: solid.toString('base64'),
          reference: reference.toString('base64'),
          unobstructed: unobstructed.toString('base64'),
        },
      );
      expect(result.expected, JSON.stringify(scenario)).toBeGreaterThan(150);
      expect(result.coverage, JSON.stringify(scenario)).toBeGreaterThan(0.9);
      expect(result.expectedBlue, JSON.stringify(scenario)).toBeGreaterThan(10);
      expect(result.blue, JSON.stringify(scenario)).toBeLessThan(5);
      await page.getByRole('button', { name: 'Show Floor', exact: true }).click();
    }
    expect(errors).toEqual([]);
  });
