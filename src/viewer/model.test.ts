import { describe, expect, it } from 'vitest';
import { Group, Object3D } from 'three';
import { applyLayerVisibility, layerVisibility } from './model';
import type { ModelLayer } from './types';

const layers: ModelLayer[] = [
  { id: 'parent', index: 0, name: 'Building', color: '#fff', visible: false, count: 0 },
  {
    id: 'child',
    index: 1,
    parentId: 'parent',
    name: 'Roof',
    color: '#fff',
    visible: true,
    count: 0,
  },
];
describe('layer visibility', () => {
  it('honors parent visibility without losing the child preference', () => {
    expect(layerVisibility(layers).get(1)).toBe(false);
    expect(layerVisibility([{ ...layers[0], visible: true }, layers[1]]).get(1)).toBe(true);
  });
  it('does not unhide individual Rhino objects when showing their layer', () => {
    const root = new Group();
    const object = new Object3D();
    object.userData = { layerIndex: 1, sourceHidden: true };
    root.add(object);
    applyLayerVisibility(
      root,
      layers.map((layer) => ({ ...layer, visible: true })),
    );
    expect(object.visible).toBe(false);
  });
  it('handles malformed cyclic layer hierarchies without looping', () => {
    const cyclic = [{ ...layers[0], parentId: 'child', visible: true }, layers[1]];
    expect(layerVisibility(cyclic).get(0)).toBe(false);
  });
});
