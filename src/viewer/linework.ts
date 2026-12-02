import { Line, Material, Mesh, Object3D } from 'three';
import { isViewerEdge } from './FeatureEdges';

// Filled triangles and GL lines interpolate depth differently, even when their
// coordinates are exactly coplanar. Offset the filled surfaces, since WebGL's
// polygon offset has no effect on Line/LineSegments themselves. Leave depth
// testing on so walls and furniture still occlude the drawing normally.
export function applyLineworkDepth(root: Object3D): () => void {
  let hasLines = false;
  const materials = new Set<Material>();
  root.traverse((object) => {
    if (object instanceof Line || isViewerEdge(object)) hasLines = true;
    if (isViewerEdge(object)) return;
    if (object instanceof Mesh)
      for (const material of Array.isArray(object.material) ? object.material : [object.material])
        if (!('wireframe' in material && material.wireframe)) materials.add(material);
  });
  if (!hasLines) return () => {};
  const original = [...materials].map((material) => ({
    material,
    polygonOffset: material.polygonOffset,
    factor: material.polygonOffsetFactor,
    units: material.polygonOffsetUnits,
  }));
  for (const material of materials) {
    material.polygonOffset = true;
    material.polygonOffsetFactor = Math.max(material.polygonOffsetFactor, 1);
    material.polygonOffsetUnits = Math.max(material.polygonOffsetUnits, 2);
  }
  return () => {
    for (const { material, polygonOffset, factor, units } of original) {
      material.polygonOffset = polygonOffset;
      material.polygonOffsetFactor = factor;
      material.polygonOffsetUnits = units;
    }
  };
}
