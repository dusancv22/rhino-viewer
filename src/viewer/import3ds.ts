import { Box3, Group, Mesh, MeshPhongMaterial, Vector3 } from 'three';
import { applyLayerVisibility, disposeObject } from './model';
import { readModelFile } from './readModelFile';
import { prepare3ds, StudioLoader } from './StudioLoader';
import type { ImportProgress, ModelLayer, ViewerModel } from './types';

export function parse3ds(bytes: ArrayBuffer, fileName: string): ViewerModel {
  const start = performance.now();
  const maps = prepare3ds(bytes);
  const loader = new StudioLoader();
  let root: Group | undefined;
  try {
    root = loader.parse(bytes, '');
    const layers: ModelLayer[] = [];
    let triangleCount = 0;
    root.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      const position = object.geometry.getAttribute('position');
      const index = object.geometry.index;
      if (!position || !index || !index.count) {
        object.visible = false;
        object.userData.sourceHidden = true;
        return;
      }
      for (const value of position.array)
        if (!Number.isFinite(value))
          throw new Error('The 3DS model contains invalid vertex coordinates.');
      for (const value of index.array)
        if (value >= position.count) throw new Error('The 3DS model contains invalid mesh faces.');
      const material = (
        Array.isArray(object.material) ? object.material[0] : object.material
      ) as MeshPhongMaterial;
      const layerIndex = layers.length;
      layers.push({
        id: `3ds-object-${layerIndex}`,
        index: layerIndex,
        name: object.name || `Object ${layerIndex + 1}`,
        color: `#${material.color.getHexString()}`,
        visible: true,
        count: 1,
      });
      object.userData.layerIndex = layerIndex;
      object.castShadow = true;
      object.receiveShadow = false;
      triangleCount += index.count / 3;
    });
    root.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(root);
    if (
      !triangleCount ||
      bounds.isEmpty() ||
      !Number.isFinite(bounds.getSize(new Vector3()).length())
    )
      throw new Error(
        'No displayable geometry was found in this 3DS file. Export a model containing meshes.',
      );
    applyLayerVisibility(root, layers);
    return {
      root,
      name: fileName.replace(/\.3ds$/i, ''),
      fileName,
      byteSize: bytes.byteLength,
      isExample: false,
      units: 'Unspecified',
      layers,
      views: [],
      warnings: [
        {
          message: '3DS mesh import',
          detail:
            'Named objects appear in Layers. Cameras, lights, animation, and smoothing groups are not imported. Units are unspecified; the file master scale is preserved.',
        },
        ...(maps
          ? [
              {
                message: 'External textures were not imported.',
                detail:
                  'This .3ds file refers to separate image files. Basic material colors are shown instead.',
                count: maps,
              },
            ]
          : []),
      ],
      objectCount: layers.length,
      triangleCount,
      importMs: performance.now() - start,
      defaultMode: 'material',
    };
  } catch (error) {
    const partial = root ?? new Group();
    if (!root) for (const mesh of loader.meshes) partial.add(mesh);
    disposeObject(partial);
    for (const material of Object.values(loader.materials)) material.dispose();
    if (error instanceof Error && !(error instanceof RangeError) && !(error instanceof TypeError))
      throw error;
    throw new Error('This file is not a valid 3DS model. Export a fresh .3ds file and try again.');
  }
}

export async function import3ds(
  file: File,
  signal: AbortSignal,
  progress: (value: ImportProgress) => void,
): Promise<ViewerModel> {
  if (!file.size) throw new Error('This file is empty. Choose a saved 3DS model.');
  if (file.size > 250 * 1024 * 1024)
    throw new Error(
      'This preview supports files up to 250 MB. Export a smaller selection and try again.',
    );
  const start = performance.now();
  progress({ stage: 'Reading your model', percent: 0 });
  const bytes = await readModelFile(file, signal, progress);
  progress({ stage: 'Preparing 3DS geometry' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  if (signal.aborted) throw new DOMException('Import cancelled', 'AbortError');
  const model = parse3ds(bytes, file.name);
  model.importMs = performance.now() - start;
  return model;
}
