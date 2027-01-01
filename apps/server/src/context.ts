import type { Database } from './db';

export interface AppContext {
  db: Database;
  env: Record<string, string | undefined>;
  appOrigin: string;
  secureCookies: boolean;
  oauthConfigured: boolean;
  fetchImpl: typeof fetch;
  autoSnapshotsLimit: number;
  manualSlotsLimit: number;
  maxCloudSnapshotBytes: number;
  maxPinnedPerZone: number;
}
