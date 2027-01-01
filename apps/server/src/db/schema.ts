import type { GeneCardBlueprint } from '@biology/shared';
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  githubId: text('github_id').notNull().unique(),
  username: text('username').notNull(),
  avatarUrl: text('avatar_url'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const cloudSnapshots = pgTable('cloud_snapshots', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  localWorldId: text('local_world_id').notNull(),
  name: text('name').notNull(),
  zone: text('zone').notNull(),
  provenance: text('provenance').notNull(),
  isManual: boolean('is_manual').notNull(),
  pinned: boolean('pinned').notNull().default(false),
  tick: integer('tick').notNull(),
  simTimeSeconds: doublePrecision('sim_time_seconds').notNull(),
  generationIndex: integer('generation_index').notNull(),
  organismCount: integer('organism_count').notNull(),
  speciesCount: integer('species_count').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  checksum: text('checksum').notNull(),
  payloadText: text('payload_text').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const retrievalCodes = pgTable('retrieval_codes', {
  id: text('id').primaryKey(),
  codeHash: text('code_hash').notNull().unique(),
  creatorUserId: text('creator_user_id').references(() => users.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  visibility: text('visibility').notNull(),
  recipientGithubUsername: text('recipient_github_username'),
  sizeBytes: integer('size_bytes').notNull(),
  downloadCount: integer('download_count').notNull().default(0),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  payloadText: text('payload_text').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const marketListings = pgTable('market_listings', {
  id: text('id').primaryKey(),
  sellerId: text('seller_id').notNull(),
  sellerName: text('seller_name').notNull(),
  blueprintJson: jsonb('blueprint_json').$type<GeneCardBlueprint>().notNull(),
  priceEnergy: integer('price_energy').notNull(),
  status: text('status').notNull(),
  buyerId: text('buyer_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const marketOwnerships = pgTable(
  'market_ownerships',
  {
    id: text('id').primaryKey(),
    listingId: text('listing_id').notNull(),
    buyerId: text('buyer_id').notNull(),
    blueprintJson: jsonb('blueprint_json').$type<GeneCardBlueprint>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('market_ownerships_buyer_listing_unique').on(t.buyerId, t.listingId)],
);

export const wallets = pgTable('wallets', {
  userId: text('user_id').primaryKey(),
  balance: integer('balance').notNull().default(1000),
});

export const currencyLedger = pgTable('currency_ledger', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  delta: integer('delta').notNull(),
  balanceAfter: integer('balance_after').notNull(),
  reason: text('reason').notNull(),
  referenceId: text('reference_id'),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const researchStipends = pgTable(
  'research_stipends',
  {
    userId: text('user_id').notNull(),
    bucket: text('bucket').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.bucket] })],
);

export const leaderboardEntries = pgTable(
  'leaderboard_entries',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    username: text('username').notNull(),
    category: text('category').notNull(),
    score: doublePrecision('score').notNull(),
    speciesCount: integer('species_count').notNull(),
    generationIndex: integer('generation_index').notNull(),
    maxCellsPerOrganism: integer('max_cells_per_organism').notNull(),
    worldYears: doublePrecision('world_years').notNull(),
    reviewStatus: text('review_status').notNull(),
    reviewReasons: jsonb('review_reasons').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('leaderboard_entries_user_category_unique').on(t.userId, t.category)],
);

export const schema = {
  users,
  sessions,
  cloudSnapshots,
  retrievalCodes,
  marketListings,
  marketOwnerships,
  wallets,
  currencyLedger,
  researchStipends,
  leaderboardEntries,
};
