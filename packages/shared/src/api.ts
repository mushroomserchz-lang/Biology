import { z } from 'zod';
import type { GeneCardBlueprint } from './genetics';

export const safeDisplayNameSchema = z.string().trim().min(1).max(120);

export interface AuthUser {
  id: string;
  githubId: string;
  username: string;
  avatarUrl: string | null;
  createdAt: string;
}

export interface AuthSessionResponse {
  user: AuthUser | null;
  oauthConfigured: boolean;
  cloudEnabled: boolean;
}

export interface CloudWorldSummary {
  id: string;
  localWorldId: string;
  name: string;
  zone: 'normal' | 'special';
  provenance: 'native' | 'imported' | 'sandbox';
  isManual: boolean;
  pinned: boolean;
  tick: number;
  simTimeSeconds: number;
  generationIndex: number;
  organismCount: number;
  speciesCount: number;
  sizeBytes: number;
  checksum: string;
  createdAt: string;
  updatedAt: string;
}

export interface CloudSaveRequest {
  localWorldId: string;
  name: string;
  kind: 'auto' | 'manual';
  pinned?: boolean;
  tick: number;
  simTimeSeconds: number;
  generationIndex: number;
  organismCount: number;
  speciesCount: number;
  encodedSnapshot: string;
  declaredOrigin: 'native' | 'imported' | 'sandbox';
  sandboxModified: boolean;
  importedFromExternalCode: boolean;
  zone: 'normal' | 'special';
  mergeMode?: 'replace-zone' | 'append';
}

export interface CloudSaveResponse {
  saved: CloudWorldSummary[];
  forcedZone: 'normal' | 'special';
  quarantined: boolean;
  reason: string;
}

export interface RetrievalCodeRecord {
  id: string;
  kind: 'organism' | 'full-backup' | 'world-snapshot' | 'gene-pack';
  visibility: 'public' | 'private';
  recipientGithubUsername: string | null;
  sizeBytes: number;
  downloadCount: number;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreateRetrievalCodeRequest {
  kind: RetrievalCodeRecord['kind'];
  visibility: 'public' | 'private';
  recipientGithubUsername?: string | null;
  encodedData: string;
}

export interface CreateRetrievalCodeResponse {
  code: string;
  record: RetrievalCodeRecord;
}

export interface MarketListing {
  id: string;
  sellerId: string;
  sellerName: string;
  blueprint: GeneCardBlueprint;
  priceEnergy: number;
  status: 'active' | 'sold' | 'cancelled';
  buyerId: string | null;
  createdAt: string;
}

export interface CreateMarketListingRequest {
  blueprint: GeneCardBlueprint;
  priceEnergy: number;
}

export interface CurrencyLedgerEntry {
  id: string;
  delta: number;
  balanceAfter: number;
  reason: string;
  referenceId: string | null;
  createdAt: string;
}

export interface LeaderboardEntry {
  id: string;
  userId: string;
  username: string;
  category: 'diversity' | 'generations' | 'neural-complexity' | 'longevity' | 'morphology';
  score: number;
  speciesCount: number;
  generationIndex: number;
  maxCellsPerOrganism: number;
  worldYears: number;
  reviewStatus: 'clean' | 'flagged';
  reviewReasons: string[];
  createdAt: string;
}

export interface LeaderboardSubmitRequest {
  category: LeaderboardEntry['category'];
  score: number;
  speciesCount: number;
  generationIndex: number;
  maxCellsPerOrganism: number;
  worldYears: number;
  zone: 'normal' | 'special';
}

export interface AccountExportManifest {
  formatVersion: number;
  exportedAt: string;
  sourceAccountUsername: string | null;
  containsEconomyCurrency: false;
  worlds: unknown[];
  organisms: unknown[];
  customGeneCards: unknown[];
  savedPresets: unknown[];
  codexMilestones: unknown[];
}

export interface GuestUpgradeRequest {
  guestWorlds: Array<{
    localWorldId: string;
    name: string;
    encodedSnapshot: string;
    tick: number;
    organismCount: number;
    speciesCount: number;
    declaredOrigin: 'native' | 'imported' | 'sandbox';
    sandboxModified: boolean;
    importedFromExternalCode: boolean;
  }>;
}

export const leaderBoardSubmitSchema = z.object({
  category: z.enum(['diversity', 'generations', 'neural-complexity', 'longevity', 'morphology']),
  score: z.number().finite().min(0).max(1e9),
  speciesCount: z.number().int().min(0).max(1e7),
  generationIndex: z.number().int().min(0).max(1e8),
  maxCellsPerOrganism: z.number().int().min(1).max(1e6),
  worldYears: z.number().finite().min(0).max(1e15),
  zone: z.enum(['normal', 'special'])
});

export const createMarketListingSchema = z.object({
  blueprint: z.custom<GeneCardBlueprint>((v) => Boolean(v && typeof v === 'object' && 'dnaSegment' in (v as object) && 'id' in (v as object)), 'invalid blueprint'),
  priceEnergy: z.number().int().min(1).max(1_000_000_000)
});
