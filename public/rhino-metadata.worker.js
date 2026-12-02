/* Read camera methods that Three.js's generic property extraction omits. */
importScripts('/rhino/rhino3dm.js');

self.onmessage = async ({ data: buffer }) => {
  let doc;
  try {
    const rhino = await rhino3dm({ locateFile: (name) => '/rhino/' + name });
    doc = rhino.File3dm.fromByteArray(new Uint8Array(buffer));
    if (!doc) throw new Error('This file could not be read as a Rhino model.');
    const views = [];
    const warnings = [];
    for (let i = 0; i < doc.namedViews().count; i++) {
      const view = doc.namedViews().get(i);
      const viewport = view.getViewport();
      views.push({
        id: viewport.id || 'view-' + i,
        name: view.name || 'View ' + (i + 1),
        position: viewport.cameraLocation,
        direction: viewport.cameraDirection,
        up: viewport.cameraUp,
        target: viewport.targetPoint,
        projection: viewport.isParallelProjection ? 'orthographic' : 'perspective',
        twoPoint: viewport.isTwoPointPerspectiveProjection,
        frustum: viewport.getFrustum(),
        fov: 45,
      });
      // Viewports and object properties can be borrowed WASM handles. This
      // short-lived worker releases the entire WASM instance when terminated.
    }
    const layers = [];
    for (let i = 0; i < doc.layers().count; i++) {
      const layer = doc.layers().get(i);
      const { r, g, b } = layer.color;
      layers.push({
        id: layer.id,
        index: layer.index,
        name: layer.name,
        parentId: layer.parentLayerId,
        visible: layer.visible,
        color: `rgb(${r}, ${g}, ${b})`,
        count: 0,
      });
    }
    let sourceObjects = 0;
    let instanceCount = 0;
    const hiddenIds = [];
    for (let i = 0; i < doc.objects().count; i++) {
      const object = doc.objects().get(i);
      const attributes = object.attributes();
      const geometry = object.geometry();
      if (!attributes.isInstanceDefinitionObject) sourceObjects++;
      if (geometry.objectType === rhino.ObjectType.InstanceReference) instanceCount++;
      if (attributes.visible === false) hiddenIds.push(attributes.id);
    }
    if (instanceCount)
      warnings.push({
        message: 'Review block geometry and visibility.',
        detail:
          'The current Rhino loader has limited support for nested blocks and reference-layer visibility. Compare blocks with the original Rhino model.',
        count: instanceCount,
      });
    const unitValue = doc.settings().modelUnitSystem;
    const units =
      Object.keys(rhino.UnitSystem).find(
        (key) => rhino.UnitSystem[key]?.value === unitValue.value,
      ) || 'Model units';
    doc.delete();
    doc = undefined;
    self.postMessage(
      { buffer, metadata: { views, layers, warnings, units, sourceObjects, hiddenIds } },
      [buffer],
    );
  } catch (error) {
    doc?.delete();
    self.postMessage({
      error: error instanceof Error ? error.message : 'Could not read the Rhino file.',
    });
  }
};
