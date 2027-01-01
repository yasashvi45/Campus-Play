-- Campus Play — Marvel Auction
-- Reference Versioned SQL Migration (PostgreSQL 15+)
-- NOTE: This workspace runs on Google Cloud SQL for PostgreSQL (region: asia-south1),
-- managed via Drizzle ORM (src/db/schema.ts). All statements are idempotent (IF NOT EXISTS)
-- so they never overwrite existing production rooms, wallets, purchases, or trade history.
--
-- If deploying to Supabase PostgreSQL later, run this script inside the Supabase SQL Editor
-- and keep all mutations strictly behind the Node.js/Express backend (never expose
-- service-role keys or database passwords in browser JavaScript).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  email TEXT,
  auth_provider TEXT NOT NULL DEFAULT 'guest',
  recovery_code_hash TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS characters (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  real_name TEXT NOT NULL,
  aliases JSONB NOT NULL DEFAULT '[]'::jsonb,
  movie_title TEXT NOT NULL,
  movie_year INTEGER NOT NULL,
  universe TEXT NOT NULL,
  actor TEXT NOT NULL,
  category TEXT NOT NULL,
  team_affiliation TEXT NOT NULL,
  movie_version TEXT NOT NULL,
  image_url TEXT,
  theme_color TEXT NOT NULL DEFAULT '#141D32',
  accent_color TEXT NOT NULL DEFAULT '#9B6DFF',
  secondary_color TEXT NOT NULL DEFAULT '#32D5F5',
  card_style TEXT NOT NULL DEFAULT 'kinetic',
  verification_status TEXT NOT NULL DEFAULT 'awaiting_artwork',
  image_source TEXT NOT NULL DEFAULT 'Awaiting licensed movie portrait',
  emblem_key TEXT NOT NULL DEFAULT 'shield',
  short_description TEXT NOT NULL,
  origin TEXT NOT NULL,
  powers JSONB NOT NULL DEFAULT '[]'::jsonb,
  abilities JSONB NOT NULL DEFAULT '[]'::jsonb,
  weapons JSONB NOT NULL DEFAULT '[]'::jsonb,
  special_moves JSONB NOT NULL DEFAULT '[]'::jsonb,
  weaknesses JSONB NOT NULL DEFAULT '[]'::jsonb,
  feats JSONB NOT NULL DEFAULT '[]'::jsonb,
  connections JSONB NOT NULL DEFAULT '[]'::jsonb,
  strength INTEGER NOT NULL,
  speed INTEGER NOT NULL,
  durability INTEGER NOT NULL,
  intelligence INTEGER NOT NULL,
  energy_projection INTEGER NOT NULL,
  combat_skills INTEGER NOT NULL,
  tier TEXT NOT NULL,
  global_rank INTEGER NOT NULL,
  base_price NUMERIC(14, 2) NOT NULL DEFAULT 1.00,
  image_attribution TEXT NOT NULL DEFAULT '',
  pending_reason TEXT,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_validated_at TIMESTAMP,
  tmdb_movie_id INTEGER,
  tmdb_person_id INTEGER
);

