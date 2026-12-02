import Fastify, { LogController, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import session from '@fastify/session';
import rateLimit from '@fastify/rate-limit';
import serveStatic from '@fastify/static';
import { randomBytes, randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import type pg from 'pg';
import { z } from 'zod';
import { manifestSchema, assetIds } from '../shared/manifest.js';
import type { Config } from './config.js';
import { hash, sessionStore } from './database.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { HttpError, LocalStorage, MODEL_LIMIT } from './storage.js';

declare module 'fastify' {
  interface Session {
    ownerId?: string;
  }
}
const projectSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(5000).default(''),
  })
  .strict();
const parameter = (request: FastifyRequest, name: string) =>
  z.uuid().parse((request.params as Record<string, string>)[name]);
const assetMimes = ['model/gltf-binary', 'image/png', 'image/jpeg', 'image/webp'];

export async function buildApp(config: Config, pool: pg.Pool, logger = false) {
  const app = Fastify({
    logger: logger
      ? { redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'] }
      : false,
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: 2 * 1024 * 1024,
    requestTimeout: 15 * 60 * 1000,
    trustProxy: config.production
      ? ['127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16']
      : false,
  });
  const storage = new LocalStorage(config.storagePath);
  await storage.init();
  await app.register(cookie);
  await app.register(session, {
    secret: config.sessionSecret,
    cookieName: 'rhino_session',
    cookie: {
      secure: config.production,
      httpOnly: true,
      sameSite: 'strict',
      maxAge: 86400000,
      path: '/',
    },
    saveUninitialized: false,
    rolling: false,
    store: sessionStore(pool),
  });
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' });
  app.addContentTypeParser(assetMimes, (request, payload, done) => {
    if (!request.url.startsWith('/api/revisions/'))
      return done(new HttpError(415, 'Unsupported content type.'));
    done(null, payload);
  });
  app.addHook('onRequest', async (request, reply) => {
    reply
      .header('Referrer-Policy', 'no-referrer')
      .header('X-Content-Type-Options', 'nosniff')
      .header('X-Frame-Options', 'DENY');
    if (request.url.startsWith('/api/')) reply.header('Cache-Control', 'private, no-store');
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
      (request.headers.origin !== config.origin || request.headers['x-rhino-request'] !== '1')
    )
      throw new HttpError(403, 'This request must come from the Rhino Viewer application.');
    if (config.production) {
      const path = request.url.split('?')[0];
      const rhinoWorker =
        path === '/rhino-metadata.worker.js' || path === '/rhino/geometry.worker.js';
      reply
        .header('Strict-Transport-Security', 'max-age=31536000')
        .header(
          'Content-Security-Policy',
          `default-src 'self'; script-src 'self' ${rhinoWorker ? "'unsafe-eval'" : "'wasm-unsafe-eval'"}; worker-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' blob:; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`,
        );
    }
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof z.ZodError)
      return reply.code(400).send({ error: error.issues[0]?.message ?? 'Invalid request.' });
    if (error instanceof HttpError)
      return reply.code(error.statusCode).send({ error: error.message });
    if ((error as { code?: string }).code === '23505')
      return reply
        .code(409)
        .send({ error: 'This record already exists. Start a new revision or retry.' });
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500)
      return reply.code(status).send({
        error: status === 413 ? 'Upload is too large.' : 'The request could not be accepted.',
      });
    request.log.error({ err: error }, 'Request failed');
    return reply
      .code(500)
      .send({ error: 'The server could not complete this request. Please try again.' });
  });
  const owner = (request: FastifyRequest) => {
    if (!request.session.ownerId) throw new HttpError(401, 'Sign in to manage proposals.');
    return request.session.ownerId;
  };
  const ownedProject = async (request: FastifyRequest, id: string) => {
    const result = await pool.query('SELECT * FROM projects WHERE id=$1 AND owner_id=$2', [
      id,
      owner(request),
    ]);
    if (!result.rowCount) throw new HttpError(404, 'Project not found.');
    return result.rows[0];
  };
  const ownedRevision = async (request: FastifyRequest, id: string) => {
    const result = await pool.query(
      'SELECT r.* FROM revisions r JOIN projects p ON p.id=r.project_id WHERE r.id=$1 AND p.owner_id=$2',
      [id, owner(request)],
    );
    if (!result.rowCount) throw new HttpError(404, 'Revision not found.');
    return result.rows[0];
  };
  app.get('/api/health', async () => {
    await pool.query('SELECT 1');
    await stat(storage.root);
    return { ok: true };
  });
  app.get('/api/auth/session', async (request) => {
    if (!request.session.ownerId) return { owner: null };
    const result = await pool.query('SELECT id,email FROM owners WHERE id=$1', [
      request.session.ownerId,
    ]);
    return { owner: result.rows[0] ?? null };
  });
  const dummyHash = await hashPassword(randomBytes(24).toString('hex'));
  app.post(
    '/api/auth/login',
    { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } },
    async (request) => {
      const input = z
        .object({ email: z.email().max(254), password: z.string().min(1).max(1024) })
        .strict()
        .parse(request.body);
      const result = await pool.query('SELECT * FROM owners WHERE email=$1', [
        input.email.trim().toLowerCase(),
      ]);
      const row = result.rows[0];
      const valid = await verifyPassword(input.password, row?.password_hash ?? dummyHash);
      if (!row || !valid) throw new HttpError(401, 'Email or password is incorrect.');
      await request.session.regenerate();
      request.session.ownerId = row.id;
      return { owner: { id: row.id, email: row.email } };
    },
  );
  app.post('/api/auth/logout', async (request, reply) => {
    await request.session.destroy();
    reply.clearCookie('rhino_session', { path: '/' });
    return { ok: true };
  });
  app.get('/api/projects', async (request) => ({
    projects: (
      await pool.query(
        `SELECT p.id,p.title,p.description,p.updated_at,
    (SELECT count(*)::int FROM revisions r WHERE r.project_id=p.id AND r.status='published') AS revision_count
    FROM projects p WHERE owner_id=$1 ORDER BY updated_at DESC`,
        [owner(request)],
      )
    ).rows,
  }));
  app.post('/api/projects', async (request, reply) => {
    const ownerId = owner(request),
      data = projectSchema.parse(request.body),
      id = randomUUID();
    await pool.query('INSERT INTO projects(id,owner_id,title,description) VALUES($1,$2,$3,$4)', [
      id,
      ownerId,
      data.title,
      data.description,
    ]);
    return reply.code(201).send({ id, ...data });
  });
  app.get('/api/projects/:id', async (request) => {
    const id = parameter(request, 'id'),
      project = await ownedProject(request, id);
    const revisions = (
      await pool.query(
        'SELECT id,number,status,created_at,published_at FROM revisions WHERE project_id=$1 ORDER BY number DESC',
        [id],
      )
    ).rows;
    const links = (
      await pool.query(
        `SELECT s.id,s.revision_id,s.label,s.created_at,s.expires_at,s.revoked_at,r.number
      FROM share_links s JOIN revisions r ON s.revision_id=r.id WHERE r.project_id=$1 ORDER BY s.created_at DESC`,
        [id],
      )
    ).rows;
    return {
      project: { id, title: project.title, description: project.description },
      revisions,
      links,
    };
  });
  app.post('/api/projects/:id/revisions', async (request, reply) => {
    const projectId = parameter(request, 'id'),
      ownerId = owner(request),
      client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (
        !(
          await client.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2 FOR UPDATE', [
            projectId,
            ownerId,
          ])
        ).rowCount
      )
        throw new HttpError(404, 'Project not found.');
      const number = (
        await client.query(
          'SELECT COALESCE(max(number),0)+1 AS next FROM revisions WHERE project_id=$1',
          [projectId],
        )
      ).rows[0].next;
      const id = randomUUID();
      await client.query('INSERT INTO revisions(id,project_id,number) VALUES($1,$2,$3)', [
        id,
        projectId,
        number,
      ]);
      await client.query('COMMIT');
      return reply.code(201).send({ id, number });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });
  app.put(
    '/api/revisions/:id/assets/:assetId',
    { bodyLimit: MODEL_LIMIT, config: { rateLimit: { max: 100, timeWindow: '15 minutes' } } },
    async (request, reply) => {
      const id = parameter(request, 'id'),
        assetId = parameter(request, 'assetId');
      const revision = await ownedRevision(request, id);
      if (revision.status !== 'draft')
        throw new HttpError(409, 'Published revisions cannot be changed.');
      const mime = String(request.headers['content-type']).split(';')[0];
      if (!assetMimes.includes(mime)) throw new HttpError(415, 'Use GLB, PNG, JPEG, or WebP.');
      const key = randomUUID(),
        kind = mime === 'model/gltf-binary' ? 'model' : 'rendering';
      // Serialize reservations against publication; a stream in progress prevents
      // the revision from becoming public until every referenced asset is ready.
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const state = await client.query('SELECT status FROM revisions WHERE id=$1 FOR UPDATE', [
          id,
        ]);
        if (state.rows[0]?.status !== 'draft')
          throw new HttpError(409, 'Published revisions cannot be changed.');
        const count = (
          await client.query('SELECT count(*)::int AS count FROM assets WHERE revision_id=$1', [id])
        ).rows[0].count;
        if (count >= 51)
          throw new HttpError(400, 'A revision supports one model and up to 50 renderings.');
        await client.query(
          'INSERT INTO assets(id,revision_id,storage_key,kind,mime_type) VALUES($1,$2,$3,$4,$5)',
          [assetId, id, key, kind, mime],
        );
        await client.query('UPDATE revisions SET updated_at=now() WHERE id=$1', [id]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      try {
        const { size, checksum } = await storage.write(key, request.body as Readable, mime);
        await pool.query("UPDATE assets SET state='ready',byte_size=$2,checksum=$3 WHERE id=$1", [
          assetId,
          size,
          checksum,
        ]);
        await pool.query('UPDATE revisions SET updated_at=now() WHERE id=$1', [id]);
        return reply.code(201).send({ id: assetId, size, checksum });
      } catch (error) {
        await storage.remove(key);
        await pool.query('DELETE FROM assets WHERE id=$1 AND storage_key=$2', [assetId, key]);
        throw error;
      }
    },
  );
  app.post('/api/revisions/:id/publish', async (request) => {
    const id = parameter(request, 'id'),
      ownerId = owner(request),
      manifest = manifestSchema.parse(request.body),
      client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `SELECT r.* FROM revisions r JOIN projects p ON p.id=r.project_id
        WHERE r.id=$1 AND p.owner_id=$2 FOR UPDATE OF r`,
        [id, ownerId],
      );
      const revision = result.rows[0];
      if (!revision) throw new HttpError(404, 'Revision not found.');
      if (revision.status !== 'draft')
        throw new HttpError(409, 'Published revisions cannot be changed.');
      const assets = (await client.query('SELECT * FROM assets WHERE revision_id=$1', [id])).rows;
      const ids = assetIds(manifest);
      if (
        assets.length !== ids.length ||
        assets.some(
          (a) =>
            a.state !== 'ready' ||
            !ids.includes(a.id) ||
            (a.id === manifest.modelAssetId ? a.kind !== 'model' : a.kind !== 'rendering'),
        )
      )
        throw new HttpError(409, 'Upload all referenced assets before publishing.');
      for (const asset of assets)
        if ((await stat(storage.path(asset.storage_key))).size !== Number(asset.byte_size))
          throw new HttpError(409, 'An uploaded asset is incomplete. Upload a new revision.');
      await client.query(
        "UPDATE revisions SET manifest=$2,status='published',published_at=now(),updated_at=now() WHERE id=$1",
        [id, manifest],
      );
      await client.query(
        'UPDATE projects SET title=$2,description=$3,updated_at=now() WHERE id=$1',
        [revision.project_id, manifest.title, manifest.description],
      );
      await client.query('COMMIT');
      return { id, number: revision.number, status: 'published' };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/revisions/:id', async (request) => {
    const revision = await ownedRevision(request, parameter(request, 'id'));
    if (revision.status !== 'published')
      throw new HttpError(409, 'This revision has not been published.');
    return { id: revision.id, number: revision.number, manifest: revision.manifest };
  });
  app.get('/api/revisions/:id/upload-state', async (request) => {
    const revision = await ownedRevision(request, parameter(request, 'id'));
    const ready = (
      await pool.query("SELECT id FROM assets WHERE revision_id=$1 AND state='ready'", [
        revision.id,
      ])
    ).rows.map((row) => row.id);
    return { status: revision.status, ready };
  });
  app.post('/api/revisions/:id/share-links', async (request, reply) => {
    const revision = await ownedRevision(request, parameter(request, 'id'));
    if (revision.status !== 'published') throw new HttpError(409, 'Publish the revision first.');
    const input = z
      .object({
        label: z.string().max(100).default(''),
        expiresAt: z.iso.datetime().nullable().default(null),
      })
      .strict()
      .parse(request.body);
    if (input.expiresAt && Date.parse(input.expiresAt) <= Date.now())
      throw new HttpError(400, 'Choose a future expiry date.');
    const id = randomUUID(),
      token = randomBytes(32).toString('base64url');
    await pool.query(
      'INSERT INTO share_links(id,revision_id,token_hash,label,expires_at) VALUES($1,$2,$3,$4,$5)',
      [id, revision.id, hash(token), input.label, input.expiresAt],
    );
    return reply.code(201).send({ id, url: `${config.origin}/s#${token}` });
  });
  app.delete('/api/share-links/:id', async (request) => {
    const result = await pool.query(
      `UPDATE share_links s SET revoked_at=COALESCE(revoked_at,now()) FROM revisions r,projects p
      WHERE s.id=$1 AND s.revision_id=r.id AND r.project_id=p.id AND p.owner_id=$2 RETURNING s.id`,
      [parameter(request, 'id'), owner(request)],
    );
    if (!result.rowCount) throw new HttpError(404, 'Link not found.');
    return { ok: true };
  });
  const sharedRevision = async (request: FastifyRequest) => {
    const header = request.headers.authorization;
    if (!header || !/^Bearer [A-Za-z0-9_-]{43}$/.test(header))
      throw new HttpError(404, 'This proposal link is unavailable or has expired.');
    const result = await pool.query(
      `SELECT r.* FROM share_links s JOIN revisions r ON r.id=s.revision_id
      WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND (s.expires_at IS NULL OR s.expires_at>now()) AND r.status='published'`,
      [hash(header.slice(7))],
    );
    if (!result.rowCount)
      throw new HttpError(404, 'This proposal link is unavailable or has expired.');
    return result.rows[0];
  };
  app.get('/api/shared', async (request) => {
    const r = await sharedRevision(request);
    return { number: r.number, manifest: r.manifest };
  });
  app.get('/api/shared/assets/:assetId', async (request, reply) => {
    const revision = await sharedRevision(request),
      id = parameter(request, 'assetId');
    if (!assetIds(manifestSchema.parse(revision.manifest)).includes(id))
      throw new HttpError(404, 'Asset not found.');
    const result = await pool.query(
      "SELECT * FROM assets WHERE id=$1 AND revision_id=$2 AND state='ready'",
      [id, revision.id],
    );
    const asset = result.rows[0];
    if (!asset) throw new HttpError(404, 'Asset not found.');
    return reply
      .type(asset.mime_type)
      .header('Content-Length', asset.byte_size)
      .send(storage.read(asset.storage_key));
  });
  app.get('/api/revisions/:id/assets/:assetId', async (request, reply) => {
    const revision = await ownedRevision(request, parameter(request, 'id'));
    const asset = (
      await pool.query("SELECT * FROM assets WHERE id=$1 AND revision_id=$2 AND state='ready'", [
        parameter(request, 'assetId'),
        revision.id,
      ])
    ).rows[0];
    if (!asset) throw new HttpError(404, 'Asset not found.');
    return reply
      .type(asset.mime_type)
      .header('Content-Length', asset.byte_size)
      .send(storage.read(asset.storage_key));
  });
  if (
    config.frontendPath &&
    (await stat(config.frontendPath).then(
      (s) => s.isDirectory(),
      () => false,
    ))
  ) {
    await app.register(serveStatic, {
      root: config.frontendPath,
      wildcard: false,
      index: false,
      dotfiles: 'deny',
    });
    app.setNotFoundHandler((request, reply) => {
      if (
        request.method === 'GET' &&
        /^\/(?:s|projects|revision\/[0-9a-f-]{36})?\/?$/.test(request.url.split('?')[0])
      )
        return reply.header('Cache-Control', 'no-cache').sendFile('index.html');
      return reply.code(404).send({ error: 'Not found.' });
    });
  }
  return app;
}
