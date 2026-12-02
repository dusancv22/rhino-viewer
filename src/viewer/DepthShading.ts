import {
  DoubleSide,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { isViewerEdge } from './FeatureEdges';

/**
 * Whether a visible mesh is left out of the contact-shading depth/normal pass.
 *
 * Only opaque surfaces contribute. In Materials mode, glass must not turn into a
 * solid wall in the depth/normal buffer. Screen-space line meshes (the viewer's
 * feature edges) are skipped too: the pass draws them with its override normal
 * material, which cannot expand their instanced segments, so each one would add
 * its template quad (about 2 x 3 model units at the parent's origin) as an
 * invisible occluder that casts dark patches onto nearby surfaces.
 *
 * @param object A visible mesh in the scene.
 * @returns `true` if the mesh must be hidden while contact shading is computed.
 */
export function excludedFromContactShading(object: Mesh): boolean {
  if (object instanceof LineSegments2 || isViewerEdge(object)) return true;
  const materials = Array.isArray(object.material) ? object.material : [object.material];
  return materials.some(
    (material) =>
      (material.transparent && material.opacity < 1) ||
      ('transmission' in material && Number(material.transmission) > 0),
  );
}

class OpaqueGTAOPass extends GTAOPass {
  override render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean,
  ) {
    const hidden: Mesh[] = [];
    this.scene.traverseVisible((object) => {
      if (object instanceof Mesh && excludedFromContactShading(object)) hidden.push(object);
    });
    for (const mesh of hidden) mesh.visible = false;
    const shadowAutoUpdate = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    try {
      super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    } finally {
      renderer.shadowMap.autoUpdate = shadowAutoUpdate;
      for (const mesh of hidden) mesh.visible = true;
    }
  }
}

export class DepthShading {
  private composer: EffectComposer;
  private color: RenderPass;
  private ao: OpaqueGTAOPass;
  private output = new OutputPass();

  constructor(
    renderer: WebGLRenderer,
    scene: Scene,
    camera: PerspectiveCamera | OrthographicCamera,
  ) {
    this.composer = new EffectComposer(renderer);
    // Preserve antialiasing when the scene is drawn into a texture.
    this.composer.renderTarget1.samples = Math.min(renderer.capabilities.maxSamples, 4);
    this.composer.renderTarget2.samples = this.composer.renderTarget1.samples;
    this.color = new RenderPass(scene, camera);
    this.ao = new OpaqueGTAOPass(scene, camera, 1, 1);
    this.ao.normalMaterial.side = DoubleSide;
    this.ao.blendIntensity = 0.85;
    this.ao.updateGtaoMaterial({ samples: 12, distanceExponent: 1, scale: 1.2 });
    this.ao.updatePdMaterial({ radius: 4, samples: 12, rings: 2 });
    this.composer.addPass(this.color);
    this.composer.addPass(this.ao);
    // Tone mapping and display color conversion happen once, after shading.
    this.composer.addPass(this.output);
  }

  setSize(width: number, height: number, pixelRatio: number) {
    // Geometry and linework retain the canvas's native resolution and MSAA.
    // Only the soft contact shading is allowed to run at a lower resolution.
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    const aoRatio = Math.min(pixelRatio, 1.5, 1600 / Math.max(width, height));
    this.ao.setSize(Math.round(width * aoRatio), Math.round(height * aoRatio));
  }

  render(camera: PerspectiveCamera | OrthographicCamera, radius: number) {
    this.color.camera = camera;
    this.ao.camera = camera;
    const perspective = camera instanceof PerspectiveCamera ? 1 : 0;
    if (this.ao.gtaoMaterial.defines.PERSPECTIVE_CAMERA !== perspective) {
      this.ao.gtaoMaterial.defines.PERSPECTIVE_CAMERA = perspective;
      this.ao.gtaoMaterial.needsUpdate = true;
    }
    // Model-relative distances work for Rhino files in meters or millimeters.
    this.ao.updateGtaoMaterial({ radius: radius * 0.045, thickness: radius * 0.12 });
    this.ao.updatePdMaterial({ depthPhi: radius * 0.02 });
    this.composer.render();
  }

  dispose() {
    this.color.dispose();
    this.ao.dispose();
    // These two materials are not released by GTAOPass.dispose in Three r185.
    this.ao.gtaoMaterial.dispose();
    this.ao.blendMaterial.dispose();
    this.output.dispose();
    this.composer.dispose();
  }
}
