// Small real 3DS binary fixtures, shared by parser and browser tests.
export function chunk(id: number, ...parts: Uint8Array[]): Uint8Array {
  const bytes = new Uint8Array(6 + parts.reduce((sum, part) => sum + part.length, 0));
  const data = new DataView(bytes.buffer);
  data.setUint16(0, id, true);
  data.setUint32(2, bytes.length, true);
  let offset = 6;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}
export const words = (...values: number[]) => {
  const bytes = new Uint8Array(values.length * 2);
  values.forEach((value, i) => new DataView(bytes.buffer).setUint16(i * 2, value, true));
  return bytes;
};
const floats = (...values: number[]) => {
  const bytes = new Uint8Array(values.length * 4);
  values.forEach((value, i) => new DataView(bytes.buffer).setFloat32(i * 4, value, true));
  return bytes;
};
const string = (value: string) => new TextEncoder().encode(`${value}\0`);

export function studioFixture({
  texture = false,
  invalidIndex = false,
  invalidVertex = false,
} = {}) {
  const material = (name: string, color: number[]) =>
    chunk(
      0xafff,
      chunk(0xa000, string(name)),
      chunk(0xa020, chunk(0x0011, new Uint8Array(color))),
      ...(texture
        ? [chunk(0xa200, chunk(0xa300, string('https://example.invalid/private-texture.jpg')))]
        : []),
    );
  const object = (name: string, x: number) =>
    chunk(
      0x4000,
      string(name),
      chunk(
        0x4100,
        chunk(
          0x4110,
          words(4),
          floats(x, 0, 0, x + 4, 0, 0, x, 4, 0, x, 0, invalidVertex ? NaN : 8),
        ),
        chunk(
          0x4120,
          words(4, 0, 2, 1, 0, 0, 1, invalidIndex ? 99 : 3, 0, 1, 2, 3, 0, 2, 0, 3, 0),
          chunk(0x4130, string('Red'), words(2, 0, 2)),
          chunk(0x4130, string('Blue'), words(1, 1)),
        ),
      ),
    );
  return chunk(
    0x4d4d,
    chunk(
      0x3d3d,
      chunk(0x0100, floats(2)),
      material('Red', [255, 0, 0]),
      material('Blue', [0, 0, 255]),
      object('Tower', 0),
      object('Annex', 6),
    ),
  );
}
