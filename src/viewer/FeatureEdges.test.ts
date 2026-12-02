import { expect, it, vi } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { FeatureEdges, isViewerEdge } from './FeatureEdges';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { applyLineworkDepth } from './linework';
import { disposeObject } from './model';

it('preserves object boundaries, shares edge buffers, and only disposes display resources', () => {
  const root = new Group(),
    geometry = new BoxGeometry(),
    material = new MeshStandardMaterial();
  const a = new Mesh(geometry, material),
    b = new Mesh(geometry, material);
  b.position.x = 1;
  root.add(a, b);
  const sourceDisposed = vi.fn();
  geometry.addEventListener('dispose', sourceDisposed);
  const edges = new FeatureEdges(root);
  edges.update(true);
  const line = a.children[0] as LineSegments2;
  expect(isViewerEdge(line)).toBe(true);
  expect(line.geometry.getAttribute('instanceStart').count).toBe(12);
  expect((b.children[0] as LineSegments2).geometry).toBe(line.geometry);
  expect(line.material.depthTest).toBe(true);
  expect(line.material.depthWrite).toBe(false);
  const restore = applyLineworkDepth(root);
  expect(material.polygonOffset).toBe(true);
  expect(line.material.polygonOffset).toBe(false);
  edges.update(false);
  expect(line.visible).toBe(false);
  restore();
  edges.dispose();
  expect(a.children).toHaveLength(0);
  expect(sourceDisposed).not.toHaveBeenCalled();
  disposeObject(root);
});
