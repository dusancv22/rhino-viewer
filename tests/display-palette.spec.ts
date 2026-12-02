import { expect, test } from '@playwright/test';

test('Colors shades muted layer RGB without exposure boost or a warm tint', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && /shader|webgl/i.test(message.text()))
      errors.push(message.text());
  });
  await page.goto('/');
  await page
    .getByLabel('Choose model (.3dm or .3ds)')
    .setInputFiles('tests/generated/display-palette.3dm');
  await expect(page.getByRole('heading', { name: 'display-palette', exact: true })).toBeVisible();
  const canvas = page.getByTestId('model-canvas');
  async function sample(label: string) {
    const png = await canvas.screenshot({
      path: `artifacts/${process.env.RHINO_SCREENSHOT_PREFIX ?? ''}palette-${label}.png`,
    });
    return page.evaluate(async (image) => {
      const bitmap = await createImageBitmap(
        new Blob([Uint8Array.from(atob(image), (v) => v.charCodeAt(0))], { type: 'image/png' }),
      );
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return [-3, -1, 1, 3].map((x) => {
        const pixels = ctx.getImageData(
          Math.round(canvas.width / 2 + (x * canvas.height) / 6) - 2,
          Math.round(canvas.height / 2) - 2,
          5,
          5,
        ).data;
        return [0, 1, 2].map((channel) => {
          let sum = 0;
          for (let i = channel; i < pixels.length; i += 4) sum += pixels[i];
          return sum / 25;
        });
      });
    }, png.toString('base64'));
  }
  const source = [
    [146, 108, 92],
    [155, 142, 138],
    [128, 128, 128],
    [35, 150, 180],
  ];
  const linear = (byte: number) => {
    const x = byte / 255;
    return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  const samples: number[][][] = [];
  for (const view of ['Palette top', 'Palette front']) {
    await page.getByRole('button', { name: new RegExp(view) }).click();
    const shaded = await sample(view);
    samples.push(shaded);
    for (let i = 0; i < source.length; i++) {
      const ratios = shaded[i].map((value, channel) => linear(value) / linear(source[i][channel]));
      const detail = JSON.stringify({ view, source: source[i], rendered: shaded[i], ratios });
      // Neutral diffuse lighting multiplies all linear RGB channels equally.
      // This catches tinting and filmic curves even when the hue is recognizable.
      expect(Math.max(...ratios) - Math.min(...ratios), detail).toBeLessThan(0.035);
      expect(Math.max(...ratios), detail).toBeLessThanOrEqual(1.02);
      expect(Math.min(...ratios), detail).toBeGreaterThan(0.2);
    }
    expect(Math.max(...shaded[2]) - Math.min(...shaded[2])).toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: 'Depth shading and edges', exact: true }).click();
    const plain = await sample(`${view}-plain`);
    for (let i = 0; i < 4; i++)
      for (let c = 0; c < 3; c++)
        expect(Math.abs(plain[i][c] - shaded[i][c])).toBeLessThanOrEqual(3);
    await page.getByRole('button', { name: 'Depth shading and edges', exact: true }).click();
    for (const mode of ['Materials', 'Clay', 'Colors'])
      await page.getByRole('button', { name: mode, exact: true }).click();
    expect(await sample(`${view}-restored`)).toEqual(shaded);
  }
  // Keep a useful light/dark distinction between horizontal and vertical faces.
  expect(samples[0][2][0] - samples[1][2][0]).toBeGreaterThan(15);
  expect(errors).toEqual([]);
});
