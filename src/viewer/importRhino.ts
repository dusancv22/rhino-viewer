import { Box3, Group, Mesh, Vector3 } from 'three';
import { RhinoLoader } from './RhinoLoader';
import { readModelFile } from './readModelFile';
import { validFrustum, validVector } from './camera';
import { applyLayerVisibility, disposeObject } from './model';
import type { ImportProgress, ImportWarning, ModelLayer, SavedView, ViewerModel } from './types';

type Metadata = {
  views: (SavedView & { twoPoint?: boolean })[];
  layers: ModelLayer[];
  warnings: ImportWarning[];
  units: string;
  sourceObjects: number;
  hiddenIds: string[];
};
const abortError = () => new DOMException('Import cancelled', 'AbortError');

function disposeLoader(loader: RhinoLoader) {
  loader.dispose();
  // The pinned upstream dispose() stops workers but leaves its generated URL.
  const workerUrl: unknown = Reflect.get(loader, 'workerSourceURL');
  if (typeof workerUrl === 'string' && workerUrl.startsWith('blob:')) {
    URL.revokeObjectURL(workerUrl);
    Reflect.set(loader, 'workerSourceURL', '');
  }
}

function readMetadata(
  buffer: ArrayBuffer,
  signal: AbortSignal,
): Promise<{ buffer: ArrayBuffer; metadata: Metadata }> {
  return new Promise((resolve, reject) => {
    const worker = new Worker('/rhino-metadata.worker.js');
    const cleanup = () => {
      worker.terminate();
      signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      cleanup();
      reject(abortError());
    };
    worker.onmessage = ({ data }) => {
      cleanup();
      data.error ? reject(new Error(data.error)) : resolve(data);
    };
    worker.onerror = () => {
      cleanup();
      reject(new Error('The Rhino reader could not start. Reload the page and try again.'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) {
      onAbort();
      return;
    }
    worker.postMessage(buffer, [buffer]);
  });
}

export async function importRhino(
  file: File,
  signal: AbortSignal,
  progress: (value: ImportProgress) => void,
): Promise<ViewerModel> {
  if (!file.name.toLowerCase().endsWith('.3dm'))
    throw new Error('Choose a Rhino .3dm file to open this model.');
  if (!file.size) throw new Error('This file is empty. Choose a saved Rhino model.');
  if (file.size > 250 * 1024 * 1024)
    throw new Error(
      'This preview supports files up to 250 MB. Export a smaller selection from Rhino and try again.',
    );
  const start = performance.now();
  progress({ stage: 'Reading your model', percent: 0 });
  const bytes = await readModelFile(file, signal, progress);
  if (
    new TextDecoder().decode(new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 24))) !==
    '3D Geometry File Format '
  )
    throw new Error('This file is not a valid Rhino model. Open it in Rhino and save it as .3dm.');
  progress({ stage: 'Reading layers and saved views' });
  const { buffer, metadata } = await readMetadata(bytes, signal);
  if (signal.aborted) throw abortError();
  progress({ stage: 'Preparing model geometry' });
  const loader = new RhinoLoader();
  loader.setWorkerLimit(1);
  let root: Group | undefined;
  try {
    const object = await new Promise<import('three').Object3D>((resolve, reject) => {
      const onAbort = () => {
        disposeLoader(loader);
        reject(abortError());
      };
      signal.addEventListener('abort', onAbort, { once: true });
      loader.parse(
        buffer,
        (result) => {
          signal.removeEventListener('abort', onAbort);
          if (signal.aborted) {
            disposeObject(result);
            disposeLoader(loader);
            reject(abortError());
          } else resolve(result);
        },
        (error) => {
          signal.removeEventListener('abort', onAbort);
          reject(error);
        },
      );
    });
    root = new Group();
    root.add(object);
    const hidden = new Set(metadata.hiddenIds);
    let objectCount = 0;
    let triangleCount = 0;
    root.traverse((child) => {
      const attributes = child.userData.attributes;
      if (attributes) {
        child.userData.layerIndex = attributes.layerIndex;
        child.userData.sourceHidden = hidden.has(attributes.id);
        const layer = metadata.layers.find((value) => value.index === attributes.layerIndex);
        if (layer) layer.count++;
        objectCount++;
      }
      if (child instanceof Mesh) {
        triangleCount +=
          (child.geometry.index?.count ?? child.geometry.attributes.position?.count ?? 0) / 3;
        child.castShadow = true;
        // Imported units and surface tolerances vary; avoid self-shadow acne.
        child.receiveShadow = false;
      }
    });
    root.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(root);
    if (bounds.isEmpty() || !Number.isFinite(bounds.getSize(new Vector3()).length()))
      throw new Error(
        'No displayable geometry was found. Generate render meshes in Rhino, save the file without Save Small, and try again.',
      );
    const warnings = [...metadata.warnings];
    const loaderWarnings = (object.userData.warnings ?? []) as {
      message?: string;
      type?: string;
    }[];
    const grouped = new Map<string, number>();
    for (const warning of loaderWarnings) {
      const message = warning.message || warning.type || 'Unsupported model content';
      grouped.set(message, (grouped.get(message) ?? 0) + 1);
    }
    for (const [message, count] of grouped)
      warnings.push({ message: message.replace(/^THREE\.3DMLoader:\s*/, ''), count });
    if (metadata.sourceObjects > objectCount)
      warnings.push({
        message: 'Some source objects may be missing.',
        detail: `${metadata.sourceObjects} source objects and ${objectCount} displayed objects. Check unsupported geometry and saved render meshes; block instances can also affect these counts.`,
      });
    const views = metadata.views
      .filter((view) => {
        const valid =
          validVector(view.position) &&
          validVector(view.direction) &&
          new Vector3().fromArray(view.direction).lengthSq() > 0 &&
          validVector(view.up) &&
          new Vector3().fromArray(view.up).lengthSq() > 0;
        if (!valid)
          warnings.push({
            message: `Saved view "${view.name}" has an invalid camera and was skipped.`,
          });
        return valid;
      })
      .map((view, index) => {
        if (!validFrustum(view.frustum)) {
          warnings.push({
            message: `Saved view "${view.name}" uses approximate framing.`,
            detail: 'Its original camera frustum could not be read.',
          });
          view.frustum = undefined;
        }
        if (view.twoPoint)
          warnings.push({
            message: `Review two-point view "${view.name}".`,
            detail:
              'The saved camera and frustum are preserved, but navigating the view uses standard orbit controls.',
          });
        return { ...view, id: `rhino-view-${index}` };
      });
    applyLayerVisibility(root, metadata.layers);
    return {
      root,
      name: file.name.replace(/\.3dm$/i, ''),
      fileName: file.name,
      byteSize: file.size,
      isExample: false,
      units: metadata.units,
      layers: metadata.layers,
      views,
      warnings,
      objectCount,
      triangleCount,
      importMs: performance.now() - start,
    };
  } catch (error) {
    if (root) disposeObject(root);
    if (error instanceof Error) throw error;
    throw new Error('The model could not be prepared. Try saving a fresh copy in Rhino.');
  } finally {
    disposeLoader(loader);
  }
}
