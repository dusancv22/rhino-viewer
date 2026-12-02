import { Box3, MathUtils, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import type { Frustum, SavedView, Vec3 } from './types';

export function validVector(value: unknown): value is Vec3 {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e100)
  );
}

export function validFrustum(f: Frustum | undefined): f is Frustum {
  return (
    !!f &&
    Object.values(f).every(Number.isFinite) &&
    f.right > f.left &&
    f.top > f.bottom &&
    f.near > 0 &&
    f.far > f.near
  );
}

export function fitView(bounds: Box3, aspect: number): SavedView {
  const center = bounds.getCenter(new Vector3());
  const radius = Math.max(bounds.getSize(new Vector3()).length() / 2, 0.01);
  const fov = 40;
  const half = Math.min(
    MathUtils.degToRad(fov / 2),
    Math.atan(Math.tan(MathUtils.degToRad(fov / 2)) * aspect),
  );
  const distance = (radius / Math.sin(half)) * 1.07;
  const offset = new Vector3(1, -1.3, 0.95).normalize().multiplyScalar(distance);
  return {
    id: 'fit',
    name: 'Overview',
    position: center.clone().add(offset).toArray(),
    direction: offset.negate().toArray(),
    target: center.toArray(),
    up: [0, 0, 1],
    projection: 'perspective',
    fov,
  };
}

// Preserve vertical framing and the original optical-center offset on resize.
export function resizeFrustum(f: Frustum, aspect: number, zoom = 1): Frustum {
  const halfHeight = (f.top - f.bottom) / (2 * zoom);
  const halfWidth = halfHeight * aspect;
  const centerY = (f.top + f.bottom) / (2 * zoom);
  const centerX = (f.left + f.right) / (2 * zoom);
  return {
    ...f,
    left: centerX - halfWidth,
    right: centerX + halfWidth,
    bottom: centerY - halfHeight,
    top: centerY + halfHeight,
  };
}

export function createCamera(view: SavedView, aspect: number, radius: number, bounds?: Box3) {
  const near = validFrustum(view.frustum) ? view.frustum.near : Math.max(radius * 0.01, 0.00001);
  const far = validFrustum(view.frustum) ? view.frustum.far : Math.max(radius * 60, 1);
  const camera =
    view.projection === 'orthographic'
      ? new OrthographicCamera(-1, 1, 1, -1, near, far)
      : new PerspectiveCamera(view.fov, aspect, near, far);
  camera.position.fromArray(view.position);
  camera.up.fromArray(view.up).normalize();
  camera.lookAt(camera.position.clone().add(new Vector3().fromArray(view.direction)));
  updateProjection(camera, view, aspect, radius, bounds);
  return camera;
}

// Push the near plane toward the model when outside it. A millimeter-scale
// near plane at an exterior camera distance wastes nearly all depth precision.
// Recalculate as the camera moves, allowing close inspection inside the model.
export function updateClippingPlanes(
  camera: PerspectiveCamera | OrthographicCamera,
  bounds: Box3,
  radius: number,
) {
  if (bounds.isEmpty()) return;
  const direction = camera.getWorldDirection(new Vector3());
  const corner = new Vector3();
  let nearest = Infinity;
  let farthest = -Infinity;
  for (const x of [bounds.min.x, bounds.max.x])
    for (const y of [bounds.min.y, bounds.max.y])
      for (const z of [bounds.min.z, bounds.max.z]) {
        const depth = corner.set(x, y, z).sub(camera.position).dot(direction);
        nearest = Math.min(nearest, depth);
        farthest = Math.max(farthest, depth);
      }
  camera.near = Math.max(radius * 0.0001, 0.00001, nearest * 0.5);
  // Include the viewer's ground as well as all model geometry.
  camera.far = Math.max(radius * 60, farthest + radius * 40, camera.near * 2);
}

export function updateProjection(
  camera: PerspectiveCamera | OrthographicCamera,
  view: SavedView,
  aspect: number,
  radius: number,
  bounds?: Box3,
) {
  // Explicit Rhino frustums retain their clipping planes and optical offsets.
  if (bounds && (!validFrustum(view.frustum) || view.adaptiveClipping))
    updateClippingPlanes(camera, bounds, radius);
  if (camera instanceof PerspectiveCamera) camera.aspect = aspect;
  if (camera instanceof OrthographicCamera) {
    const halfHeight = (view.height ?? radius * 2.2) / 2;
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
  }
  if (validFrustum(view.frustum)) {
    const base = resizeFrustum(view.frustum, aspect);
    if (camera instanceof OrthographicCamera) {
      camera.left = base.left;
      camera.right = base.right;
      camera.top = base.top;
      camera.bottom = base.bottom;
    } else {
      camera.fov = MathUtils.radToDeg(2 * Math.atan((base.top - base.bottom) / (2 * base.near)));
    }
  }
  camera.updateProjectionMatrix();
  if (validFrustum(view.frustum)) {
    const f = resizeFrustum(view.frustum, aspect, camera.zoom);
    // A captured free camera keeps its optical framing while depth planes adapt
    // during navigation. Imported Rhino cameras keep their explicit planes.
    if (view.adaptiveClipping && bounds) {
      if (camera instanceof PerspectiveCamera) {
        const scale = camera.near / f.near;
        f.left *= scale;
        f.right *= scale;
        f.bottom *= scale;
        f.top *= scale;
      }
      f.near = camera.near;
      f.far = camera.far;
    }
    if (camera instanceof OrthographicCamera)
      camera.projectionMatrix.makeOrthographic(f.left, f.right, f.top, f.bottom, f.near, f.far);
    else camera.projectionMatrix.makePerspective(f.left, f.right, f.top, f.bottom, f.near, f.far);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }
}

export function orbitTarget(view: SavedView, radius: number): Vector3 {
  const position = new Vector3().fromArray(view.position);
  const direction = new Vector3().fromArray(view.direction).normalize();
  // Rhino's target point can be unset or off-axis. Keep the saved camera direction.
  const distance = validVector(view.target)
    ? new Vector3().fromArray(view.target).sub(position).dot(direction)
    : radius;
  return position.addScaledVector(direction, distance > 0.00001 ? distance : Math.max(radius, 1));
}
