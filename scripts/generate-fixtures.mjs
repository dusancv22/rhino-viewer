import { mkdir, writeFile } from 'node:fs/promises';
import { BoxGeometry } from 'three';
import init from 'rhino3dm';

const rhino = await init();
await mkdir('tests/generated', { recursive: true });

function createDocument() {
  const doc = new rhino.File3dm();
  doc.settings().modelUnitSystem = rhino.UnitSystem.Meters;
  const architecture = new rhino.Layer();
  architecture.name = 'Architecture';
  architecture.color = { r: 187, g: 182, b: 169, a: 255 };
  doc.layers().add(architecture);
  const roof = new rhino.Layer();
  roof.name = 'Roof';
  roof.parentLayerId = doc.layers().get(0).id;
  roof.color = { r: 80, g: 110, b: 90, a: 255 };
  doc.layers().add(roof);
  return doc;
}
function addBox(doc, name, size, position, layerIndex, visible = true, scale = 1, overrides = {}) {
  const geometry = new BoxGeometry(...size);
  const mesh = new rhino.Mesh();
  const vertices = geometry.attributes.position;
  for (let i = 0; i < vertices.count; i++)
    mesh
      .vertices()
      .add(
        (vertices.getX(i) + position[0]) * scale,
        (vertices.getY(i) + position[1]) * scale,
        (vertices.getZ(i) + position[2]) * scale,
      );
  for (let i = 0; i < geometry.index.count; i += 3)
    mesh
      .faces()
      .addTriFace(geometry.index.getX(i), geometry.index.getX(i + 1), geometry.index.getX(i + 2));
  mesh.normals().computeNormals();
  const attributes = new rhino.ObjectAttributes();
  attributes.name = name;
  attributes.layerIndex = layerIndex;
  attributes.visible = visible;
  Object.assign(attributes, overrides);
  doc.objects().add(mesh, attributes);
  mesh.delete();
  attributes.delete();
  geometry.dispose();
}
function addView(doc, name, position, direction, parallel, frustum, up = [0, 0, 1], scale = 1) {
  const view = new rhino.ViewInfo();
  view.name = name;
  const viewport = view.getViewport();
  viewport.setCameraLocation(position.map((value) => value * scale));
  viewport.setCameraDirection(direction);
  viewport.setCameraUp(up);
  viewport.isParallelProjection = parallel;
  viewport.setFrustum(...frustum.map((value) => value * scale));
  view.setViewport(viewport);
  doc.namedViews().add(view);
  // getViewport() exposes a borrowed view; do not destroy it independently.
}

for (const scale of [1, 1000]) {
  const doc = createDocument();
  doc.settings().modelUnitSystem =
    scale === 1 ? rhino.UnitSystem.Meters : rhino.UnitSystem.Millimeters;
  addBox(doc, 'Floor', [10, 6, 0.2], [0, 0, 0], 0, true, scale);
  addBox(doc, 'Rear wall', [10, 0.2, 3], [0, 3, 1.5], 0, true, scale);
  addBox(doc, 'West wall', [0.2, 6, 3], [-5, 0, 1.5], 0, true, scale);
  addBox(doc, 'East wall', [0.2, 6, 3], [5, 0, 1.5], 0, true, scale);
  addBox(doc, 'Roof slab', [11, 7, 0.25], [0, 0, 3.125], 1, true, scale);
  addBox(doc, 'Hidden reference', [1, 1, 1], [4, 0, 1], 0, false, scale);
  addView(
    doc,
    'Exterior perspective',
    [17, -21, 15],
    [-17, 21, -13.5],
    false,
    [-0.5, 0.5, -0.32, 0.32, 1, 1000],
    [0, 0, 1],
    scale,
  );
  addView(
    doc,
    'Interior perspective',
    [0, -2, 1.6],
    [0, 1, 0],
    false,
    [-0.07, 0.07, -0.045, 0.045, 0.1, 1000],
    [0, 0, 1],
    scale,
  );
  addView(
    doc,
    'Plan view',
    [0, 0, 30],
    [0, 0, -1],
    true,
    [-9, 9, -6, 6, 0.1, 1000],
    [0, 1, 0],
    scale,
  );
  await writeFile(
    `tests/generated/compatibility${scale === 1 ? '' : '-mm'}.3dm`,
    doc.toByteArray(),
  );
  const probe = doc.namedViews().get(0).getViewport();
  console.log(
    JSON.stringify({
      namedViews: doc.namedViews().count,
      frustum: probe.getFrustum(),
      direction: probe.cameraDirection,
      units: Object.keys(rhino.UnitSystem).find(
        (key) => rhino.UnitSystem[key]?.value === doc.settings().modelUnitSystem.value,
      ),
    }),
  );
  doc.delete();
}

