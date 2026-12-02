import {
  manifestSchema,
  type ProposalManifest,
  type ProposalRendering,
} from '../../shared/manifest';
import { loadPackageModel } from './package';
import { disposeObject } from '../viewer/model';

export type Owner = { id: string; email: string };
export type Project = {
  id: string;
  title: string;
  description: string;
  revision_count: number;
  updated_at: string;
};
export type ProjectDetail = {
  project: Pick<Project, 'id' | 'title' | 'description'>;
  revisions: { id: string; number: number; status: string; published_at: string }[];
  links: {
    id: string;
    revision_id: string;
    label: string;
    number: number;
    expires_at: string | null;
    revoked_at: string | null;
  }[];
};
export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; token?: string; signal?: AbortSignal } = {},
): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: options.method ?? 'GET',
    signal: options.signal,
    headers: {
      'X-Rhino-Request': '1',
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? 'The server is unavailable. Please try again.');
  return result as T;
}
export function uploadAsset(
  revisionId: string,
  asset: { id: string; blob: Blob },
  onProgress: (percent: number) => void,
  signal: AbortSignal,
) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest(),
      abort = () => request.abort();
    if (signal.aborted) return reject(new DOMException('Upload cancelled.', 'AbortError'));
    signal.addEventListener('abort', abort, { once: true });
    request.open('PUT', `/api/revisions/${revisionId}/assets/${asset.id}`);
    request.setRequestHeader('Content-Type', asset.blob.type);
    request.setRequestHeader('X-Rhino-Request', '1');
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => {
      signal.removeEventListener('abort', abort);
      if (request.status >= 200 && request.status < 300) resolve();
      else {
        let message = 'Upload failed. Please try again.';
        try {
          message = JSON.parse(request.responseText).error ?? message;
        } catch {
          /* Proxy errors may be HTML. */
        }
        reject(new Error(message));
      }
    };
    request.onerror = () => {
      signal.removeEventListener('abort', abort);
      reject(new Error('Connection interrupted during upload. Please try again.'));
    };
    request.onabort = () => {
      signal.removeEventListener('abort', abort);
      reject(new DOMException('Upload cancelled.', 'AbortError'));
    };
    request.send(asset.blob);
  });
}
export async function fetchProposal(
  revisionId: string | undefined,
  token: string | undefined,
  signal: AbortSignal,
) {
  const data = await api<{ number: number; manifest: ProposalManifest }>(
    revisionId ? `/revisions/${revisionId}` : '/shared',
    { token, signal },
  );
  const manifest = manifestSchema.parse(data.manifest),
    prefix = revisionId ? `/api/revisions/${revisionId}/assets` : '/api/shared/assets';
  const fetchAsset = async (id: string) => {
    const response = await fetch(`${prefix}/${id}`, {
      signal,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok)
      throw new Error(
        'This proposal asset is unavailable. The link may have expired or been revoked.',
      );
    return response;
  };
  const model = await loadPackageModel(
    await (await fetchAsset(manifest.modelAssetId)).arrayBuffer(),
    manifest,
  );
  const renderings: ProposalRendering[] = [],
    urls: string[] = [];
  try {
    for (const image of manifest.renderings) {
      const blob = await (await fetchAsset(image.assetId)).blob(),
        url = URL.createObjectURL(blob);
      urls.push(url);
      renderings.push({ id: image.id, name: image.name, url, viewId: image.viewId });
    }
    if (signal.aborted) throw new DOMException('Cancelled.', 'AbortError');
    return {
      model,
      renderings,
      description: manifest.description,
      number: data.number,
      dispose: () => {
        for (const url of urls) URL.revokeObjectURL(url);
      },
    };
  } catch (error) {
    disposeObject(model.root);
    for (const url of urls) URL.revokeObjectURL(url);
    throw error;
  }
}
