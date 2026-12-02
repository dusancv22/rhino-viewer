import { describe, expect, it } from 'vitest';
import { Box3, Vector3 } from 'three';
import {
  createCamera,
  fitView,
  orbitTarget,
  resizeFrustum,
  updateProjection,
  validVector,
} from './camera';
import type { SavedView } from './types';

const view: SavedView = {
  id: 'test',
  name: 'Test',
  position: [0, -10, 3],
  direction: [0, 1, 0],
  up: [0, 0, 1],
  projection: 'perspective',
  fov: 45,
  frustum: { left: -0.4, right: 0.6, bottom: -0.3, top: 0.3, near: 1, far: 100 },
};

describe('Rhino cameras', () => {
  it('keeps captured camera framing while allowing close inspection inside a published model', () => {
    const bounds = new Box3(new Vector3(-4, -4, 0), new Vector3(4, 4, 5));
    const captured = { ...view, adaptiveClipping: true };
    const camera = createCamera(captured, 1.6, 6, bounds);
    const exteriorNear = camera.near,
      offset = camera.projectionMatrix.elements[8];
    camera.position.set(0, 0, 2);
    camera.lookAt(0, 1, 2);
    updateProjection(camera, captured, 1.6, 6, bounds);
    camera.updateMatrixWorld();
    expect(camera.near).toBeLessThan(exteriorNear / 100);
    expect(camera.projectionMatrix.elements[8]).toBeCloseTo(offset);
    const point = camera.position
      .clone()
      .addScaledVector(camera.getWorldDirection(new Vector3()), camera.near);
    expect(point.project(camera).z).toBeCloseTo(-1);
  });
  it('keeps millimeter-separated surfaces distinguishable throughout an exterior orbit', () => {
    const bounds = new Box3(new Vector3(-11, -8.5, -0.15), new Vector3(11, 8.5, 4));
    const radius = bounds.getSize(new Vector3()).length() / 2;
    const center = bounds.getCenter(new Vector3());
    const fitted = fitView(bounds, 1.6);
    const camera = createCamera(fitted, 1.6, radius, bounds);
    for (const distance of [radius * 2, radius * 5, radius * 20])
      for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 6) {
        camera.position
          .copy(center)
          .add(
            new Vector3(Math.cos(angle), Math.sin(angle), 0.3).normalize().multiplyScalar(distance),
          );
        camera.lookAt(center);
        updateProjection(camera, fitted, 1.6, radius, bounds);
        // Approximate world-space quantization of a conventional 24-bit depth buffer.
        const depthStep =
          (distance * distance * (camera.far - camera.near)) /
          (camera.far * camera.near * (2 ** 24 - 1));
        expect(depthStep).toBeLessThan(0.0001);
        expect(camera.near).toBeLessThan(distance - radius);
        expect(camera.far).toBeGreaterThan(distance + radius);
      }
  });
  it('brings the near plane back in when entering the model and leaves Rhino frustums intact', () => {
    const bounds = new Box3(new Vector3(-11, -8.5, 0), new Vector3(11, 8.5, 4));
    const freeView = { ...view, frustum: undefined };
    const camera = createCamera(freeView, 1.6, 14, bounds);
    camera.position.set(0, 0, 1.6);
    camera.lookAt(0, 1, 1.6);
    updateProjection(camera, freeView, 1.6, 14, bounds);
    expect(camera.near).toBeLessThan(0.01);
    const saved = createCamera(view, 1.6, 14, bounds);
    updateProjection(saved, view, 1.6, 14, bounds);
    expect(saved.near).toBe(view.frustum!.near);
    expect(saved.far).toBe(view.frustum!.far);
  });
  it('preserves saved camera direction even when the Rhino target is off axis', () => {
    expect(orbitTarget({ ...view, target: [80, 0, 40] }, 5).toArray()).toEqual([0, 0, 3]);
    const camera = createCamera(view, 5 / 3, 10);
    expect(camera.getWorldDirection(new Vector3()).distanceTo(new Vector3(0, 1, 0))).toBeLessThan(
      1e-8,
    );
  });
  it('maps asymmetric frustum edges to the viewport edges', () => {
    const camera = createCamera(view, 5 / 3, 10);
    camera.updateMatrixWorld();
    const left = new Vector3(-0.4, -9, 3).project(camera);
    const right = new Vector3(0.6, -9, 3).project(camera);
    expect(left.x).toBeCloseTo(-1);
    expect(right.x).toBeCloseTo(1);
  });
  it('preserves orthographic scale and vertical framing while resizing', () => {
    const f = resizeFrustum(view.frustum!, 0.5);
    expect(f.top - f.bottom).toBeCloseTo(0.6);
    expect(f.right - f.left).toBeCloseTo(0.3);
    expect((f.left + f.right) / 2).toBeCloseTo(0.1);
    const ortho = createCamera({ ...view, projection: 'orthographic' }, 5 / 3, 10);
    ortho.updateMatrixWorld();
    expect(new Vector3(-0.4, -9, 3).project(ortho).x).toBeCloseTo(-1);
  });
  it('fits every bounding-box corner on wide and narrow screens', () => {
    const bounds = new Box3(new Vector3(-100, -25, -2), new Vector3(100, 25, 15));
    for (const aspect of [0.45, 1, 2.4]) {
      const fitted = fitView(bounds, aspect);
      const camera = createCamera(fitted, aspect, 110);
      camera.updateMatrixWorld();
      for (const x of [-100, 100])
        for (const y of [-25, 25])
          for (const z of [-2, 15]) {
            const point = new Vector3(x, y, z).project(camera);
            expect(Math.abs(point.x)).toBeLessThan(1);
            expect(Math.abs(point.y)).toBeLessThan(1);
          }
    }
  });
  it('rejects unset Rhino points and handles them without moving off the camera axis', () => {
    expect(validVector([-1.23432101234321e308, 0, 0])).toBe(false);
    expect(orbitTarget({ ...view, target: [-1.23432101234321e308, 0, 0] }, 5).toArray()).toEqual([
      0, -5, 3,
    ]);
  });
});