// Coplanar drawing lines deliberately share the floor's exact top elevation.
for (const scale of [1, 1000]) {
  const doc = new rhino.File3dm();
  doc.settings().modelUnitSystem =
    scale === 1 ? rhino.UnitSystem.Meters : rhino.UnitSystem.Millimeters;
  for (const name of ['Floor', 'Furniture', '2D drawing']) {
    const layer = new rhino.Layer();
    layer.name = name;
    layer.color = { r: 180, g: 180, b: 180, a: 255 };
    doc.layers().add(layer);
  }
  addBox(doc, 'Floor slab', [10, 6, 0.2], [0, 0, -0.1], 0, true, scale);
  addBox(doc, 'Occluding cabinet', [2, 2, 1.5], [0, 0, 0.75], 1, true, scale);
  function addLine(name, from, to, color) {
    const line = new rhino.LineCurve(
      from.map((v) => v * scale),
      to.map((v) => v * scale),
    );
    const attributes = new rhino.ObjectAttributes();
    attributes.name = name;
    attributes.layerIndex = 2;
    attributes.colorSource = rhino.ObjectColorSource.ColorFromObject;
    attributes.objectColor = color;
    doc.objects().add(line, attributes);
    line.delete();
    attributes.delete();
  }
  for (const y of [-2.5, -2, -1.5, 1.5, 2, 2.5])
    addLine('Coplanar drafting line', [-4.5, y, 0], [4.5, y, 0], { r: 255, g: 0, b: 0, a: 255 });
  addLine('Line under cabinet', [-0.75, 0, 0], [0.75, 0, 0], { r: 0, g: 0, b: 255, a: 255 });
  addView(
    doc,
    'Drawing overview',
    [8, -12, 9],
    [-8, 12, -9],
    false,
    [-0.06, 0.06, -0.04, 0.04, 0.1, 1000],
    [0, 0, 1],
    scale,
  );
  addView(
    doc,
    'Grazing view',
    [5, -12, 1.5],
    [-5, 12, -1.5],
    false,
    [-0.06, 0.06, -0.04, 0.04, 0.1, 1000],
    [0, 0, 1],
    scale,
  );
  addView(
    doc,
    'Drawing plan',
    [0, 0, 18],
    [0, 0, -1],
    true,
    [-7, 7, -4, 4, 0.1, 1000],
    [0, 1, 0],
    scale,
  );
  await writeFile(`tests/generated/linework${scale === 1 ? '' : '-mm'}.3dm`, doc.toByteArray());
  doc.delete();
}

const colors = createDocument();
const glass = new rhino.Layer();
glass.name = 'Glass';
glass.color = { r: 35, g: 150, b: 180, a: 255 };
const glassIndex = colors.layers().add(glass);
const renderMaterial = new rhino.Material();
renderMaterial.name = 'Red render material';
renderMaterial.diffuseColor = { r: 210, g: 30, b: 25, a: 255 };
const materialIndex = colors.materials().add(renderMaterial);
const materialAssignment = {
  materialSource: rhino.ObjectMaterialSource.MaterialFromObject,
  materialIndex,
};
addBox(
  colors,
  'Layer color panel',
  [2.5, 0.4, 3],
  [-2, 0, 1.5],
  glassIndex,
  true,
  1,
  materialAssignment,
);
addBox(colors, 'Object color panel', [2.5, 0.4, 3], [2, 0, 1.5], glassIndex, true, 1, {
  ...materialAssignment,
  colorSource: rhino.ObjectColorSource.ColorFromObject,
  objectColor: { r: 180, g: 120, b: 30, a: 255 },
});
await writeFile('tests/generated/display-colors.3dm', colors.toByteArray());
colors.delete();

