import {
  ACESFilmicToneMapping,
  AmbientLight,
  BackSide,
  Box3,
  Color,
  DefaultLoadingManager,
  DirectionalLight,
  DoubleSide,
  GridHelper,
  Group,
  HemisphereLight,
  Line,
  Material,
  Mesh,
  MeshStandardMaterial,
  MOUSE,
  NoToneMapping,
  OrthographicCamera,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createCamera, fitView, orbitTarget, updateProjection } from './camera';
import { DepthShading } from './DepthShading';
import { FeatureEdges, isViewerEdge } from './FeatureEdges';
import { createDisplayMaterial, type ColorObject } from './displayColors';
import { applyLineworkDepth } from './linework';
import { applyLayerVisibility, disposeObject } from './model';
import type { DisplayMode, ModelLayer, SavedView, ViewerModel } from './types';

// Owns rendering resources and captures the current presentation for publishing.
export class SceneController {
  private renderer: WebGLRenderer;
  private depthShading?: DepthShading;
  private depthEnabled = true;
  private mode: DisplayMode = 'material';
  private scene = new Scene();
  private camera: PerspectiveCamera | OrthographicCamera;
  private controls: OrbitControls;
  private helpers = new Group();
  private model?: ViewerModel;
  private bounds = new Box3();
  private radius = 20;
  private width = 1;
  private height = 1;
  private view: SavedView;
  private originalMaterials = new Map<ColorObject, Material | Material[]>();
  private colorMaterials = new Map<ColorObject, Material | Material[]>();
  private restoreLineDepth = () => {};
  private featureEdges?: FeatureEdges;
  private clay = new MeshStandardMaterial({
    color: '#d6d3c9',
    roughness: 1,
    side: DoubleSide,
    // Display thin Rhino surfaces from either side without making closed demo
    // walls cast shadows onto their own front faces.
    shadowSide: BackSide,
  });
  private wire = new MeshStandardMaterial({ color: '#59746b', wireframe: true });
  private observer: ResizeObserver;
  private frame = 0;
  private dirty = true;
  private grid?: GridHelper;
  private sun = new DirectionalLight('#fff7e8', 2.5);
  private fill = new DirectionalLight('#e5edff', 1.15);
  private sky = new HemisphereLight('#ffffff', '#b1aaa0', 1.65);
  private ambient = new AmbientLight('#ffffff', 0.18);
  private disposed = false;
  private previousAssetLoad = DefaultLoadingManager.onLoad;
  private onAssetsLoaded = () => {
    this.previousAssetLoad?.();
    if (this.disposed) return;
    this.dirty = true;
    if (this.model) this.onViewsReady(this.makeThumbnails());
  };

