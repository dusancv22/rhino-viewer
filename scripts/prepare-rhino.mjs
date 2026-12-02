import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const source = dirname(require.resolve('rhino3dm'));
const destination = resolve('public/rhino');
await mkdir(destination, { recursive: true });
for (const file of ['rhino3dm.js', 'rhino3dm.wasm']) {
  await copyFile(resolve(source, file), resolve(destination, file));
}

// Keep Three's pinned worker implementation, but serve it from its own URL so
// Rhino's Embind code-generation permission can be confined to worker responses.
const loaderPath = require.resolve('three/addons/loaders/3DMLoader.js');
const loaderSource = await readFile(loaderPath, 'utf8');
const workerStart = loaderSource.indexOf('function Rhino3dmWorker() {');
const workerEnd = loaderSource.lastIndexOf('export { Rhino3dmLoader };');
if (workerStart < 0 || workerEnd <= workerStart)
  throw new Error('Review the pinned Three.js worker extraction before upgrading.');
const license = await readFile(resolve(dirname(loaderPath), '../../../LICENSE'), 'utf8');
await writeFile(
  resolve(destination, 'geometry.worker.js'),
  `/* Generated from Three.js 3DMLoader.\n${license}\n*/\nimportScripts('/rhino/rhino3dm.js');\n${loaderSource.slice(workerStart, workerEnd)}\nRhino3dmWorker();\n`,
);
