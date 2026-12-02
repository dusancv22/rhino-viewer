import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';
import type { SessionStore } from '@fastify/session';
import type { Session } from 'fastify';

export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export function connectDatabase(connectionString: string) {
  return new pg.Pool({ connectionString, max: 10, connectionTimeoutMillis: 5000 });
}
export async function migrate(pool: pg.Pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(73489101)');
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const directory = new URL('./migrations/', import.meta.url);
    for (const name of (await readdir(directory)).filter((n) => n.endsWith('.sql')).sort()) {
      if ((await client.query('SELECT name FROM schema_migrations WHERE name=$1', [name])).rowCount)
        continue;
      await client.query(await readFile(new URL(name, directory), 'utf8'));
      await client.query('INSERT INTO schema_migrations(name) VALUES($1)', [name]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
export function sessionStore(pool: pg.Pool): SessionStore {
  return {
    get(id, callback) {
      void pool
        .query('SELECT data FROM sessions WHERE id_hash=$1 AND expires_at>now()', [hash(id)])
        .then(
          (r) => callback(null, r.rows[0]?.data as Session | undefined),
          (e) => callback(e),
        );
    },
    set(id, data, callback) {
      void pool
        .query(
          'INSERT INTO sessions(id_hash,data,expires_at) VALUES($1,$2,$3) ON CONFLICT(id_hash) DO UPDATE SET data=$2,expires_at=$3',
          [hash(id), JSON.stringify(data), data.cookie.expires ?? new Date(Date.now() + 86400000)],
        )
        .then(
          () => callback(),
          (e) => callback(e),
        );
    },
    destroy(id, callback) {
      void pool.query('DELETE FROM sessions WHERE id_hash=$1', [hash(id)]).then(
        () => callback(),
        (e) => callback(e),
      );
    },
  };
}
