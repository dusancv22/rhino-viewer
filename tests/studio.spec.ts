import { expect, test } from '@playwright/test';
import { studioFixture } from './fixtures/studio';

test('opens 3DS through the picker and drop, renders materials, toggles objects, and recovers from errors', async ({
  page,
}) => {
  const errors: string[] = [];
  const external: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (request.url().includes('example.invalid')) external.push(request.url());
  });
  await page.goto('/');
  const input = page.getByLabel('Choose model (.3dm or .3ds)');
  await expect(input).toHaveAttribute('accept', '.3dm,.3ds');
  const buffer = Buffer.from(studioFixture({ texture: true }));
  await input.setInputFiles({ name: 'Building.3DS', mimeType: 'application/octet-stream', buffer });
  await expect(page.getByRole('heading', { name: 'Building', exact: true })).toBeVisible();
  await expect(page.getByText('.3DS MODEL', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Materials', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByText('3DS cameras are not imported.', { exact: false })).toBeVisible();
  const canvas = page.getByTestId('model-canvas');
  const screenshot = await canvas.screenshot({ path: 'artifacts/3ds-materials.png' });
  const redPixels = await page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(
      new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/png' }),
    );
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4)
      if (data[i] > data[i + 1] * 1.5 && data[i] > data[i + 2] * 1.5 && data[i] > 50) count++;
    return count;
  }, screenshot.toString('base64'));
  expect(redPixels).toBeGreaterThan(500);
  await page.locator('.report-button').click();
  await expect(page.getByText(/External textures were not imported\./)).toBeVisible();
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await page.getByRole('tab', { name: /Layers/ }).click();
  await page.getByRole('button', { name: 'Hide Tower', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Show Tower', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Show Tower', exact: true }).click();
  for (const mode of ['Colors', 'Clay', 'Wireframe', 'Materials']) {
    await page.getByRole('button', { name: mode, exact: true }).click();
    await expect(page.getByRole('button', { name: mode, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  }
  await input.setInputFiles({
    name: 'broken.3ds',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('invalid'),
  });
  await expect(page.getByRole('alert')).toContainText('not a valid 3DS model');
  await expect(page.getByRole('heading', { name: 'Building', exact: true })).toBeVisible();
  const dataTransfer = await page.evaluateHandle(
    (bytes) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], 'Dropped.3ds'));
      return data;
    },
    [...buffer],
  );
  await page.locator('.app').dispatchEvent('drop', { dataTransfer });
  await dataTransfer.dispose();
  await expect(page.getByRole('heading', { name: 'Dropped', exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('exports selected 3DS objects to a proposal and reloads materials, geometry, and camera', async ({
  page,
}) => {
  await page.goto('/');
  const result = await page.evaluate(
    async (bytes) => {
      const importerPath = '/src/viewer/importModel.ts';
      const packagePath = '/src/publishing/package.ts';
      const cameraPath = '/src/viewer/camera.ts';
      const modelPath = '/src/viewer/model.ts';
      const threePath = '/node_modules/three/build/three.module.js';
      const [{ importModel }, { prepareProposal }, { fitView }, { disposeObject }, { Box3 }] =
        await Promise.all([
          import(importerPath),
          import(packagePath),
          import(cameraPath),
          import(modelPath),
          import(threePath),
        ]);
      const model = await importModel(
        new File([new Uint8Array(bytes)], 'Proposal.3ds'),
        new AbortController().signal,
        () => {},
      );
      model.layers[1].visible = false;
      const camera = fitView(new Box3().setFromObject(model.root), 1.5);
      const proposal = await prepareProposal(
        {
          model,
          layers: model.layers,
          views: [],
          mode: 'material',
          renderings: [],
          camera,
          sourceMaterials: new Map(),
        },
        {
          title: '3DS proposal',
          description: '',
          layers: model.layers,
          views: [],
          defaultView: camera,
        },
        () => {},
      );
      const colors: string[] = [];
      proposal.model.root.traverse((object: any) => {
        if (object.isMesh) colors.push(object.material.color.getHexString());
      });
      const result = {
        layers: proposal.model.layers.map((layer: any) => layer.name),
        triangles: proposal.model.triangleCount,
        views: proposal.model.views,
        camera: proposal.model.defaultView,
        colors,
        bytes: proposal.assets[0].blob.size,
      };
      disposeObject(model.root);
      disposeObject(proposal.model.root);
      return result;
    },
    [...studioFixture()],
  );
  expect(result.layers).toEqual(['Tower']);
  expect(result.triangles).toBe(4);
  expect(result.views).toEqual([]);
  expect(result.camera.up).toEqual([0, 0, 1]);
  expect(result.colors).toEqual(expect.arrayContaining(['ff0000', '0000ff', 'ffffff']));
  expect(result.bytes).toBeGreaterThan(100);
});
