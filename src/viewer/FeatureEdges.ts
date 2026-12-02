import { BufferGeometry, Color, EdgesGeometry, Material, Mesh, Object3D } from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

export const isViewerEdge = (object: Object3D) => object.userData.viewerEdge === true;

/** Display-only boundaries and creases, without the render mesh's triangle diagonals. */
export class FeatureEdges {
  private geometries = new Map<BufferGeometry, LineSegmentsGeometry>();
  private entries: { mesh: Mesh; line: LineSegments2; material: LineMaterial }[] = [];

  constructor(root: Object3D) {
    const meshes: Mesh[] = [];
    root.traverse((object) => {
      if (object instanceof Mesh && !isViewerEdge(object)) meshes.push(object);
    });
    for (const mesh of meshes) {
      if (!mesh.geometry.getAttribute('position')) continue;
      let geometry = this.geometries.get(mesh.geometry);
      if (!geometry) {
        const edges = new EdgesGeometry(mesh.geometry, 25);
        const positions = edges.getAttribute('position');
        if (!positions.count) {
          edges.dispose();
          continue;
        }
        geometry = new LineSegmentsGeometry().setPositions(new Float32Array(positions.array));
        edges.dispose();
        this.geometries.set(mesh.geometry, geometry);
      }
      const material = new LineMaterial({
        linewidth: 1.15,
        worldUnits: false,
        alphaToCoverage: true,
        depthTest: true,
        depthWrite: false,
      });
      const line = new LineSegments2(geometry, material);
      line.userData.viewerEdge = true;
      line.name = 'Viewer feature edges';
      line.renderOrder = 1;
      line.raycast = () => {};
      mesh.add(line);
      this.entries.push({ mesh, line, material });
    }
  }

  update(enabled: boolean) {
    for (const { mesh, line, material } of this.entries) {
      const sources: Material[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      line.visible = enabled && sources.some((source) => source.visible && source.opacity > 0);
      const source = sources.find((value) => 'color' in value && value.color instanceof Color);
      const color = source && 'color' in source ? (source.color as Color) : new Color('#b5b2a9');
      const lightness = color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722;
      material.color.copy(color);
      // Cabinet seams need light ink on dark faces, dark ink on light faces.
      if (lightness < 0.2) material.color.lerp(new Color('#ddd9cd'), 0.38);
      else material.color.multiplyScalar(0.42);
    }
  }

  dispose() {
    for (const { line, material } of this.entries) {
      line.removeFromParent();
      material.dispose();
    }
    for (const geometry of this.geometries.values()) geometry.dispose();
    this.entries = [];
    this.geometries.clear();
  }
}
