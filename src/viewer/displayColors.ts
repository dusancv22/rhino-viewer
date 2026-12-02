import {
  BackSide,
  Color,
  DoubleSide,
  Line,
  Material,
  Mesh,
  MeshLambertMaterial,
  Points,
  SRGBColorSpace,
} from 'three';
import type { ModelLayer } from './types';

export type ColorObject = Mesh | Line | Points;

export function rhinoDisplayColor(object: ColorObject, layers: ModelLayer[]): Color | undefined {
  // Rhino resolves ColorFromLayer/Object/Material into drawColor while decoding.
  // Read that resolved color instead of substituting the render material color.
  const attributes = object.userData.attributes;
  const rgb = attributes?.drawColor;
  if (
    rgb &&
    [rgb.r, rgb.g, rgb.b].every(
      (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 255,
    )
  )
    return new Color().setRGB(rgb.r / 255, rgb.g / 255, rgb.b / 255, SRGBColorSpace);
  const layerIndex = object.userData.layerIndex ?? attributes?.layerIndex;
  const layer = layers.find((value) => value.index === layerIndex);
  return layer ? new Color(layer.color) : undefined;
}

export function createDisplayMaterial(
  object: ColorObject,
  layers: ModelLayer[],
): Material | Material[] | undefined {
  const color = rhinoDisplayColor(object, layers);
  if (!color) return;
  if (object instanceof Mesh) {
    // Rhino's Shaded display uses a light surface for pure-black display colors;
    // the black still applies to wires and layer swatches. Dark gray stays dark.
    if (color.r === 0 && color.g === 0 && color.b === 0) color.set('#d8d8d8');
    // Viewport colors are diffuse display colors, not physical render materials.
    // Avoid dielectric highlights that add white to the source RGB.
    return new MeshLambertMaterial({
      color,
      side: DoubleSide,
      shadowSide: BackSide,
    });
  }
  // Keep line widths and point sizes. These clones borrow any original textures;
  // only their materials are owned/disposed by the display-mode adapter.
  const recolor = (source: Material) => {
    const material = source.clone();
    if ('color' in material && material.color instanceof Color) material.color.copy(color);
    material.vertexColors = false;
    return material;
  };
  return Array.isArray(object.material) ? object.material.map(recolor) : recolor(object.material);
}
