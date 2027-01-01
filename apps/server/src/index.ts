import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';

export { createApp, type CreateAppOptions } from './app';
export { createProductionDatabase, createPgPoolDatabase, migrate, queryRows } from './db';
export type { Database, DbHandle } from './db';

function isDirectExecution(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return path.resolve(entry) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  const host = process.env.HOST || '0.0.0.0';
  const parsedPort = Number(process.env.PORT || 3000);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 3000;

  createApp({ logger: true })
    .then((app) => app.listen({ host, port }))
    .catch((error: unknown) => {
      console.error('Failed to start Biology server:', error instanceof Error ? error.message : String(error));
      process.exit(1);
    });
}
