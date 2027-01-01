import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

function resolveSslConfig(connectionString?: string): PoolConfig['ssl'] {
  const flag = (process.env['DB_SSL'] ?? '').trim().toLowerCase();
  if (flag === 'false' || flag === '0' || flag === 'off' || flag === 'disable') {
    return false;
  }
  if (flag === 'true' || flag === '1' || flag === 'on' || flag === 'require') {
    return { rejectUnauthorized: process.env['DB_SSL_REJECT_UNAUTHORIZED'] !== 'false' };
  }
  if (connectionString && /[?&]sslmode=(require|verify-ca|verify-full)/i.test(connectionString)) {
    return { rejectUnauthorized: process.env['DB_SSL_REJECT_UNAUTHORIZED'] !== 'false' };
  }
  return undefined;
}

function buildPoolConfig(): PoolConfig {
  const isServerless = Boolean(process.env['VERCEL']);
  const configuredMax = Number(process.env['DB_POOL_MAX']);
  const max =
    Number.isFinite(configuredMax) && configuredMax > 0
      ? Math.floor(configuredMax)
      : isServerless
        ? 3
        : 15;

  const connectionString = process.env['DATABASE_URL']?.trim();
  const ssl = resolveSslConfig(connectionString);

  if (connectionString) {
    return {
      connectionString,
      ...(ssl !== undefined ? { ssl } : {}),
      max,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000,
      allowExitOnIdle: isServerless,
    };
  }

  return {
    host: process.env['SQL_HOST'],
    port: process.env['SQL_PORT'] ? Number(process.env['SQL_PORT']) : 5432,
    user: process.env['SQL_USER'],
    password: process.env['SQL_PASSWORD'],
    database: process.env['SQL_DB_NAME'],
    ...(ssl !== undefined ? { ssl } : {}),
    max,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
    allowExitOnIdle: isServerless,
  };
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool(buildPoolConfig());

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
export { pool };
