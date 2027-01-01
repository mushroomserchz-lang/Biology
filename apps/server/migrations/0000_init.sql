create table if not exists users (
  id text primary key,
  github_id text not null unique,
  username text not null,
  avatar_url text,
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  token_hash text primary key,
  user_id text references users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists sessions_user_id_idx on sessions (user_id);
create index if not exists sessions_expires_at_idx on sessions (expires_at);

create table if not exists cloud_snapshots (
  id text primary key,
  user_id text not null,
  local_world_id text not null,
  name text not null,
  zone text not null check (zone in ('normal', 'special')),
  provenance text not null check (provenance in ('native', 'imported', 'sandbox')),
  is_manual boolean not null,
  pinned boolean not null default false,
  tick integer not null,
  sim_time_seconds double precision not null,
  generation_index integer not null,
  organism_count integer not null,
  species_count integer not null,
  size_bytes integer not null,
  checksum text not null,
  payload_text text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cloud_snapshots_user_zone_idx on cloud_snapshots (user_id, zone);
create index if not exists cloud_snapshots_scope_idx on cloud_snapshots (user_id, local_world_id, zone, is_manual, pinned);

create table if not exists retrieval_codes (
  id text primary key,
  code_hash text not null unique,
  creator_user_id text references users(id) on delete cascade,
  kind text not null check (kind in ('organism', 'full-backup', 'world-snapshot', 'gene-pack')),
  visibility text not null check (visibility in ('public', 'private')),
  recipient_github_username text,
  size_bytes integer not null,
  download_count integer not null default 0,
  revoked_at timestamptz,
  payload_text text not null,
  created_at timestamptz not null default now()
);
create index if not exists retrieval_codes_creator_idx on retrieval_codes (creator_user_id);

create table if not exists market_listings (
  id text primary key,
  seller_id text not null,
  seller_name text not null,
  blueprint_json jsonb not null,
  price_energy integer not null check (price_energy > 0),
  status text not null check (status in ('active', 'sold', 'cancelled')),
  buyer_id text,
  created_at timestamptz not null default now()
);
create index if not exists market_listings_status_idx on market_listings (status, created_at desc);

create table if not exists market_ownerships (
  id text primary key,
  listing_id text not null,
  buyer_id text not null,
  blueprint_json jsonb not null,
  created_at timestamptz not null default now(),
  constraint market_ownerships_buyer_listing_unique unique (buyer_id, listing_id)
);
create index if not exists market_ownerships_buyer_idx on market_ownerships (buyer_id);

create table if not exists wallets (
  user_id text primary key,
  balance integer not null default 1000 check (balance >= 0)
);

create table if not exists currency_ledger (
  id text primary key,
  user_id text not null,
  delta integer not null,
  balance_after integer not null,
  reason text not null,
  reference_id text,
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);
create index if not exists currency_ledger_user_idx on currency_ledger (user_id, created_at desc);

create table if not exists research_stipends (
  user_id text not null,
  bucket text not null,
  primary key (user_id, bucket)
);

create table if not exists leaderboard_entries (
  id text primary key,
  user_id text not null,
  username text not null,
  category text not null check (category in ('diversity', 'generations', 'neural-complexity', 'longevity', 'morphology')),
  score double precision not null,
  species_count integer not null,
  generation_index integer not null,
  max_cells_per_organism integer not null,
  world_years double precision not null,
  review_status text not null check (review_status in ('clean', 'flagged')),
  review_reasons jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint leaderboard_entries_user_category_unique unique (user_id, category)
);
create index if not exists leaderboard_entries_category_idx on leaderboard_entries (category, review_status, score desc);