// Muted architectural colors expose exposure, tint and tone-curve changes that
// hue-counting saturated primary colors would miss. Includes the user's table RGB.
const palette = new rhino.File3dm();
palette.settings().modelUnitSystem = rhino.UnitSystem.Meters;
for (const [index, [r, g, b]] of [
  [146, 108, 92],
  [155, 142, 138],
  [128, 128, 128],
  [35, 150, 180],
].entries()) {
  const layer = new rhino.Layer();
  layer.name = `Swatch ${index + 1}`;
  layer.color = { r, g, b, a: 255 };
  const layerIndex = palette.layers().add(layer);
  addBox(palette, layer.name, [1.4, 1.4, 1.4], [-3 + index * 2, 0, 0.7], layerIndex);
}
addView(palette, 'Palette top', [0, 0, 20], [0, 0, -1], true, [-5, 5, -3, 3, 0.1, 100], [0, 1, 0]);
addView(palette, 'Palette front', [0, -20, 0.7], [0, 1, 0], true, [-5, 5, -3, 3, 0.1, 100]);
await writeFile('tests/generated/display-palette.3dm', palette.toByteArray());
palette.delete();

const incomplete = createDocument();
addBox(incomplete, 'Visible mesh', [2, 2, 1], [0, 0, 0.5], 0);
const brep = rhino.Brep.createFromBoundingBox(new rhino.BoundingBox(4, 0, 0, 6, 2, 2));
incomplete.objects().add(brep, new rhino.ObjectAttributes());
await writeFile('tests/generated/missing-mesh.3dm', incomplete.toByteArray());
incomplete.delete();
await writeFile('tests/generated/invalid.3dm', 'This is not a Rhino model.');
// Tiny generated image, used only to test the local rendering gallery.
await writeFile(
  'tests/generated/rendering.png',
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5uQAAAAASUVORK5CYII=',
    'base64',
  ),
);

// Touching, coplanar cabinet panels: a depth/normal filter cannot find these seams.
for (const scale of [1, 1000]) {
  const doc = new rhino.File3dm();
  doc.settings().modelUnitSystem =
    scale === 1 ? rhino.UnitSystem.Meters : rhino.UnitSystem.Millimeters;
  for (const [name, color] of [
    ['Panels', { r: 72, g: 66, b: 51, a: 255 }],
    ['Occluder', { r: 160, g: 160, b: 160, a: 255 }],
  ]) {
    const layer = new rhino.Layer();
    layer.name = name;
    layer.color = color;
    doc.layers().add(layer);
  }
  for (let row = 0; row < 2; row++)
    for (let col = 0; col < 3; col++)
      addBox(
        doc,
        `Panel ${row}-${col}`,
        [1, 0.5, 0.8],
        [col - 1, 0, 1 + row * 0.8],
        0,
        true,
        scale,
      );
  addBox(doc, 'Solid in front of seam', [0.5, 0.2, 0.6], [0, -0.8, 1.4], 1, true, scale);
  addView(
    doc,
    'Cabinet front',
    [0, -8, 1.4],
    [0, 1, 0],
    true,
    [-2.4, 2.4, -1.25, 1.25, 0.1, 100],
    [0, 0, 1],
    scale,
  );
  addView(
    doc,
    'Cabinet oblique',
    [3, -7, 3.5],
    [-3, 7, -2.1],
    false,
    [-0.06, 0.06, -0.04, 0.04, 0.1, 100],
    [0, 0, 1],
    scale,
  );
  await writeFile(`tests/generated/cabinets${scale === 1 ? '' : '-mm'}.3dm`, doc.toByteArray());
  doc.delete();
}
