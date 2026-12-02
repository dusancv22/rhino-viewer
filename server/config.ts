import { resolve } from 'node:path';

export type Config = {
  databaseUrl: string;
  storagePath: string;
  origin: string;
  sessionSecret: string;
  production: boolean;
  port: number;
  host: string;
  frontendPath?: string;
  ownerEmail?: string;
  ownerPassword?: string;
};
export function configFromEnv(): Config {
  const required = (name: string) => {
    const value = process.env[name];
    if (!value) throw new Error(`Set ${name} before starting the server.`);
    return value;
  };
  const origin = new URL(required('APP_ORIGIN'));
  const production = process.env.NODE_ENV === 'production';
  if (
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash ||
    origin.username ||
    origin.password ||
    !['http:', 'https:'].includes(origin.protocol) ||
    (production && origin.protocol !== 'https:')
  )
    throw new Error('APP_ORIGIN must be an origin without a path; production requires HTTPS.');
  const sessionSecret = required('SESSION_SECRET');
  if (sessionSecret.length < 32 || sessionSecret.includes('replace-me'))
    throw new Error('SESSION_SECRET needs at least 32 random characters.');
  return {
    databaseUrl: required('DATABASE_URL'),
    storagePath: resolve(process.env.STORAGE_PATH ?? 'data/assets'),
    origin: origin.origin,
    sessionSecret,
    production,
    port: Number(process.env.PORT ?? 5190),
    host: process.env.HOST ?? '127.0.0.1',
    frontendPath: resolve('dist'),
    ownerEmail: process.env.OWNER_EMAIL,
    ownerPassword: process.env.OWNER_PASSWORD,
  };
}
