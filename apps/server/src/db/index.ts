import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool, type PoolClient } from 'pg';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { drizzle as createNodePgDrizzle } from 'drizzle-orm/node-postgres';
import { schema } from './schema';

export type OrmDb = PgDatabase<any, any, any>;

export interface TransactionConfig {
  isolationLevel?: 'serializable' | 'read committed';
}

export interface DbHandle {
  readonly orm: OrmDb;
  query<T = Record<string, any>>(text: string, params?: unknown[]): Promise<T[]>;
  exec(text: string): Promise<void>;
  transaction<T>(fn: (tx: DbHandle) => Promise<T>, config?: TransactionConfig): Promise<T>;
}

export interface Database extends DbHandle {
  readonly kind: 'pg' | 'pglite';
  readonly pool?: Pool;
  close(): Promise<void>;
}

interface SharedState {
  savepointSeq: number;
}

async function runPgSavepoint<T>(
  client: PoolClient,
  state: SharedState,
  fn: (tx: DbHandle) => Promise<T>,
): Promise<T> {
  const name = `sp_${++state.savepointSeq}`;
  await client.query(`savepoint ${name}`);
  try {
    const result = await fn(makePgClientHandle(client, state));
    await client.query(`release savepoint ${name}`);
    return result;
  } catch (error) {
    try {
      await client.query(`rollback to savepoint ${name}`);
      await client.query(`release savepoint ${name}`);
    } catch {
      // Connection-level error; original error propagates.
    }
    throw error;
  }
}

function makePgClientHandle(client: PoolClient, state: SharedState): DbHandle {
  const orm = createNodePgDrizzle(client, { schema }) as unknown as OrmDb;
  return {
    orm,
    async query<T>(text: string, params?: unknown[]): Promise<T[]> {
      const result = params && params.length > 0 ? await client.query(text, params) : await client.query(text);
      return result.rows as T[];
    },
    async exec(text: string): Promise<void> {
      await client.query(text);
    },
    transaction<T>(fn: (tx: DbHandle) => Promise<T>): Promise<T> {
      return runPgSavepoint(client, state, fn);
    },
  };
}

export function createPgPoolDatabase(pool: Pool): Database {
  const orm = createNodePgDrizzle(pool, { schema }) as unknown as OrmDb;
  return {
    kind: 'pg',
    pool,
    orm,
    async query<T>(text: string, params?: unknown[]): Promise<T[]> {
      const result = params && params.length > 0 ? await pool.query(text, params) : await pool.query(text);
      return result.rows as T[];
    },
    async exec(text: string): Promise<void> {
      await pool.query(text);
    },
    async transaction<T>(fn: (tx: DbHandle) => Promise<T>, config?: TransactionConfig): Promise<T> {
      const client = await pool.connect();
      const state: SharedState = { savepointSeq: 0 };
      try {
        await client.query('begin');
        if (config?.isolationLevel === 'serializable') {
          await client.query('set transaction isolation level serializable');
        } else if (config?.isolationLevel === 'read committed') {
          await client.query('set transaction isolation level read committed');
        }
        const result = await fn(makePgClientHandle(client, state));
        await client.query('commit');
        return result;
      } catch (error) {
        try {
          await client.query('rollback');
        } catch {
          // Ignore rollback failure and surface original error.
        }
        throw error;
      } finally {
        client.release();
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

export async function queryRows<T = Record<string, any>>(
  handle: DbHandle,
  text: string,
  params?: unknown[],
): Promise<T[]> {
  return handle.query<T>(text, params);
}

export function createProductionDatabase(env: Record<string, string | undefined> = process.env): Database {
  const connectionString = env.DATABASE_URL;
  const max = Number(env.PG_POOL_MAX ?? 10);
  const pool = new Pool({
    ...(connectionString ? { connectionString } : {}),
    max: Number.isFinite(max) && max > 0 ? max : 10,
  });
  return createPgPoolDatabase(pool);
}

export function resolveMigrationsDir(
  migrationsPath?: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    migrationsPath,
    env.MIGRATIONS_DIR,
    process.env.MIGRATIONS_DIR,
    path.resolve(here, '../../migrations'),
    path.resolve(here, '../migrations'),
    path.resolve(here, 'migrations'),
    path.resolve(process.cwd(), 'migrations'),
    path.resolve(process.cwd(), 'apps/server/migrations'),
  ].filter((value): value is string => Boolean(value));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
      return candidate;
    }
  }
  throw new Error('Migrations directory not found');
}

export async function migrate(db: DbHandle, migrationsPath?: string): Promise<void> {
  await db.exec(
    'create table if not exists schema_migrations (filename text primary key, applied_at timestamptz not null default now())',
  );
  const dir = resolveMigrationsDir(migrationsPath);
  const entries = (await fs.promises.readdir(dir))
    .filter((file) => file.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  for (const file of entries) {
    const sqlText = await fs.promises.readFile(path.join(dir, file), 'utf8');
    await db.transaction(async (tx) => {
      const existing = await tx.query('select filename from schema_migrations where filename = $1', [file]);
      if (existing.length > 0) return;
      await tx.exec(sqlText);
      await tx.query('insert into schema_migrations (filename) values ($1) on conflict (filename) do nothing', [
        file,
      ]);
    });
  }
}
