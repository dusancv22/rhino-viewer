import { BufferGeometry, Material, Mesh, Object3D, Texture } from 'three';
import type { ModelLayer } from './types';

export function layerVisibility(layers: ModelLayer[]): Map<number, boolean> {
  const byId = new Map(layers.map((layer) => [layer.id, layer]));
  return new Map(
    layers.map((layer) => {
      const visited = new Set<string>();
      let current: ModelLayer | undefined = layer;
      while (current) {
        if (!current.visible || visited.has(current.id)) return [layer.index, false];
        visited.add(current.id);
        current = current.parentId ? byId.get(current.parentId) : undefined;
      }
      return [layer.index, true];
    }),
  );
}

export function applyLayerVisibility(root: Object3D, layers: ModelLayer[]) {
  const visibility = layerVisibility(layers);
  root.traverse((object) => {
    const index = object.userData.layerIndex;
    if (typeof index === 'number')
      object.visible = object.userData.sourceHidden !== true && (visibility.get(index) ?? true);
  });
}

export function disposeObject(root: Object3D) {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  root.traverse((object) => {
    const mesh = object as Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (mesh.material)
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material])
        materials.add(material);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value);
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
  for (const geometry of geometries) geometry.dispose();
}
