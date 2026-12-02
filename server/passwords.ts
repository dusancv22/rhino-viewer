import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type pg from 'pg';

const derive = promisify(scrypt);
export async function hashPassword(password: string) {
  if (password.length < 12 || password.length > 1024)
    throw new Error('Owner password must contain 12–1024 characters.');
  const salt = randomBytes(16).toString('hex');
  const key = (await derive(password, salt, 64)) as Buffer;
  return `scrypt:${salt}:${key.toString('hex')}`;
}
export async function verifyPassword(password: string, encoded: string) {
  const [, salt, expected] = encoded.split(':');
  if (!salt || !expected || password.length > 1024) return false;
  const key = (await derive(password, salt, 64)) as Buffer;
  const stored = Buffer.from(expected, 'hex');
  return key.length === stored.length && timingSafeEqual(key, stored);
}
export async function provisionOwner(pool: pg.Pool, email?: string, password?: string) {
  if ((await pool.query('SELECT id FROM owners LIMIT 1')).rowCount) return;
  if (!email || !password || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new Error('Set OWNER_EMAIL and OWNER_PASSWORD to provision the initial owner.');
  await pool.query(
    'INSERT INTO owners(id,email,password_hash) VALUES($1,$2,$3) ON CONFLICT(email) DO NOTHING',
    [randomUUID(), email.trim().toLowerCase(), await hashPassword(password)],
  );
}
