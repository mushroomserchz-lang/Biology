import type {
  CloudWorldSummary,
  CurrencyLedgerEntry,
  GeneCardBlueprint,
  LeaderboardEntry,
  MarketListing,
  RetrievalCodeRecord,
} from '@biology/shared';
import { toIso } from './http';

export function toCloudWorldSummary(row: Record<string, any>): CloudWorldSummary {
  return {
    id: String(row.id),
    localWorldId: String(row.local_world_id),
    name: String(row.name),
    zone: row.zone === 'special' ? 'special' : 'normal',
    provenance:
      row.provenance === 'sandbox' ? 'sandbox' : row.provenance === 'imported' ? 'imported' : 'native',
    isManual: Boolean(row.is_manual),
    pinned: Boolean(row.pinned),
    tick: Number(row.tick),
    simTimeSeconds: Number(row.sim_time_seconds),
    generationIndex: Number(row.generation_index),
    organismCount: Number(row.organism_count),
    speciesCount: Number(row.species_count),
    sizeBytes: Number(row.size_bytes),
    checksum: String(row.checksum),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function toRetrievalCodeRecord(row: Record<string, any>): RetrievalCodeRecord {
  return {
    id: String(row.id),
    kind: row.kind,
    visibility: row.visibility === 'private' ? 'private' : 'public',
    recipientGithubUsername:
      row.recipient_github_username == null ? null : String(row.recipient_github_username),
    sizeBytes: Number(row.size_bytes),
    downloadCount: Number(row.download_count),
    revokedAt: row.revoked_at == null ? null : toIso(row.revoked_at),
    createdAt: toIso(row.created_at),
  };
}

function parseJsonField<T>(value: unknown): T {
  if (typeof value === 'string') return JSON.parse(value) as T;
  return value as T;
}

export function toMarketListing(row: Record<string, any>): MarketListing {
  return {
    id: String(row.id),
    sellerId: String(row.seller_id),
    sellerName: String(row.seller_name),
    blueprint: parseJsonField<GeneCardBlueprint>(row.blueprint_json),
    priceEnergy: Number(row.price_energy),
    status: row.status,
    buyerId: row.buyer_id == null ? null : String(row.buyer_id),
    createdAt: toIso(row.created_at),
  };
}

export function toLedgerEntry(row: Record<string, any>): CurrencyLedgerEntry {
  return {
    id: String(row.id),
    delta: Number(row.delta),
    balanceAfter: Number(row.balance_after),
    reason: String(row.reason),
    referenceId: row.reference_id == null ? null : String(row.reference_id),
    createdAt: toIso(row.created_at),
  };
}

export function toLeaderboardEntry(row: Record<string, any>): LeaderboardEntry {
  const reasons = parseJsonField<unknown>(row.review_reasons);
  return {
    id: String(row.id),
    userId: String(row.user_id),
    username: String(row.username),
    category: row.category,
    score: Number(row.score),
    speciesCount: Number(row.species_count),
    generationIndex: Number(row.generation_index),
    maxCellsPerOrganism: Number(row.max_cells_per_organism),
    worldYears: Number(row.world_years),
    reviewStatus: row.review_status === 'flagged' ? 'flagged' : 'clean',
    reviewReasons: Array.isArray(reasons) ? reasons.map(String) : [],
    createdAt: toIso(row.created_at),
  };
}
