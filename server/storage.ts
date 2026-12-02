import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, rename, rm } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
  }
}
export const MODEL_LIMIT = 250 * 1024 * 1024;
export const IMAGE_LIMIT = 25 * 1024 * 1024;
export class LocalStorage {
  root: string;
  constructor(directory: string) {
    this.root = resolve(directory);
  }
  async init() {
    await mkdir(this.root, { recursive: true });
  }
  path(key: string, temporary = false) {
    if (!/^[0-9a-f-]{36}$/i.test(key)) throw new Error('Invalid storage key.');
    const path = join(this.root, `${key}${temporary ? '.tmp' : ''}`);
    if (dirname(path) !== this.root) throw new Error('Storage path escaped its root.');
    return path;
  }
  async remove(key: string) {
    await rm(this.path(key), { force: true });
    await rm(this.path(key, true), { force: true });
  }
  read(key: string) {
    return createReadStream(this.path(key));
  }
  async write(key: string, stream: Readable, mime: string) {
    const limit = mime === 'model/gltf-binary' ? MODEL_LIMIT : IMAGE_LIMIT;
    let size = 0;
    const hash = createHash('sha256');
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, next) {
        size += chunk.length;
        if (size > limit)
          return next(new HttpError(413, `File exceeds ${limit / 1024 / 1024} MB.`));
        hash.update(chunk);
        next(null, chunk);
      },
    });
    try {
      await pipeline(
        stream,
        meter,
        createWriteStream(this.path(key, true), { flags: 'wx', mode: 0o600 }),
      );
      const file = await open(this.path(key, true), 'r');
      try {
        const head = Buffer.alloc(Math.min(size, 32));
        await file.read(head, 0, head.length, 0);
        if (mime === 'model/gltf-binary') await validateGlb(file, head, size);
        else if (!validImage(head, mime))
          throw new HttpError(400, 'Image content does not match its file type.');
      } finally {
        await file.close();
      }
      await rename(this.path(key, true), this.path(key));
      return { size, checksum: hash.digest('hex') };
    } catch (error) {
      await this.remove(key);
      throw error;
    }
  }
}
function validImage(h: Buffer, mime: string) {
  return mime === 'image/png'
    ? h.length >= 24 &&
        h.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
        h.toString('ascii', 12, 16) === 'IHDR'
    : mime === 'image/jpeg'
      ? h.length >= 4 && h[0] === 255 && h[1] === 216 && h[2] === 255
      : mime === 'image/webp' &&
        h.length >= 16 &&
        h.toString('ascii', 0, 4) === 'RIFF' &&
        h.toString('ascii', 8, 12) === 'WEBP';
}
async function validateGlb(file: Awaited<ReturnType<typeof open>>, head: Buffer, size: number) {
  const invalid = () => {
    throw new HttpError(400, 'Upload a self-contained GLB exported by Rhino Viewer.');
  };
  if (
    head.length < 28 ||
    head.toString('ascii', 0, 4) !== 'glTF' ||
    head.readUInt32LE(4) !== 2 ||
    head.readUInt32LE(8) !== size ||
    head.readUInt32LE(16) !== 0x4e4f534a
  )
    invalid();
  const length = head.readUInt32LE(12);
  if (length < 2 || length > 16 * 1024 * 1024 || length % 4 || length + 28 > size) invalid();
  const bytes = Buffer.alloc(length + 8);
  await file.read(bytes, 0, bytes.length, 20);
  let json: Record<string, any>;
  try {
    json = JSON.parse(bytes.toString('utf8', 0, length));
  } catch {
    return invalid();
  }
  const binLength = bytes.readUInt32LE(length);
  if (
    bytes.readUInt32LE(length + 4) !== 0x004e4942 ||
    binLength + length + 28 !== size ||
    binLength % 4 ||
    json.asset?.version !== '2.0' ||
    !Array.isArray(json.meshes) ||
    !json.meshes.length ||
    !Array.isArray(json.buffers) ||
    json.buffers.length !== 1 ||
    json.buffers[0].byteLength > binLength
  )
    invalid();
  // The recipient must never resolve a URL from an uploaded model, including
  // texture/extension URLs. Every byte belongs to the authorized GLB asset.
  const pending: unknown[] = [json];
  while (pending.length) {
    const value = pending.pop();
    if (value && typeof value === 'object')
      for (const [key, child] of Object.entries(value)) {
        if (/^(uri|url)$/i.test(key)) invalid();
        if (typeof child === 'object') pending.push(child);
      }
  }
  for (const view of json.bufferViews ?? [])
    if (
      view.buffer !== 0 ||
      !Number.isSafeInteger(view.byteLength) ||
      view.byteLength < 0 ||
      !Number.isSafeInteger(view.byteOffset ?? 0) ||
      (view.byteOffset ?? 0) < 0 ||
      (view.byteOffset ?? 0) + view.byteLength > json.buffers[0].byteLength
    )
      invalid();
}