CREATE TABLE IF NOT EXISTS rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code TEXT NOT NULL UNIQUE,
  host_user_id INTEGER NOT NULL REFERENCES users(id),
  co_host_user_id INTEGER REFERENCES users(id),
  room_name TEXT NOT NULL,
  max_players INTEGER NOT NULL DEFAULT 10,
  min_players INTEGER NOT NULL DEFAULT 2,
  currency_code TEXT NOT NULL DEFAULT 'INR',
  currency_symbol TEXT NOT NULL DEFAULT '₹',
  display_unit TEXT NOT NULL DEFAULT 'crores',
  starting_purse NUMERIC(14, 2) NOT NULL DEFAULT 50.00,
  character_slots INTEGER NOT NULL DEFAULT 7,
  starting_bid NUMERIC(14, 2) NOT NULL DEFAULT 1.00,
  countdown_seconds INTEGER NOT NULL DEFAULT 20,
  anti_snipe_seconds INTEGER NOT NULL DEFAULT 5,
  warning_seconds INTEGER NOT NULL DEFAULT 5,
  auction_speed TEXT NOT NULL DEFAULT 'normal',
  bid_increments JSONB NOT NULL DEFAULT '[1, 2, 5, 10]'::jsonb,
  allow_spectators BOOLEAN NOT NULL DEFAULT TRUE,
  host_grace_seconds INTEGER NOT NULL DEFAULT 30,
  unsold_rule TEXT NOT NULL DEFAULT 'reauction',
  budget_exhausted_policy TEXT NOT NULL DEFAULT 'disable_keep_slots',
  auto_allocate_max_count INTEGER NOT NULL DEFAULT 2,
  auto_allocate_price NUMERIC(14, 2) NOT NULL DEFAULT 0.50,
  auto_allocate_tiers JSONB NOT NULL DEFAULT '["C", "B"]'::jsonb,
  allow_auto_allocate_combatants BOOLEAN NOT NULL DEFAULT TRUE,
  min_purse_threshold NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  host_handover_policy TEXT NOT NULL DEFAULT 'cohost_then_earliest',
  allow_original_host_return BOOLEAN NOT NULL DEFAULT TRUE,
  original_host_user_id INTEGER REFERENCES users(id),
  is_private BOOLEAN NOT NULL DEFAULT FALSE,
  shared_device_mode BOOLEAN NOT NULL DEFAULT FALSE,
  is_lobby_locked BOOLEAN NOT NULL DEFAULT FALSE,
  trading_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  trade_expiry_seconds INTEGER NOT NULL DEFAULT 180,
  removed_player_policy TEXT NOT NULL DEFAULT 'freeze_roster',
  selected_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
  selected_universes JSONB NOT NULL DEFAULT '[]'::jsonb,
  excluded_character_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  character_pool_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  reauction_queue_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  current_pool_index INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'WAITING',
  paused_remaining_ms INTEGER,
  settings_locked BOOLEAN NOT NULL DEFAULT FALSE,
  last_activity_at TIMESTAMP NOT NULL DEFAULT NOW(),
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS room_players (
  id SERIAL PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  display_name TEXT NOT NULL,
  avatar_color TEXT NOT NULL DEFAULT '#9B6DFF',
  purse_remaining NUMERIC(14, 2) NOT NULL,
  total_spent NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  slots_remaining INTEGER NOT NULL,
  ready_status BOOLEAN NOT NULL DEFAULT FALSE,
  connection_status TEXT NOT NULL DEFAULT 'online',
  is_host BOOLEAN NOT NULL DEFAULT FALSE,
  role TEXT NOT NULL DEFAULT 'player',
  budget_status TEXT NOT NULL DEFAULT 'active',
  auto_allocations_used INTEGER NOT NULL DEFAULT 0,
  is_removed BOOLEAN NOT NULL DEFAULT FALSE,
  removed_at TIMESTAMP,
  removed_by_user_id INTEGER,
  removed_reason TEXT,
  disconnect_count INTEGER NOT NULL DEFAULT 0,
  last_disconnected_at TIMESTAMP,
  joined_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT room_players_purse_non_negative CHECK (purse_remaining >= 0),
  CONSTRAINT room_players_spent_non_negative CHECK (total_spent >= 0),
  CONSTRAINT room_players_slots_non_negative CHECK (slots_remaining >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS room_players_room_user_uidx
  ON room_players (room_id, user_id);

CREATE TABLE IF NOT EXISTS auction_rounds (
  id SERIAL PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  round_number INTEGER NOT NULL,
  character_id TEXT NOT NULL REFERENCES characters(id),
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  starting_price NUMERIC(14, 2) NOT NULL,
  current_bid NUMERIC(14, 2) NOT NULL,
  highest_bidder_player_id INTEGER REFERENCES room_players(id),
  passed_player_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  started_at TIMESTAMP NOT NULL DEFAULT NOW(),
  ends_at TIMESTAMP,
  paused_at TIMESTAMP,
  sold_price NUMERIC(14, 2),
  winner_player_id INTEGER REFERENCES room_players(id),
  is_reauction BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS auction_rounds_room_status_idx
  ON auction_rounds (room_id, status, round_number DESC);

CREATE TABLE IF NOT EXISTS bids (
  id SERIAL PRIMARY KEY,
  auction_round_id INTEGER NOT NULL REFERENCES auction_rounds(id) ON DELETE CASCADE,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES room_players(id),
  bid_amount NUMERIC(14, 2) NOT NULL,
  client_request_id TEXT,
  accepted_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS bids_round_req_uidx
  ON bids (auction_round_id, client_request_id);

CREATE TABLE IF NOT EXISTS purchases (
  id SERIAL PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES room_players(id),
  character_id TEXT NOT NULL REFERENCES characters(id),
  auction_round_id INTEGER REFERENCES auction_rounds(id),
  purchase_price NUMERIC(14, 2) NOT NULL,
  allocation_type TEXT NOT NULL DEFAULT 'auction',
  purchased_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Guarantees each character can belong to at most one owner per room
CREATE UNIQUE INDEX IF NOT EXISTS purchases_room_character_uidx
  ON purchases (room_id, character_id);

CREATE TABLE IF NOT EXISTS trades (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  proposer_player_id INTEGER NOT NULL REFERENCES room_players(id),
  recipient_player_id INTEGER NOT NULL REFERENCES room_players(id),
  offered_character_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  requested_character_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  offered_currency NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  requested_currency NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'PENDING',
  parent_trade_id UUID,
  proposer_snapshot_hash TEXT NOT NULL,
  recipient_snapshot_hash TEXT NOT NULL,
  message TEXT,
  expires_at TIMESTAMP NOT NULL,
  responded_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT trades_offered_currency_non_negative CHECK (offered_currency >= 0),
  CONSTRAINT trades_requested_currency_non_negative CHECK (requested_currency >= 0)
);

CREATE TABLE IF NOT EXISTS auction_events (
  id SERIAL PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  actor_player_id INTEGER,
  event_type TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  event_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
