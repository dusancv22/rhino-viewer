import { afterAll, beforeAll, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { Readable } from 'node:stream';
import pg from 'pg';
import { buildApp } from './app.js';
import { migrate } from './database.js';
import { hashPassword } from './passwords.js';
import { LocalStorage, IMAGE_LIMIT } from './storage.js';
import type { ProposalManifest } from '../shared/manifest.js';

const local = await readFile('.env', 'utf8').then(parseEnv, () => ({}) as Record<string, string>);
const connectionString =
  process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? local.DATABASE_URL;
if (!connectionString)
  throw new Error('Server tests need TEST_DATABASE_URL or the local .env PostgreSQL connection.');
const schema = `rhino_test_${randomUUID().replaceAll('-', '')}`,
  admin = new pg.Pool({ connectionString });
const pool = new pg.Pool({ connectionString, options: `-c search_path=${schema}` });
const directory = await mkdtemp(join(tmpdir(), 'rhino-api-'));
const config = {
  databaseUrl: connectionString,
  storagePath: directory,
  origin: 'http://127.0.0.1:5188',
  sessionSecret: 'test-only-session-secret-at-least-32-characters',
  production: false,
  port: 0,
  host: '127.0.0.1',
};
let app: Awaited<ReturnType<typeof buildApp>>, ownerCookie: string, otherCookie: string;
const originHeaders = { origin: config.origin, 'x-rhino-request': '1' };
const email = 'owner@example.test',
  password = 'Synthetic-Test-Password-Only';
function glb(external = false) {
  const json = Buffer.from(
    JSON.stringify({
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      accessors: [
        {
          bufferView: 0,
          componentType: 5126,
          count: 3,
          type: 'VEC3',
          min: [0, 0, 0],
          max: [1, 1, 0],
        },
      ],
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
      buffers: [
        { byteLength: 36, ...(external ? { uri: 'https://example.com/private.bin' } : {}) },
      ],
    }),
  );
  const length = Math.ceil(json.length / 4) * 4,
    result = Buffer.alloc(28 + length + 36);
  result.write('glTF');
  result.writeUInt32LE(2, 4);
  result.writeUInt32LE(result.length, 8);
  result.writeUInt32LE(length, 12);
  result.writeUInt32LE(0x4e4f534a, 16);
  result.fill(32, 20, 20 + length);
  json.copy(result, 20);
  result.writeUInt32LE(36, 20 + length);
  result.writeUInt32LE(0x004e4942, 24 + length);
  return result;
}
function manifest(modelAssetId: string): ProposalManifest {
  return {
    schemaVersion: 1,
    title: 'Test proposal',
    description: '',
    units: 'Meters',
    upAxis: 'Z',
    modelAssetId,
    displayMode: 'colors',
    defaultView: {
      id: 'home',
      name: 'Home',
      position: [5, -5, 5],
      direction: [-1, 1, -1],
      up: [0, 0, 1],
      projection: 'perspective',
      fov: 40,
    },
    views: [],
    layers: [],
    renderings: [],
  };
}
async function createDraft(cookie = ownerCookie) {
  const project = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { ...originHeaders, cookie },
    payload: { title: 'Test proposal' },
  });
  expect(project.statusCode).toBe(201);
  const revision = await app.inject({
    method: 'POST',
    url: `/api/projects/${project.json().id}/revisions`,
    headers: { ...originHeaders, cookie },
  });
  expect(revision.statusCode).toBe(201);
  return { projectId: project.json().id, id: revision.json().id };
}
async function upload(id: string, assetId: string, body = glb()) {
  return app.inject({
    method: 'PUT',
    url: `/api/revisions/${id}/assets/${assetId}`,
    headers: { ...originHeaders, cookie: ownerCookie, 'content-type': 'model/gltf-binary' },
    payload: body,
  });
}
beforeAll(async () => {
  await admin.query(`CREATE SCHEMA ${schema}`);
  await migrate(pool);
  const encoded = await hashPassword(password);
  await pool.query('INSERT INTO owners(id,email,password_hash) VALUES($1,$2,$3),($4,$5,$3)', [
    randomUUID(),
    email,
    encoded,
    randomUUID(),
    'other@example.test',
  ]);
  app = await buildApp(config, pool);
  for (const [index, address] of [email, 'other@example.test'].entries()) {
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: originHeaders,
      payload: { email: address, password },
    });
    expect(login.statusCode).toBe(200);
    const cookie = login.headers['set-cookie']!.toString().split(';')[0];
    if (index) otherCookie = cookie;
    else ownerCookie = cookie;
  }
});
afterAll(async () => {
  await app?.close();
  await pool.end();
  await admin.query(`DROP SCHEMA ${schema} CASCADE`);
  await admin.end();
  if (
    dirname(resolve(directory)) !== resolve(tmpdir()) ||
    !basename(directory).startsWith('rhino-api-')
  )
    throw new Error('Refusing to remove an unexpected test directory.');
  await rm(directory, { recursive: true, force: true });
});

