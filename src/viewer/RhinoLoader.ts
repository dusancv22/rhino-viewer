import { Rhino3dmLoader } from 'three/addons/loaders/3DMLoader.js';

/** Use a static worker with its own CSP instead of the upstream blob worker. */
export class RhinoLoader extends Rhino3dmLoader {
  private libraryReady?: Promise<void>;

  // Internal hook in the pinned Three.js 0.185.1 loader. Keep geometry decoding
  // and the worker protocol upstream; only replace the worker bootstrap.
  _initLibrary() {
    return (this.libraryReady ??= fetch('/rhino/rhino3dm.wasm')
      .then((response) => {
        if (!response.ok) throw new Error('The Rhino geometry reader could not be loaded.');
        return response.arrayBuffer();
      })
      .then((wasmBinary) => {
        Reflect.set(this, 'libraryConfig', { wasmBinary });
        Reflect.set(this, 'workerSourceURL', '/rhino/geometry.worker.js');
      }));
  }
}
