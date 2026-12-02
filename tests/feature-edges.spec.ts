import { expect, test } from '@playwright/test';

for (const fixture of ['cabinets', 'cabinets-mm'])
  test(`coplanar panel seams are continuous and occluded at high resolution: ${fixture}`, async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(120000);
    const context = await browser.newContext({
      viewport: { width: 1800, height: 1050 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.goto(baseURL!);
      await page
        .getByLabel('Choose model (.3dm or .3ds)')
        .setInputFiles(`tests/generated/${fixture}.3dm`);
      await expect(page.getByRole('heading', { name: fixture, exact: true })).toBeVisible();
      for (const mode of ['Colors', 'Materials', 'Clay']) {
        await page.getByRole('button', { name: mode, exact: true }).click();
        await page.getByRole('button', { name: /Cabinet front/ }).click();
        for (let zoom = 0; zoom < 2; zoom++) {
          if (zoom) await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
          const screenshot = await page.getByTestId('model-canvas').screenshot({
            path: `artifacts/${process.env.RHINO_SCREENSHOT_PREFIX ?? ''}${fixture}-${mode}-${zoom}.png`,
          });
          const coverage = await page.evaluate(
            async ({ image, zoom }) => {
              const bitmap = await createImageBitmap(
                new Blob([Uint8Array.from(atob(image), (v) => v.charCodeAt(0))], {
                  type: 'image/png',
                }),
              );
              const canvas = document.createElement('canvas');
              canvas.width = bitmap.width;
              canvas.height = bitmap.height;
              const ctx = canvas.getContext('2d')!;
              ctx.drawImage(bitmap, 0, 0);
              bitmap.close();
              const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const lum = (x: number, y: number) => {
                const i = (Math.round(y) * width + Math.round(x)) * 4;
                return data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
              };
              const pixelsPerUnit = (height / 2.5) * Math.pow(1.25, zoom),
                y = height / 2;
              let expected = 0,
                found = 0,
                occluded = 0;
              for (let u = -1.35; u < 1.35; u += 0.006) {
                if (
                  Math.abs(Math.abs(u) - 0.5) < 0.06 ||
                  (Math.abs(u) > 0.16 && Math.abs(u) < 0.35)
                )
                  continue;
                const x = width / 2 + u * pixelsPerUnit;
                const face = (lum(x, y - 10) + lum(x, y + 10)) / 2;
                const contrast = Math.max(
                  ...[-2, -1, 0, 1, 2].map((d) => Math.abs(lum(x, y + d) - face)),
                );
                if (Math.abs(u) < 0.16) {
                  if (contrast > 10) occluded++;
                } else {
                  expected++;
                  if (contrast > 10) found++;
                }
              }
              return { ratio: found / expected, occluded };
            },
            { image: screenshot.toString('base64'), zoom },
          );
          expect(coverage.ratio, JSON.stringify({ fixture, mode, zoom, coverage })).toBeGreaterThan(
            0.95,
          );
          expect(coverage.occluded, JSON.stringify({ fixture, mode, zoom, coverage })).toBeLessThan(
            3,
          );
        }
      }
      await page.getByRole('button', { name: /Cabinet oblique/ }).click();
      await page
        .getByTestId('model-canvas')
        .screenshot({ path: `artifacts/${fixture}-oblique.png` });
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
