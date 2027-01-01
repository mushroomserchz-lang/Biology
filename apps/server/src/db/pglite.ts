import { PGlite } from '@electric-sql/pglite';
import { drizzle as createPgliteDrizzle } from 'drizzle-orm/pglite';
import type { DbHandle, Database } from './index';
import { schema } from './schema';

type PgliteQueryable = Pick<PGlite, 'query' | 'exec'>;

function makePgliteHandle(
  client: PgliteQueryable,
  state: { savepointSeq: number },
  isRoot: boolean,
  root?: PGlite,
): DbHandle {
  const orm = createPgliteDrizzle(client as unknown as PGlite, { schema });
  return {
    orm,
    async query<T>(text: string, params?: unknown[]): Promise<T[]> {
      const result = await client.query(text, params ?? []);
      return result.rows as T[];
    },
    async exec(text: string): Promise<void> {
      await client.exec(text);
    },
    async transaction<T>(fn: (tx: DbHandle) => Promise<T>): Promise<T> {
      if (isRoot && root) {
        return root.transaction(async (pgTx) => {
          const txHandle = makePgliteHandle(pgTx, state, false);
          return fn(txHandle);
        });
      }
      const name = `sp_${++state.savepointSeq}`;
      await client.exec(`savepoint ${name}`);
      try {
        const result = await fn(makePgliteHandle(client, state, false));
        await client.exec(`release savepoint ${name}`);
        return result;
      } catch (error) {
        try {
          await client.exec(`rollback to savepoint ${name}`);
          await client.exec(`release savepoint ${name}`);
        } catch {
          // Surface original failure.
        }
        throw error;
      }
    },
  };
}

export async function createPgliteDatabase(dataDir?: string): Promise<Database> {
  const pglite = dataDir ? new PGlite(dataDir) : new PGlite();
  await pglite.waitReady;
  const state = { savepointSeq: 0 };
  const handle = makePgliteHandle(pglite, state, true, pglite);
  return {
    ...handle,
    kind: 'pglite',
    async close(): Promise<void> {
      await pglite.close();
    },
  };
}
