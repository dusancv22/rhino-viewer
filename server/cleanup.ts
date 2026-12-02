import { readdir, stat } from 'node:fs/promises';
import { configFromEnv } from './config.js';
import { connectDatabase } from './database.js';
import { LocalStorage } from './storage.js';

// Unfinished drafts expire after 24 hours. Published revisions are never selected.
const config = configFromEnv(),
  pool = connectDatabase(config.databaseUrl),
  storage = new LocalStorage(config.storagePath);
const client = await pool.connect();
try {
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(73489102)');
  const drafts = (
    await client.query(
      "SELECT id FROM revisions WHERE status='draft' AND updated_at<now()-interval '24 hours' FOR UPDATE",
    )
  ).rows.map((r) => r.id);
  const removed = drafts.length
    ? (
        await client.query('SELECT storage_key FROM assets WHERE revision_id=ANY($1::uuid[])', [
          drafts,
        ])
      ).rows
    : [];
  await client.query('DELETE FROM revisions WHERE id=ANY($1::uuid[])', [drafts]);
  await client.query('COMMIT');
  for (const asset of removed) await storage.remove(asset.storage_key);
  const referenced = new Set(
    (await client.query('SELECT storage_key FROM assets')).rows.map((r) => r.storage_key),
  );
  let orphans = 0;
  for (const name of await readdir(storage.root)) {
    const match = /^([0-9a-f-]{36})(\.tmp)?$/i.exec(name);
    if (!match || referenced.has(match[1])) continue;
    if ((await stat(storage.path(match[1], !!match[2]))).mtimeMs > Date.now() - 86400000) continue;
    await storage.remove(match[1]);
    orphans++;
  }
  console.log(
    JSON.stringify({
      removedDrafts: drafts.length,
      removedAssets: removed.length,
      removedOrphans: orphans,
    }),
  );
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  client.release();
  await pool.end();
}
