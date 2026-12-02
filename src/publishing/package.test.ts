import { expect, it } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { publicationLayers, publicationScene, type PublishSnapshot } from './package';
import { createDemo } from '../viewer/demo';
import { fitView } from '../viewer/camera';
import { Box3 } from 'three';
import { disposeObject } from '../viewer/model';
import { FeatureEdges } from '../viewer/FeatureEdges';

it('normalizes Rhino CSS colors and nil parent identifiers for the versioned manifest', () => {
  const layers = publicationLayers([
    {
      id: 'walls',
      index: 0,
      name: 'Walls',
      color: 'rgb(187,182,169)',
      visible: true,
      count: 1,
      parentId: '00000000-0000-0000-0000-000000000000',
    },
  ]);
  expect(layers[0].color).toBe('#bbb6a9');
  expect(layers[0].parentId).toBeUndefined();
});

it('removes excluded/private objects, keeps transforms and original materials, and owns its copied resources', () => {
  const model = createDemo();
  disposeObject(model.root);
  model.root = new Group();
  const group = new Group();
  group.position.set(12, 4, 2);
  group.rotation.z = 0.4;
  const original = new MeshStandardMaterial({ color: '#cb3020' }),
    displayed = new MeshStandardMaterial({ color: '#888888' });
  const visible = new Mesh(new BoxGeometry(2, 3, 4), displayed);
  visible.userData = {
    layerIndex: 1,
    attributes: {
      id: 'known-object',
      drawColor: { r: 0, g: 100, b: 200 },
      privateNotes: 'CLIENT SECRET',
    },
    privateNotes: 'CLIENT SECRET',
  };
  visible.geometry.userData.privateNotes = 'CLIENT SECRET';
  original.userData.privateNotes = 'CLIENT SECRET';
  const excluded = visible.clone(),
    hidden = visible.clone();
  excluded.userData.layerIndex = 2;
  hidden.userData.sourceHidden = true;
  group.add(visible, excluded, hidden);
  model.root.add(group);
  const edges = new FeatureEdges(model.root);
  edges.update(true);
  model.root.updateMatrixWorld(true);
  const layers = model.layers.map((l) => ({ ...l, visible: l.index !== 2 }));
  const snapshot: PublishSnapshot = {
    model,
    layers,
    views: [],
    renderings: [],
    mode: 'colors',
    camera: fitView(new Box3().setFromObject(model.root), 1),
    sourceMaterials: new Map([[visible, original]]),
  };
  const published = publicationScene(snapshot, layers);
  published.updateMatrixWorld(true);
  const meshes: Mesh[] = [];
  published.traverse((o) => {
    if (o instanceof Mesh) meshes.push(o);
  });
  expect(meshes).toHaveLength(1);
  expect(
    meshes[0].getWorldPosition(new Vector3()).distanceTo(visible.getWorldPosition(new Vector3())),
  ).toBeLessThan(1e-10);
  expect((meshes[0].material as MeshStandardMaterial).color.getHex()).toBe(original.color.getHex());
  expect(meshes[0].geometry).not.toBe(visible.geometry);
  expect(JSON.stringify(meshes[0].userData)).not.toContain('SECRET');
  expect(meshes[0].geometry.userData).toEqual({});
  expect((meshes[0].material as MeshStandardMaterial).userData).toEqual({});
  expect(meshes[0].userData.attributes.drawColor).toEqual({ r: 0, g: 100, b: 200 });
  disposeObject(published);
  expect(visible.userData.privateNotes).toBe('CLIENT SECRET');
  edges.dispose();
  disposeObject(model.root);
  original.dispose();
});
