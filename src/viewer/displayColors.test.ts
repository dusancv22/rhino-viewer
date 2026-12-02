import { describe, expect, it } from 'vitest';
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  SRGBColorSpace,
  Texture,
} from 'three';
import { createDisplayMaterial, rhinoDisplayColor } from './displayColors';
import type { ModelLayer } from './types';

const layers: ModelLayer[] = [
  { id: 'glass', index: 3, name: 'Glass', color: '#408ca0', visible: true, count: 2 },
];

describe('Rhino viewport colors', () => {
  it('keeps black wires black while giving black shaded surfaces Rhino-style light shading', () => {
    const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
    const line = new Line(new BufferGeometry(), new LineBasicMaterial());
    mesh.userData = line.userData = { attributes: { drawColor: { r: 0, g: 0, b: 0 } } };
    const surface = createDisplayMaterial(mesh, []) as MeshLambertMaterial;
    const wire = createDisplayMaterial(line, []) as LineBasicMaterial;
    expect(surface.color.getHexString()).toBe('d8d8d8');
    expect(wire.color.getHexString()).toBe('000000');
    mesh.userData = { attributes: { drawColor: { r: 1, g: 1, b: 1 } } };
    const darkGray = createDisplayMaterial(mesh, []) as MeshLambertMaterial;
    expect(darkGray.color.getHexString()).toBe('010101');
    surface.dispose();
    wire.dispose();
    darkGray.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
    line.geometry.dispose();
    line.material.dispose();
  });
  it('uses the resolved object color over its layer and interprets RGB bytes as sRGB', () => {
    const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
    mesh.userData = { layerIndex: 3, attributes: { drawColor: { r: 180, g: 120, b: 30 } } };
    const color = rhinoDisplayColor(mesh, layers)!;
    expect(color.getHexString(SRGBColorSpace)).toBe('b4781e');
    expect(color.r).toBeCloseTo(new Color('#b4781e').r, 7);
    mesh.geometry.dispose();
    mesh.material.dispose();
  });
  it('falls back to the correct layer index when display metadata is absent or invalid', () => {
    const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
    mesh.userData = { attributes: { layerIndex: 3, drawColor: { r: NaN, g: 0, b: 0 } } };
    expect(rhinoDisplayColor(mesh, layers)!.getHexString()).toBe('408ca0');
    mesh.userData = {};
    expect(rhinoDisplayColor(mesh, layers)).toBeUndefined();
    mesh.geometry.dispose();
    mesh.material.dispose();
  });
  it('does not recolor a shared render material or carry its textures/transparency into Colors', () => {
    const texture = new Texture();
    const original = new MeshStandardMaterial({
      color: '#ff0000',
      map: texture,
      transparent: true,
      opacity: 0.3,
    });
    const geometry = new BoxGeometry();
    const a = new Mesh(geometry, original);
    const b = new Mesh(geometry, original);
    a.userData = { layerIndex: 3 };
    b.userData = { attributes: { drawColor: { r: 180, g: 120, b: 30 } } };
    const aColor = createDisplayMaterial(a, layers) as MeshLambertMaterial;
    const bColor = createDisplayMaterial(b, layers) as MeshLambertMaterial;
    expect(aColor.color.getHexString()).toBe('408ca0');
    expect(bColor.color.getHexString()).toBe('b4781e');
    expect(a.material).toBe(original);
    expect(b.material).toBe(original);
    expect(original.color.getHexString()).toBe('ff0000');
    expect(original.map).toBe(texture);
    expect(aColor.map).toBeNull();
    expect(aColor.opacity).toBe(1);
    expect(aColor.transparent).toBe(false);
    aColor.dispose();
    bColor.dispose();
    original.dispose();
    texture.dispose();
    geometry.dispose();
  });
});
