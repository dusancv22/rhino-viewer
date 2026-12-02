import { importRhino } from './importRhino';
import { import3ds } from './import3ds';
import type { ImportProgress, ViewerModel } from './types';

export async function importModel(
  file: File,
  signal: AbortSignal,
  progress: (value: ImportProgress) => void,
): Promise<ViewerModel> {
  if (signal.aborted) throw new DOMException('Import cancelled', 'AbortError');
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension === '3dm') return importRhino(file, signal, progress);
  if (extension === '3ds') return import3ds(file, signal, progress);
  throw new Error('Choose a Rhino .3dm or 3D Studio .3ds file to open this model.');
}
