import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
} from 'three';
import type { ModelLayer, ViewerModel } from './types';

export function createDemo(): ViewerModel {
  const root = new Group();
  const palette = {
    plaster: new MeshStandardMaterial({ color: '#e9e7df', roughness: 0.87 }),
    roof: new MeshStandardMaterial({ color: '#f3f0e8', roughness: 0.8 }),
    stone: new MeshStandardMaterial({ color: '#bdbbb0', roughness: 1 }),
    wood: new MeshStandardMaterial({ color: '#aa8861', roughness: 0.86 }),
    glass: new MeshStandardMaterial({ color: '#667e7b', metalness: 0.25, roughness: 0.24 }),
    frame: new MeshStandardMaterial({ color: '#394b45', roughness: 0.7 }),
    water: new MeshStandardMaterial({ color: '#85b8b3', metalness: 0.25, roughness: 0.16 }),
    leaf: new MeshStandardMaterial({ color: '#859071', roughness: 1 }),
    grass: new MeshStandardMaterial({ color: '#bec3ae', roughness: 1 }),
    fabric: new MeshStandardMaterial({ color: '#e9d7b8', roughness: 1 }),
  };
  const layers: ModelLayer[] = [
    { id: 'site', index: 0, name: 'Site & landscape', color: '#8a9976', visible: true, count: 0 },
    {
      id: 'structure',
      index: 1,
      name: 'Walls & structure',
      color: '#b8b7ac',
      visible: true,
      count: 0,
    },
    { id: 'roof', index: 2, name: 'Roof', color: '#d5d0c4', visible: true, count: 0 },
    {
      id: 'glazing',
      index: 3,
      name: 'Glazing & frames',
      color: '#7e9994',
      visible: true,
      count: 0,
    },
    {
      id: 'furniture',
      index: 4,
      name: 'Furniture & details',
      color: '#bf9e76',
      visible: true,
      count: 0,
    },
  ];
  function add(mesh: Mesh, layer: number, name: string) {
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.layerIndex = layer;
    root.add(mesh);
    layers[layer].count++;
    return mesh;
  }
  function box(
    name: string,
    size: [number, number, number],
    pos: [number, number, number],
    material: keyof typeof palette,
    layer: number,
  ) {
    const mesh = new Mesh(new BoxGeometry(...size), palette[material]);
    mesh.position.set(...pos);
    return add(mesh, layer, name);
  }
  box('Stone plinth', [22, 17, 0.3], [0, 0, 0], 'stone', 0);
  box('Courtyard lawn', [7, 7, 0.08], [2, -1, 0.2], 'grass', 0);
  box('Living room floor', [16, 5.2, 0.16], [-1, 4.5, 0.24], 'wood', 1);
  // Adjacent slabs and walls meet at their edges rather than sharing top faces.
  box('Bedroom floor', [5, 8.7, 0.16], [-6.5, -2.45, 0.24], 'wood', 1);
  box('Rear wall', [15.7, 0.3, 3.5], [-1, 7, 1.9], 'plaster', 1);
  box('West wall', [0.3, 13.45, 3.5], [-9, 0.275, 1.9], 'plaster', 1);
  box('East end wall', [0.3, 5, 3.5], [7, 4.5, 1.9], 'plaster', 1);
  box('Bedroom end wall', [5, 0.3, 3.5], [-6.5, -6.6, 1.9], 'plaster', 1);
  box('Bedroom partition', [4.8, 0.15, 3.3], [-6.5, -2, 1.9], 'plaster', 1);
  box('Living roof', [16.8, 5.8, 0.32], [-1, 4.5, 3.8], 'roof', 2);
  box('Bedroom roof', [5.6, 8.9, 0.32], [-6.5, -2.85, 3.8], 'roof', 2);
  box('Living glazing', [15.5, 0.07, 2.95], [-1, 2.12, 1.8], 'glass', 3);
  box('Bedroom glazing', [0.07, 8.385, 2.95], [-4.05, -2.1075, 1.8], 'glass', 3);
  for (let i = 0; i < 7; i++)
    box('Window mullion', [0.07, 0.12, 3.1], [-8.5 + i * 2.5, 2.08, 1.85], 'frame', 3);
  for (let i = 0; i < 5; i++)
    box('Window mullion', [0.12, 0.07, 3.1], [-4, -6.25 + i * 2.1, 1.85], 'frame', 3);
  // A border around the water, not a solid slab underneath its surface.
  box('Pool coping front', [9.2, 0.35, 0.14], [3, -7.575, 0.22], 'roof', 0);
  box('Pool coping back', [9.2, 0.35, 0.14], [3, -4.025, 0.22], 'roof', 0);
  box('Pool coping left', [0.35, 3.2, 0.14], [-1.425, -5.8, 0.22], 'roof', 0);
  box('Pool coping right', [0.35, 3.2, 0.14], [7.425, -5.8, 0.22], 'roof', 0);
  box('Water', [8.5, 3.2, 0.08], [3, -5.8, 0.245], 'water', 0);
  box('Terrace deck', [3.8, 6.85, 0.1], [7.3, -0.425, 0.24], 'wood', 0);
  for (let i = 0; i < 16; i++)
    box('Pergola slat', [3.9, 0.13, 0.18], [7.3, -3.8 + i * 0.44, 3.25], 'wood', 4);
  for (const y of [-3.8, 2.8]) box('Pergola post', [0.14, 0.14, 3.1], [9, y, 1.75], 'frame', 4);
  for (const y of [-2, 0.2]) {
    box('Sun lounger frame', [0.95, 1.7, 0.24], [7.2, y, 0.53], 'wood', 4);
    box('Sun lounger cushion', [0.85, 1.6, 0.14], [7.2, y, 0.72], 'fabric', 4);
  }
  box('Sofa', [3.3, 1.1, 0.65], [-2, 5.3, 0.65], 'fabric', 4);
  box('Coffee table', [1.5, 0.7, 0.4], [-2, 3.8, 0.55], 'wood', 4);
  for (const [x, y, scale] of [
    [-10, -5, 1],
    [9, 6, 1.1],
    [-10, 6, 0.85],
  ] as const) {
    const trunk = new Mesh(new CylinderGeometry(0.13, 0.18, 1.7, 8), palette.wood);
    trunk.rotation.x = Math.PI / 2;
    trunk.position.set(x, y, 1.05);
    add(trunk, 0, 'Olive tree trunk');
    const canopy = new Mesh(new SphereGeometry(1.1, 16, 12), palette.leaf);
    canopy.position.set(x, y, 2.35);
    canopy.scale.set(1.1 * scale, scale, 0.9 * scale);
    add(canopy, 0, 'Olive tree canopy');
  }
  root.updateMatrixWorld(true);
  let triangleCount = 0;
  root.traverse((obj) => {
    if (obj instanceof Mesh)
      triangleCount += (obj.geometry.index?.count ?? obj.geometry.attributes.position.count) / 3;
  });
  return {
    root,
    name: 'Courtyard House',
    isExample: true,
    units: 'Meters',
    layers,
    objectCount: root.children.length,
    triangleCount,
    warnings: [],
    views: [
      {
        id: 'overview',
        name: 'The whole picture',
        position: [24, -30, 24],
        direction: [-24, 30, -23],
        target: [0, 0, 1],
        up: [0, 0, 1],
        projection: 'perspective',
        fov: 38,
      },
      {
        id: 'courtyard',
        name: 'From the courtyard',
        position: [15, -19, 10],
        direction: [-16, 20, -9],
        target: [-1, 1, 1],
        up: [0, 0, 1],
        projection: 'perspective',
        fov: 48,
      },
      {
        id: 'plan',
        name: 'A different perspective',
        position: [0, 0, 35],
        direction: [0, 0, -1],
        target: [0, 0, 0],
        up: [0, 1, 0],
        projection: 'orthographic',
        fov: 45,
        height: 24,
      },
    ],
  };
}
