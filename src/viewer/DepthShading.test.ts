import { expect, it } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial } from 'three';
import type { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { excludedFromContactShading } from './DepthShading';
import { FeatureEdges } from './FeatureEdges';

it('shades opaque surfaces but leaves glass and feature edges out of contact shading', () => {
  const root = new Group();
  const wall = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
  const glass = new Mesh(
    new BoxGeometry(),
    new MeshStandardMaterial({ transparent: true, opacity: 0.4 }),
  );
  const clear = new Mesh(new BoxGeometry(), new MeshPhysicalMaterial({ transmission: 1 }));
  const mixed = new Mesh(new BoxGeometry(), [
    new MeshStandardMaterial(),
    new MeshStandardMaterial({ transparent: true, opacity: 0.5 }),
  ]);
  root.add(wall, glass, clear, mixed);
  const edges = new FeatureEdges(root);
  edges.update(true);
  const edge = wall.children[0] as LineSegments2;

  expect(excludedFromContactShading(wall)).toBe(false);
  expect(excludedFromContactShading(glass)).toBe(true);
  expect(excludedFromContactShading(clear)).toBe(true);
  expect(excludedFromContactShading(mixed)).toBe(true);
  // Regression: edge meshes drawn with the pass's normal material became phantom occluders.
  expect(edge.visible).toBe(true);
  expect(excludedFromContactShading(edge)).toBe(true);
  edges.dispose();
});
