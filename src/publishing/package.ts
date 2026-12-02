import {
  Box3,
  Color,
  Group,
  Line,
  LoadingManager,
  Material,
  Mesh,
  Object3D,
  Points,
  Texture,
  Vector3,
} from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  manifestSchema,
  type ProposalManifest,
  type ProposalRendering,
} from '../../shared/manifest';
import { disposeObject, layerVisibility } from '../viewer/model';
import { isViewerEdge } from '../viewer/FeatureEdges';
import type { DisplayMode, ModelLayer, SavedView, ViewerModel } from '../viewer/types';

export type PublishSnapshot = {
  model: ViewerModel;
  layers: ModelLayer[];
  views: SavedView[];
  renderings: ProposalRendering[];
  mode: DisplayMode;
  camera: SavedView;
  sourceMaterials: Map<Object3D, Material | Material[]>;
};
export type PreparedProposal = {
  manifest: ProposalManifest;
  assets: { id: string; blob: Blob }[];
  model: ViewerModel;
  renderings: ProposalRendering[];
};
const renderable = (object: Object3D): object is Mesh | Line | Points =>
  object instanceof Mesh || object instanceof Line || object instanceof Points;

// Copies own their resources; cleanup cannot dispose the working model.
// Export only selected geometry and presentation metadata, never raw Rhino user data.
export function publicationScene(snapshot: PublishSnapshot, layers: ModelLayer[]) {
  const visible = layerVisibility(layers),
    materials = new Map<Material, Material>();
  const cloneMaterial = (source: Material) => {
    const cached = materials.get(source);
    if (cached) return cached;
    const copy = source.clone();
    copy.userData = {};
    copy.name = '';
    for (const [key, value] of Object.entries(copy))
      if (value instanceof Texture) {
        const texture = value.clone();
        texture.userData = {};
        (copy as unknown as Record<string, unknown>)[key] = texture;
      }
    materials.set(source, copy);
    return copy;
  };
  function clone(source: Object3D): Object3D | undefined {
    if (isViewerEdge(source)) return;
    const index = source.userData.layerIndex;
    if (
      source.userData.sourceHidden === true ||
      (typeof index === 'number' ? !visible.get(index) : !source.visible)
    )
      return;
    const copy = source.clone(false),
      rgb = source.userData.attributes?.drawColor;
    copy.userData = {
      publicationId: source.userData.attributes?.id ?? source.userData.publicationId ?? source.uuid,
      ...(typeof index === 'number' ? { layerIndex: index } : {}),
      ...(rgb && [rgb.r, rgb.g, rgb.b].every((v) => typeof v === 'number' && v >= 0 && v <= 255)
        ? { attributes: { drawColor: { r: rgb.r, g: rgb.g, b: rgb.b } } }
        : {}),
    };
    copy.visible = true;
    if (renderable(copy) && renderable(source)) {
      copy.geometry = source.geometry.clone();
      copy.geometry.userData = {};
      copy.geometry.name = '';
      const original = snapshot.sourceMaterials.get(source) ?? source.material;
      copy.material = Array.isArray(original)
        ? original.map(cloneMaterial)
        : cloneMaterial(original);
    }
    for (const child of source.children) {
      const next = clone(child);
      if (next) copy.add(next);
    }
    return copy;
  }
  const root = new Group(),
    selected = clone(snapshot.model.root);
  if (selected) root.add(selected);
  return root;
}
export function cleanCamera(view: SavedView): SavedView {
  return {
    id: view.id,
    name: view.name,
    position: [...view.position],
    direction: [...view.direction],
    up: [...view.up],
    target: view.target ? [...view.target] : undefined,
    projection: view.projection,
    fov: view.fov,
    height: view.height,
    frustum: view.frustum ? { ...view.frustum } : undefined,
    adaptiveClipping: view.adaptiveClipping,
  };
}
export function publicationLayers(layers: ModelLayer[]): ModelLayer[] {
  const visibility = layerVisibility(layers);
  const selected = layers.filter((layer) => visibility.get(layer.index));
  const ids = new Set(selected.map((layer) => layer.id));
  return selected.map((layer) => ({
    ...layer,
    color: `#${new Color(layer.color).getHexString()}`,
    parentId: layer.parentId && ids.has(layer.parentId) ? layer.parentId : undefined,
  }));
}
export async function loadPackageModel(
  bytes: ArrayBuffer,
  manifest: ProposalManifest,
): Promise<ViewerModel> {
  const manager = new LoadingManager();
  manager.setURLModifier((url) => {
    if (!url.startsWith('blob:')) throw new Error('External model resources are not allowed.');
    return url;
  });
  const gltf = await new GLTFLoader(manager).parseAsync(bytes, '');
  const root = new Group();
  root.add(gltf.scene);
  let objectCount = 0,
    triangleCount = 0;
  const counts = new Map<number, number>();
  const walk = (object: Object3D, parent?: Object3D) => {
    if (
      typeof object.userData.layerIndex !== 'number' &&
      typeof parent?.userData.layerIndex === 'number'
    )
      object.userData.layerIndex = parent.userData.layerIndex;
    if (!object.userData.attributes?.drawColor && parent?.userData.attributes?.drawColor)
      object.userData.attributes = { drawColor: parent.userData.attributes.drawColor };
    if (renderable(object)) {
      objectCount++;
      const index = object.userData.layerIndex;
      if (typeof index === 'number') counts.set(index, (counts.get(index) ?? 0) + 1);
      if (object instanceof Mesh) {
        object.castShadow = true;
        object.receiveShadow = false;
        triangleCount +=
          (object.geometry.index?.count ?? object.geometry.attributes.position?.count ?? 0) / 3;
      }
    }
    for (const child of object.children) walk(child, object);
  };
  walk(root);
  if (!objectCount || new Box3().setFromObject(root).isEmpty()) {
    disposeObject(root);
    throw new Error('The proposal contains no displayable geometry.');
  }
  return {
    root,
    name: manifest.title,
    byteSize: bytes.byteLength,
    units: manifest.units,
    isExample: false,
    layers: manifest.layers.map((l) => ({ ...l, count: counts.get(l.index) ?? 0 })),
    views: manifest.views,
    warnings: [],
    objectCount,
    triangleCount,
    defaultView: manifest.defaultView,
    defaultMode: manifest.displayMode,
  };
}
export async function prepareProposal(
  snapshot: PublishSnapshot,
  options: {
    title: string;
    description: string;
    layers: ModelLayer[];
    views: SavedView[];
    defaultView: SavedView;
  },
  progress: (message: string) => void,
): Promise<PreparedProposal> {
  progress('Preparing selected geometry…');
  await new Promise((resolve) => setTimeout(resolve, 0));
  const selected = publicationScene(snapshot, options.layers),
    expected = new Box3().setFromObject(selected);
  if (expected.isEmpty()) {
    disposeObject(selected);
    throw new Error('Select at least one layer containing visible geometry.');
  }
  let bytes: ArrayBuffer;
  try {
    bytes = (await new GLTFExporter().parseAsync(selected, {
      binary: true,
      onlyVisible: true,
    })) as ArrayBuffer;
  } finally {
    disposeObject(selected);
  }
  if (bytes.byteLength > 250 * 1024 * 1024)
    throw new Error('The prepared model exceeds 250 MB. Publish fewer layers.');
  const modelAssetId = crypto.randomUUID();
  const assets: PreparedProposal['assets'] = [
    { id: modelAssetId, blob: new Blob([bytes], { type: 'model/gltf-binary' }) },
  ];
  const views = options.views.map(cleanCamera),
    renderings: ProposalManifest['renderings'] = [];
  for (const rendering of snapshot.renderings) {
    const response = await fetch(rendering.url);
    if (!response.ok) throw new Error(`Could not read rendering ${rendering.name}.`);
    const blob = await response.blob(),
      assetId = crypto.randomUUID();
    assets.push({ id: assetId, blob });
    renderings.push({
      id: rendering.id,
      name: rendering.name,
      assetId,
      viewId: views.some((v) => v.id === rendering.viewId) ? rendering.viewId : undefined,
    });
  }
  const manifest = manifestSchema.parse({
    schemaVersion: 1,
    title: options.title,
    description: options.description,
    units: snapshot.model.units,
    upAxis: 'Z',
    modelAssetId,
    displayMode: snapshot.mode,
    defaultView: cleanCamera(options.defaultView),
    views,
    layers: publicationLayers(options.layers),
    renderings,
  });
  progress('Checking the exported proposal…');
  const model = await loadPackageModel(bytes, manifest);
  const actual = new Box3().setFromObject(model.root),
    tolerance = Math.max(expected.getSize(new Vector3()).length() * 0.00001, 0.00001);
  if (
    actual.min.distanceTo(expected.min) > tolerance ||
    actual.max.distanceTo(expected.max) > tolerance
  ) {
    disposeObject(model.root);
    throw new Error('The exported geometry changed bounds. Review the model before publishing.');
  }
  return {
    manifest,
    assets,
    model,
    renderings: snapshot.renderings.map((r) => ({
      ...r,
      viewId: renderings.find((v) => v.id === r.id)?.viewId,
    })),
  };
}
