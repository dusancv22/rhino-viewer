import { Mesh, MeshPhongMaterial } from 'three';
import { TDSLoader } from 'three/addons/loaders/TDSLoader.js';

const invalid = () =>
  new Error('This file is not a valid 3DS model. Export a fresh .3ds file and try again.');
const containers = new Set([
  0x4d4d, 0x3d3d, 0x4100, 0xafff, 0xa010, 0xa020, 0xa030, 0xa040, 0xa050,
]);
const textureMaps = new Set([0xa200, 0xa230, 0xa210, 0xa204]);

// The pinned reader tolerates truncated chunks and can loop on zero-sized ones.
// Validate the chunks it consumes before parsing. Unknown extensions are skipped.
// Remove external map chunks from this in-memory copy: a local .3ds selection
// does not grant access to its companion images or authorize URL requests.
export function prepare3ds(bytes: ArrayBuffer): number {
  const data = new DataView(bytes);
  if (
    data.byteLength < 6 ||
    data.getUint16(0, true) !== 0x4d4d ||
    data.getUint32(2, true) !== data.byteLength
  )
    throw invalid();
  let maps = 0;
  function chunks(start: number, end: number, depth: number) {
    if (depth > 32) throw invalid();
    for (let offset = start; offset < end;) {
      if (offset + 6 > end) throw invalid();
      const id = data.getUint16(offset, true);
      const size = data.getUint32(offset + 2, true);
      const stop = offset + size;
      if (size < 6 || stop > end) throw invalid();
      let cursor = offset + 6;
      const need = (length: number) => {
        if (cursor + length > stop) throw invalid();
      };
      const string = () => {
        while (cursor < stop) if (data.getUint8(cursor++) === 0) return;
        throw invalid();
      };
      if (textureMaps.has(id)) {
        maps++;
        data.setUint16(offset, 0xffff, true);
      } else if (containers.has(id)) {
        chunks(cursor, stop, depth + 1);
      } else if (id === 0x4000) {
        string();
        chunks(cursor, stop, depth + 1);
      } else if ([0x4110, 0x4120, 0x4140].includes(id)) {
        need(2);
        const count = data.getUint16(cursor, true);
        cursor += 2;
        const length = count * (id === 0x4110 ? 12 : 8);
        need(length);
        cursor += length;
        if (id === 0x4120) chunks(cursor, stop, depth + 1);
      } else if (id === 0x4130) {
        string();
        need(2);
        need(2 + data.getUint16(cursor, true) * 2);
      } else if (id === 0xa000) {
        string();
      } else {
        const lengths: Record<number, number> = {
          0x0002: 4,
          0x3d3e: 4,
          0x0100: 4,
          0x4160: 48,
          0x0010: 12,
          0x0013: 12,
          0x0011: 3,
          0x0012: 3,
          0x0030: 2,
          0x0031: 4,
          0xa087: 1,
        };
        need(lengths[id] ?? 0);
      }
      offset = stop;
    }
  }
  chunks(6, data.byteLength, 0);
  return maps;
}

// @types/three still describes the older DataView hooks. r185 passes a Chunk.
type StudioChunk = {
  id: number;
  endOfChunk: boolean;
  readWord(): number;
  readString(): string;
  readChunk(): StudioChunk;
};

export class StudioLoader extends TDSLoader {
  // The upstream reader assumes each material's faces are consecutive. 3DS
  // stores explicit face IDs; regroup the index so mixed materials stay correct.
  override readFaceArray(input: DataView, mesh: Mesh) {
    const chunk = input as unknown as StudioChunk;
    const faces = chunk.readWord();
    const indices: number[] = [];
    for (let i = 0; i < faces; i++) {
      indices.push(chunk.readWord(), chunk.readWord(), chunk.readWord());
      chunk.readWord();
    }
    const assignments = new Array<string | undefined>(faces);
    while (!chunk.endOfChunk) {
      const group = chunk.readChunk();
      if (group.id !== 0x4130) continue;
      const name = group.readString();
      const count = group.readWord();
      for (let i = 0; i < count; i++) {
        const face = group.readWord();
        if (face >= faces) throw invalid();
        assignments[face] = name;
      }
    }
    const fallback = mesh.material as MeshPhongMaterial;
    const materials: MeshPhongMaterial[] = [];
    const batches = new Map<MeshPhongMaterial, number[]>();
    const source = this.materials as unknown as Record<string, MeshPhongMaterial>;
    for (let face = 0; face < faces; face++) {
      const name = assignments[face];
      const material = name !== undefined && Object.hasOwn(source, name) ? source[name] : fallback;
      if (!(material instanceof MeshPhongMaterial)) throw invalid();
      const batch = batches.get(material) ?? [];
      batch.push(...indices.slice(face * 3, face * 3 + 3));
      batches.set(material, batch);
    }
    const reordered: number[] = [];
    for (const [material, batch] of batches) {
      mesh.geometry.addGroup(reordered.length, batch.length, materials.length);
      for (const index of batch) reordered.push(index);
      materials.push(material);
    }
    mesh.geometry.setIndex(reordered);
    mesh.material = materials.length === 1 ? materials[0] : materials;
    if (!materials.includes(fallback)) fallback.dispose();
  }
}
