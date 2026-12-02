import { describe, expect, it, vi } from 'vitest';
import { Box3, Mesh, MeshPhongMaterial } from 'three';
import { chunk, studioFixture } from '../../tests/fixtures/studio';
import { parse3ds } from './import3ds';
import { importModel } from './importModel';
import { applyLayerVisibility, disposeObject } from './model';
import { publicationScene } from '../publishing/package';
import { fitView } from './camera';

const parse = (bytes = studioFixture()) => parse3ds(bytes.slice().buffer, 'Building.3DS');
describe('3DS import', () => {
  it('preserves Z-up geometry, master scale, named objects, and noncontiguous face materials', () => {
    const model = parse();
    expect(model.name).toBe('Building');
    expect(model.objectCount).toBe(2);
    expect(model.triangleCount).toBe(8);
    expect(model.units).toBe('Unspecified');
    expect(model.views).toEqual([]);
    expect(model.layers.map((layer) => layer.name)).toEqual(['Tower', 'Annex']);
    const bounds = new Box3().setFromObject(model.root);
    expect(bounds.min.toArray()).toEqual([0, 0, 0]);
    expect(bounds.max.toArray()).toEqual([20, 8, 16]);
    const mesh = model.root.children[0] as Mesh;
    expect(Array.from(mesh.geometry.index!.array)).toEqual([0, 2, 1, 1, 2, 3, 0, 1, 3, 2, 0, 3]);
    expect(mesh.geometry.groups.map(({ start, count }) => [start, count])).toEqual([
      [0, 6],
      [6, 3],
      [9, 3],
    ]);
    const materials = mesh.material as MeshPhongMaterial[];
    expect(materials.map((material) => material.color.getHexString())).toEqual([
      'ff0000',
      '0000ff',
      'ffffff',
    ]);
    model.layers[0].visible = false;
    applyLayerVisibility(model.root, model.layers);
    expect(mesh.visible).toBe(false);
    expect(model.root.children[1].visible).toBe(true);
    const published = publicationScene(
      {
        model,
        layers: model.layers,
        views: [],
        mode: 'material',
        renderings: [],
        sourceMaterials: new Map(),
        camera: fitView(bounds, 1),
      },
      model.layers,
    );
    const names: string[] = [];
    published.traverse((object) => {
      if (object instanceof Mesh) names.push(object.name);
    });
    expect(names).toEqual(['Annex']);
    disposeObject(published);
    disposeObject(model.root);
  });

  it('skips texture URLs, preserves basic materials, and reports missing textures', () => {
    // This also runs without a DOM: attempting TextureLoader would fail here.
    const model = parse(studioFixture({ texture: true }));
    expect(model.warnings.some((warning) => warning.message.includes('External textures'))).toBe(
      true,
    );
    model.root.traverse((object) => {
      if (object instanceof Mesh)
        for (const material of object.material as MeshPhongMaterial[])
          expect(material.map).toBeNull();
    });
    disposeObject(model.root);
  });

  it('rejects invalid, truncated, and zero-length nested chunks without entering the loader', () => {
    for (const bytes of [
      new Uint8Array(),
      new TextEncoder().encode('not a model'),
      studioFixture().slice(0, -1),
      chunk(0x4d4d, new Uint8Array(6)),
    ])
      expect(() => parse(bytes)).toThrow('not a valid 3DS model');
    expect(() => parse(chunk(0x4d4d, chunk(0x3d3d)))).toThrow('No displayable geometry');
    expect(() => parse(studioFixture({ invalidIndex: true }))).toThrow('invalid mesh faces');
    expect(() => parse(studioFixture({ invalidVertex: true }))).toThrow(
      'invalid vertex coordinates',
    );
  });

  it('rejects unsupported, empty, oversized, and cancelled selections', async () => {
    const controller = new AbortController();
    const progress = vi.fn();
    await expect(
      importModel(new File(['x'], 'model.obj'), controller.signal, progress),
    ).rejects.toThrow('.3dm or 3D Studio .3ds');
    await expect(
      importModel(new File([], 'empty.3ds'), controller.signal, progress),
    ).rejects.toThrow('empty');
    await expect(
      importModel(
        { name: 'large.3ds', size: 251 * 1024 * 1024 } as File,
        controller.signal,
        progress,
      ),
    ).rejects.toThrow('250 MB');
    controller.abort();
    await expect(
      importModel(new File(['x'], 'model.3ds'), controller.signal, progress),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(progress).not.toHaveBeenCalled();
  });
});
