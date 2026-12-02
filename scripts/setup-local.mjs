import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const databasePassword = randomBytes(24).toString('hex');
const ownerPassword = randomBytes(18).toString('base64url');
const content = `APP_ORIGIN=http://127.0.0.1:5188
DATABASE_URL=postgresql://rhino_viewer:${databasePassword}@127.0.0.1:55432/rhino_viewer
POSTGRES_PASSWORD=${databasePassword}
SESSION_SECRET=${randomBytes(48).toString('hex')}
OWNER_EMAIL=owner@rhino.local
OWNER_PASSWORD=${ownerPassword}
STORAGE_PATH=./data/assets
HOST=127.0.0.1
PORT=5190
`;
try {
  await writeFile('.env', content, { flag: 'wx', mode: 0o600 });
  console.log(
    'Created .env with unique local credentials. Read OWNER_EMAIL and OWNER_PASSWORD there to sign in.',
  );
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('.env already exists; existing configuration was preserved.');
}