  constructor(
    private host: HTMLElement,
    private onNavigate: () => void,
    private onError: (message: string) => void,
    private onViewsReady: (views: SavedView[]) => void,
  ) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor('#eaece5');
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.domElement.setAttribute(
      'aria-label',
      'Interactive 3D model. Right-drag to rotate, middle-drag to pan, scroll to zoom.',
    );
    this.renderer.domElement.setAttribute('role', 'img');
    this.renderer.domElement.tabIndex = 0;
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    // The upstream Rhino loader uses the default manager for embedded textures.
    DefaultLoadingManager.onLoad = this.onAssetsLoaded;
    this.host.appendChild(this.renderer.domElement);
    this.sky.position.set(0, 0, 30);
    this.scene.add(
      this.sky,
      this.ambient,
      this.sun,
      this.sun.target,
      this.fill,
      this.fill.target,
      this.helpers,
    );
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.00015;
    this.view = fitView(new Box3(new Vector3(-10, -10, 0), new Vector3(10, 10, 4)), 1);
    this.camera = createCamera(this.view, 1, 20);
    if (this.renderer.extensions.has('EXT_color_buffer_float'))
      this.depthShading = new DepthShading(this.renderer, this.scene, this.camera);
    this.controls = this.makeControls();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
    this.animate();
  }

  private onContextLost = (event: Event) => {
    event.preventDefault();
    this.onError('The graphics connection was interrupted. Reload the page to reopen the viewer.');
  };

  private makeControls() {
    const controls = new OrbitControls(this.camera, this.renderer.domElement);
    controls.mouseButtons.RIGHT = MOUSE.ROTATE;
    controls.mouseButtons.MIDDLE = MOUSE.PAN;
    controls.enableDamping = true;
    controls.dampingFactor = 0.1;
    controls.rotateSpeed = 0.65;
    controls.screenSpacePanning = true;
    controls.minDistance = Math.max(this.radius * 0.0001, 0.00001);
    controls.maxDistance = this.radius * 30;
    controls.target.copy(orbitTarget(this.view, this.radius));
    controls.addEventListener('change', () => {
      this.dirty = true;
    });
    controls.addEventListener('start', this.onNavigate);
    controls.listenToKeyEvents(this.renderer.domElement);
    controls.update();
    return controls;
  }

  private resize() {
    this.width = Math.max(this.host.clientWidth, 1);
    this.height = Math.max(this.host.clientHeight, 1);
    this.renderer.setSize(this.width, this.height);
    this.depthShading?.setSize(this.width, this.height, this.renderer.getPixelRatio());
    updateProjection(this.camera, this.view, this.width / this.height, this.radius, this.bounds);
    this.dirty = true;
  }

  private animate = () => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.animate);
    this.controls.update();
    if (this.dirty) {
      updateProjection(this.camera, this.view, this.width / this.height, this.radius, this.bounds);
      this.render(this.camera);
      const north = new Vector3(0, 1, 0).transformDirection(this.camera.matrixWorldInverse);
      this.host.parentElement?.style.setProperty(
        '--north-angle',
        `${(Math.atan2(north.x, north.y) * 180) / Math.PI}deg`,
      );
      this.dirty = false;
    }
  };

  setModel(model: ViewerModel, mode: DisplayMode = this.mode): SavedView[] {
    this.featureEdges?.dispose();
    this.restoreLineDepth();
    this.restoreMaterials();
    this.disposeColorMaterials();
    if (this.model) this.scene.remove(this.model.root);
    disposeObject(this.helpers);
    this.helpers.clear();
    this.model = model;
    this.scene.add(model.root);
    this.featureEdges = new FeatureEdges(model.root);
    this.setMode(mode);
    this.bounds.setFromObject(model.root);
    const center = this.bounds.getCenter(new Vector3());
    this.radius = Math.max(this.bounds.getSize(new Vector3()).length() / 2, 0.01);
    const ground = new Mesh(
      new PlaneGeometry(this.radius * 40, this.radius * 40),
      new MeshStandardMaterial({ color: '#e6e8df', roughness: 1 }),
    );
    ground.position.set(center.x, center.y, this.bounds.min.z - this.radius * 0.003);
    ground.receiveShadow = true;
    this.helpers.add(ground);
    this.grid = new GridHelper(this.radius * 5, 40, '#a8b3a4', '#cdd1c5');
    this.grid.rotation.x = Math.PI / 2;
    this.grid.position.copy(ground.position).add(new Vector3(0, 0, this.radius * 0.0005));
    this.grid.visible = false;
    this.helpers.add(this.grid);
    this.sun.position.copy(center).add(new Vector3(-0.8, -0.4, 1.5).multiplyScalar(this.radius));
    this.sun.target.position.copy(center);
    this.fill.position.copy(center).add(new Vector3(1.2, 0.2, 0.7).multiplyScalar(this.radius));
    this.fill.target.position.copy(center);
    const shadow = this.sun.shadow.camera;
    shadow.left = shadow.bottom = -this.radius * 1.5;
    shadow.right = shadow.top = this.radius * 1.5;
    shadow.near = Math.max(this.radius * 0.001, 0.00001);
    shadow.far = this.radius * 6;
    shadow.updateProjectionMatrix();
    this.sun.shadow.normalBias = this.radius * 0.0003;
    const home = fitView(this.bounds, this.width / this.height);
    this.setView(model.defaultView ?? home);
    // Limit synchronous previews for files containing hundreds of named views.
    const views = this.makeThumbnails();
    this.dirty = true;
    return views;
  }

  setView(view: SavedView) {
    this.controls.dispose();
    this.view = view;
    this.camera = createCamera(view, this.width / this.height, this.radius, this.bounds);
    this.controls = this.makeControls();
    this.dirty = true;
  }

  reset() {
    this.setView(this.model?.defaultView ?? fitView(this.bounds, this.width / this.height));
  }
  fit() {
    this.setView(fitView(this.bounds, this.width / this.height));
  }
  getSourceMaterials() {
    return new Map(this.originalMaterials);
  }
  captureView(): SavedView {
    const camera = this.camera,
      m = camera.projectionMatrix.elements;
    const perspective = camera instanceof PerspectiveCamera;
    const frustum = perspective
      ? {
          left: (camera.near * (m[8] - 1)) / m[0],
          right: (camera.near * (m[8] + 1)) / m[0],
          bottom: (camera.near * (m[9] - 1)) / m[5],
          top: (camera.near * (m[9] + 1)) / m[5],
          near: camera.near,
          far: camera.far,
        }
      : {
          left: (-1 - m[12]) / m[0],
          right: (1 - m[12]) / m[0],
          bottom: (-1 - m[13]) / m[5],
          top: (1 - m[13]) / m[5],
          near: camera.near,
          far: camera.far,
        };
    return {
      id: 'proposal-start',
      adaptiveClipping: true,
      name: 'Starting view',
      position: camera.position.toArray(),
      direction: camera.getWorldDirection(new Vector3()).toArray(),
      up: camera.up.toArray(),
      target: this.controls.target.toArray(),
      projection: perspective ? 'perspective' : 'orthographic',
      fov: perspective ? camera.fov : 40,
      frustum,
    };
  }
  zoom(factor: number) {
    if (this.camera instanceof OrthographicCamera)
      this.camera.zoom = Math.min(1000, Math.max(0.01, this.camera.zoom * factor));
    else
      this.camera.position
        .sub(this.controls.target)
        .multiplyScalar(1 / factor)
        .add(this.controls.target);
    this.controls.update();
    this.dirty = true;
    this.onNavigate();
  }

  setLayers(layers: ModelLayer[]) {
    if (this.model) applyLayerVisibility(this.model.root, layers);
    this.dirty = true;
  }
  setGrid(visible: boolean) {
    if (this.grid) this.grid.visible = visible;
    this.dirty = true;
  }
  setMode(mode: DisplayMode) {
    this.mode = mode;
    // Colors is a neutral CAD preview. Filmic exposure and colored studio lights
    // are useful for render materials, but would alter Rhino's display palette.
    const colors = mode === 'colors';
    this.renderer.toneMapping = colors ? NoToneMapping : ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = colors ? 1 : 1.05;
    this.sun.color.set(colors ? '#ffffff' : '#fff7e8');
    this.fill.color.set(colors ? '#ffffff' : '#e5edff');
    this.sky.groundColor.set(colors ? '#707070' : '#b1aaa0');
    // Lambert divides irradiance by PI. Total Colors light stays below PI, so
    // lighting can shade the source color without amplifying or clipping it.
    this.sun.intensity = colors ? Math.PI * 0.32 : 2.5;
    this.fill.intensity = colors ? Math.PI * 0.17 : 1.15;
    this.sky.intensity = colors ? Math.PI * 0.38 : 1.65;
    this.ambient.intensity = colors ? Math.PI * 0.12 : 0.18;
    this.restoreLineDepth();
    this.restoreMaterials();
    if (mode !== 'material')
      this.model?.root.traverse((object) => {
        if (isViewerEdge(object)) return;
        if (
          mode === 'colors' &&
          (object instanceof Mesh || object instanceof Line || object instanceof Points)
        ) {
          let material = this.colorMaterials.get(object);
          if (!material) {
            material = createDisplayMaterial(object, this.model!.layers);
            if (material) this.colorMaterials.set(object, material);
          }
          if (material) {
            this.originalMaterials.set(object, object.material);
            object.material = material;
          }
        } else if (object instanceof Mesh) {
          this.originalMaterials.set(object, object.material);
          object.material = mode === 'clay' ? this.clay : this.wire;
        }
      });
    if (this.model) this.restoreLineDepth = applyLineworkDepth(this.model.root);
    this.featureEdges?.update(this.depthEnabled && mode !== 'wireframe');
    this.dirty = true;
  }
  setDepthShading(enabled: boolean) {
    this.depthEnabled = enabled;
    this.featureEdges?.update(enabled && this.mode !== 'wireframe');
    this.dirty = true;
  }
  private render(camera: PerspectiveCamera | OrthographicCamera) {
    if (this.depthShading && this.depthEnabled && this.mode !== 'wireframe')
      this.depthShading.render(camera, this.radius);
    else this.renderer.render(this.scene, camera);
  }
  private restoreMaterials() {
    for (const [mesh, material] of this.originalMaterials) mesh.material = material;
    this.originalMaterials.clear();
  }
  private disposeColorMaterials() {
    for (const value of this.colorMaterials.values())
      for (const material of Array.isArray(value) ? value : [value]) material.dispose();
    this.colorMaterials.clear();
  }

  private makeThumbnails() {
    return (
      this.model?.views.map((view, index) => ({
        ...view,
        thumbnail: index < 12 ? this.thumbnail(view) : undefined,
      })) ?? []
    );
  }

  private thumbnail(view: SavedView) {
    const camera = createCamera(view, 1.6, this.radius, this.bounds);
    this.renderer.setSize(240, 150, false);
    this.depthShading?.setSize(240, 150, 1);
    this.render(camera);
    const result = this.renderer.domElement.toDataURL('image/webp', 0.75);
    this.renderer.setSize(this.width, this.height, false);
    this.depthShading?.setSize(this.width, this.height, this.renderer.getPixelRatio());
    return result;
  }

  dispose() {
    this.disposed = true;
    if (DefaultLoadingManager.onLoad === this.onAssetsLoaded)
      DefaultLoadingManager.onLoad = this.previousAssetLoad;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.controls.dispose();
    this.restoreLineDepth();
    this.restoreMaterials();
    this.disposeColorMaterials();
    this.featureEdges?.dispose();
    if (this.model) this.scene.remove(this.model.root);
    disposeObject(this.helpers);
    this.sun.shadow.map?.dispose();
    this.clay.dispose();
    this.wire.dispose();
    this.depthShading?.dispose();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.scene.background = new Color('#eaece5');
  }
}
