import { buildApp } from './app.js';
import { configFromEnv } from './config.js';
import { connectDatabase, migrate } from './database.js';
import { provisionOwner } from './passwords.js';

const config = configFromEnv();
const pool = connectDatabase(config.databaseUrl);
await migrate(pool);
await provisionOwner(pool, config.ownerEmail, config.ownerPassword);
const app = await buildApp(config, pool, true);
await app.listen({ port: config.port, host: config.host });
const expire = setInterval(() => {
  void pool
    .query('DELETE FROM sessions WHERE expires_at<now()')
    .catch((error) => app.log.error({ err: error }, 'Session cleanup failed'));
}, 3600000);
expire.unref();
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, async () => {
    clearInterval(expire);
    await app.close();
    await pool.end();
  });