it('requires owner sessions and same-origin mutation headers', async () => {
  expect((await app.inject('/api/projects')).statusCode).toBe(401);
  expect(
    (
      await app.inject({
        method: 'POST',
        url: '/api/projects',
        headers: { cookie: ownerCookie },
        payload: { title: 'Forbidden' },
      })
    ).statusCode,
  ).toBe(403);
  expect(
    (
      await app.inject({
        method: 'POST',
        url: '/api/projects',
        headers: { ...originHeaders, origin: 'https://attacker.example', cookie: ownerCookie },
        payload: { title: 'Forbidden' },
      })
    ).statusCode,
  ).toBe(403);
  const draft = await createDraft();
  expect(
    (
      await app.inject({
        url: `/api/projects/${draft.projectId}`,
        headers: { cookie: otherCookie },
      })
    ).statusCode,
  ).toBe(404);
  expect(
    (await app.inject({ url: `/api/revisions/${draft.id}`, headers: { cookie: otherCookie } }))
      .statusCode,
  ).toBe(404);
});
it('sets secure owner cookies and browser protections behind an HTTPS reverse proxy', async () => {
  const secure = await buildApp(
    { ...config, production: true, origin: 'https://viewer.example.test' },
    pool,
  );
  try {
    const response = await secure.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: {
        origin: 'https://viewer.example.test',
        'x-rhino-request': '1',
        'x-forwarded-proto': 'https',
      },
      payload: { email, password },
    });
    expect(response.statusCode, response.body).toBe(200);
    const cookie = String(response.headers['set-cookie']);
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(response.headers['content-security-policy']).not.toContain("'unsafe-eval'");
    for (const url of ['/rhino-metadata.worker.js', '/rhino/geometry.worker.js']) {
      const worker = await secure.inject({ url });
      expect(worker.headers['content-security-policy']).toContain(
        "script-src 'self' 'unsafe-eval'",
      );
    }
  } finally {
    await secure.close();
  }
});
it('rejects invalid files, cleans failed streams, and cannot publish missing or foreign assets', async () => {
  const draft = await createDraft(),
    assetId = randomUUID();
  expect((await upload(draft.id, assetId, Buffer.from('not a model'))).statusCode).toBe(400);
  expect((await upload(draft.id, assetId, glb(true))).statusCode).toBe(400);
  expect(
    (await pool.query('SELECT id FROM assets WHERE revision_id=$1', [draft.id])).rowCount,
  ).toBe(0);
  expect(
    (
      await app.inject({
        method: 'POST',
        url: `/api/revisions/${draft.id}/publish`,
        headers: { ...originHeaders, cookie: ownerCookie },
        payload: manifest(assetId),
      })
    ).statusCode,
  ).toBe(409);
  expect(
    (
      await app.inject({
        method: 'POST',
        url: `/api/revisions/${draft.id}/share-links`,
        headers: { ...originHeaders, cookie: ownerCookie },
        payload: {},
      })
    ).statusCode,
  ).toBe(409);
  const storage = new LocalStorage(directory),
    key = randomUUID();
  await expect(
    storage.write(
      key,
      Readable.from(
        (async function* () {
          yield Buffer.alloc(32);
          throw new Error('Disconnected');
        })(),
      ),
      'image/png',
    ),
  ).rejects.toThrow('Disconnected');
  await expect(
    storage.write(key, Readable.from([Buffer.alloc(IMAGE_LIMIT + 1)]), 'image/png'),
  ).rejects.toThrow('exceeds');
  expect((await readdir(directory)).filter((f) => f.startsWith(key))).toHaveLength(0);
  const other = await createDraft();
  expect((await upload(other.id, assetId)).statusCode).toBe(201);
  expect(
    (
      await app.inject({
        method: 'POST',
        url: `/api/revisions/${draft.id}/publish`,
        headers: { ...originHeaders, cookie: ownerCookie },
        payload: manifest(assetId),
      })
    ).statusCode,
  ).toBe(409);
});
it('publishes immutable revisions, enforces membership, expiry and revocation, and persists across restart', async () => {
  const draft = await createDraft(),
    assetId = randomUUID(),
    body = glb();
  expect((await upload(draft.id, assetId, body)).statusCode).toBe(201);
  expect((await upload(draft.id, assetId, body)).statusCode).toBe(409);
  const publish = await app.inject({
    method: 'POST',
    url: `/api/revisions/${draft.id}/publish`,
    headers: { ...originHeaders, cookie: ownerCookie },
    payload: manifest(assetId),
  });
  expect(publish.statusCode, publish.body).toBe(200);
  expect((await upload(draft.id, randomUUID())).statusCode).toBe(409);
  expect(
    (
      await app.inject({
        method: 'POST',
        url: `/api/revisions/${draft.id}/publish`,
        headers: { ...originHeaders, cookie: ownerCookie },
        payload: manifest(assetId),
      })
    ).statusCode,
  ).toBe(409);
  const link = await app.inject({
    method: 'POST',
    url: `/api/revisions/${draft.id}/share-links`,
    headers: { ...originHeaders, cookie: ownerCookie },
    payload: { expiresAt: new Date(Date.now() + 86400000).toISOString() },
  });
  expect(link.statusCode).toBe(201);
  const { id: linkId, url } = link.json(),
    token = new URL(url).hash.slice(1),
    headers = { authorization: `Bearer ${token}` };
  expect(
    (await pool.query('SELECT token_hash FROM share_links WHERE id=$1', [linkId])).rows[0]
      .token_hash,
  ).not.toBe(token);
  expect((await app.inject('/api/shared')).statusCode).toBe(404);
  const asset = await app.inject({ url: `/api/shared/assets/${assetId}`, headers });
  expect(asset.statusCode).toBe(200);
  expect(asset.rawPayload.equals(body)).toBe(true);
  expect(asset.headers['cache-control']).toBe('private, no-store');
  expect(
    (await app.inject({ url: `/api/shared/assets/${randomUUID()}`, headers })).statusCode,
  ).toBe(404);
  expect(
    (await app.inject({ url: `/api/revisions/${draft.id}/assets/${assetId}` })).statusCode,
  ).toBe(401);
  await app.close();
  app = await buildApp(config, pool);
  expect(
    (await app.inject({ url: '/api/projects', headers: { cookie: ownerCookie } })).statusCode,
  ).toBe(200);
  expect((await app.inject({ url: '/api/shared', headers })).json().manifest.modelAssetId).toBe(
    assetId,
  );
  const newer = await app.inject({
    method: 'POST',
    url: `/api/projects/${draft.projectId}/revisions`,
    headers: { ...originHeaders, cookie: ownerCookie },
  });
  expect(newer.json().number).toBe(2);
  expect((await app.inject({ url: '/api/shared', headers })).json().number).toBe(1);
  await pool.query("UPDATE share_links SET expires_at=now()-interval '1 second' WHERE id=$1", [
    linkId,
  ]);
  expect((await app.inject({ url: `/api/shared/assets/${assetId}`, headers })).statusCode).toBe(
    404,
  );
  await pool.query('UPDATE share_links SET expires_at=NULL WHERE id=$1', [linkId]);
  expect(
    (
      await app.inject({
        method: 'DELETE',
        url: `/api/share-links/${linkId}`,
        headers: { ...originHeaders, cookie: ownerCookie },
      })
    ).statusCode,
  ).toBe(200);
  expect((await app.inject({ url: '/api/shared', headers })).statusCode).toBe(404);
  expect((await app.inject({ url: `/api/shared/assets/${assetId}`, headers })).statusCode).toBe(
    404,
  );
});
