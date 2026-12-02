import { expect, it } from 'vitest';
import { Box3, Mesh } from 'three';
import { createDemo } from './demo';
import { disposeObject } from './model';

it('has no overlapping coplanar top faces on the example slabs, walls, or pool border', () => {
  const model = createDemo();
  try {
    const boxes = model.root.children
      .filter(
        (object): object is Mesh =>
          object instanceof Mesh && object.geometry.type === 'BoxGeometry',
      )
      .map((object) => ({ name: object.name, bounds: new Box3().setFromObject(object) }));
    const overlaps: string[] = [];
    const tolerance = 1e-5;
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i].bounds;
        const b = boxes[j].bounds;
        if (
          Math.abs(a.max.z - b.max.z) < tolerance &&
          Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x) > tolerance &&
          Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y) > tolerance
        )
          overlaps.push(`${boxes[i].name} / ${boxes[j].name}`);
      }
    expect(overlaps).toEqual([]);
  } finally {
    disposeObject(model.root);
  }
});
