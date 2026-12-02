import type { ImportProgress } from './types';

export function readModelFile(
  file: File,
  signal: AbortSignal,
  progress: (value: ImportProgress) => void,
): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const onAbort = () => reader.abort();
    const cleanup = () => signal.removeEventListener('abort', onAbort);
    reader.onprogress = (event) =>
      progress({
        stage: 'Reading your model',
        percent: event.lengthComputable
          ? Math.round((event.loaded / event.total) * 100)
          : undefined,
      });
    reader.onload = () => {
      cleanup();
      resolve(reader.result as ArrayBuffer);
    };
    reader.onerror = () => {
      cleanup();
      reject(new Error('This file could not be read. Try opening it again.'));
    };
    reader.onabort = () => {
      cleanup();
      reject(new DOMException('Import cancelled', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) {
      cleanup();
      reject(new DOMException('Import cancelled', 'AbortError'));
      return;
    }
    reader.readAsArrayBuffer(file);
  });
}
