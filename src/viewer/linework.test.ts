import { expect, it } from 'vitest';
import {
  BoxGeometry,
  BufferGeometry,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from 'three';
import { applyLineworkDepth } from './linework';
import { disposeObject } from './model';

it('keeps geometry and line occlusion intact and restores shared material settings', () => {
  const root = new Group();
  const material = new MeshStandardMaterial({
    polygonOffset: true,
    polygonOffsetFactor: -0.5,
    polygonOffsetUnits: 0.25,
  });
  const floor = new Mesh(new BoxGeometry(4, 4, 0.2), material);
  const line = new Line(
    new BufferGeometry().setFromPoints([new Vector3(-1, 0, 0), new Vector3(1, 0, 0)]),
    new LineBasicMaterial(),
  );
  const originalPositions = [...line.geometry.attributes.position.array];
  root.add(floor, new Mesh(floor.geometry, material), line);
  const restore = applyLineworkDepth(root);
  expect(material.polygonOffsetFactor).toBeGreaterThan(0);
  expect(line.material.depthTest).toBe(true);
  expect(line.material.depthWrite).toBe(true);
  expect(line.renderOrder).toBe(0);
  expect([...line.geometry.attributes.position.array]).toEqual(originalPositions);
  expect(line.position.toArray()).toEqual([0, 0, 0]);
  restore();
  expect(material.polygonOffset).toBe(true);
  expect(material.polygonOffsetFactor).toBe(-0.5);
  expect(material.polygonOffsetUnits).toBe(0.25);
  disposeObject(root);
});

it('leaves models without linework and wireframe-only meshes alone', () => {
  const root = new Group();
  const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
  root.add(mesh);
  const restoreWithoutLines = applyLineworkDepth(root);
  expect(mesh.material.polygonOffset).toBe(false);
  restoreWithoutLines();
  mesh.material.wireframe = true;
  root.add(new Line());
  const restoreWireframe = applyLineworkDepth(root);
  expect(mesh.material.polygonOffset).toBe(false);
  restoreWireframe();
  disposeObject(root);
});
