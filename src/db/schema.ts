import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  check,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  displayName: text('display_name').notNull(),
  email: text('email'),
  authProvider: text('auth_provider').notNull().default('guest'), // 'google' | 'guest'
  recoveryCodeHash: text('recovery_code_hash'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const characters = pgTable('characters', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  realName: text('real_name').notNull(),
  aliases: jsonb('aliases').$type<string[]>().notNull().default([]),
  movieTitle: text('movie_title').notNull(),
  movieYear: integer('movie_year').notNull(),
  universe: text('universe').notNull(),
  actor: text('actor').notNull(),
  category: text('category').notNull(), // 'Hero' | 'Villain' | 'Antihero' | 'Combatant'
  teamAffiliation: text('team_affiliation').notNull(),
  movieVersion: text('movie_version').notNull(),
  imageUrl: text('image_url'),
  themeColor: text('theme_color').notNull().default('#141D32'),
  accentColor: text('accent_color').notNull().default('#9B6DFF'),
  secondaryColor: text('secondary_color').notNull().default('#32D5F5'),
  cardStyle: text('card_style').notNull().default('kinetic'),
  verificationStatus: text('verification_status').notNull().default('awaiting_artwork'), // 'verified' | 'awaiting_artwork'
  imageSource: text('image_source').notNull().default('Awaiting licensed movie portrait'),
  emblemKey: text('emblem_key').notNull().default('shield'),
  shortDescription: text('short_description').notNull(),
  origin: text('origin').notNull(),
  powers: jsonb('powers').$type<string[]>().notNull().default([]),
  abilities: jsonb('abilities').$type<string[]>().notNull().default([]),
  weapons: jsonb('weapons').$type<string[]>().notNull().default([]),
  specialMoves: jsonb('special_moves').$type<string[]>().notNull().default([]),
  weaknesses: jsonb('weaknesses').$type<string[]>().notNull().default([]),
  feats: jsonb('feats').$type<string[]>().notNull().default([]),
  connections: jsonb('connections').$type<string[]>().notNull().default([]),
  strength: integer('strength').notNull(),
  speed: integer('speed').notNull(),
  durability: integer('durability').notNull(),
  intelligence: integer('intelligence').notNull(),
  energyProjection: integer('energy_projection').notNull(),
  combatSkills: integer('combat_skills').notNull(),
  tier: text('tier').notNull(), // 'S' | 'A' | 'B' | 'C'
  globalRank: integer('global_rank').notNull(),
  basePrice: numeric('base_price', { precision: 14, scale: 2 }).notNull().default('1.00'),
  imageAttribution: text('image_attribution').notNull().default(''),
  pendingReason: text('pending_reason'),
  isEnabled: boolean('is_enabled').notNull().default(true),
  lastValidatedAt: timestamp('last_validated_at'),
  tmdbMovieId: integer('tmdb_movie_id'),
  tmdbPersonId: integer('tmdb_person_id'),
});

export const rooms = pgTable('rooms', {
  id: uuid('id').defaultRandom().primaryKey(),
  roomCode: text('room_code').notNull().unique(),
  hostUserId: integer('host_user_id')
    .references(() => users.id)
    .notNull(),
  coHostUserId: integer('co_host_user_id').references(() => users.id),
  roomName: text('room_name').notNull(),
  maxPlayers: integer('max_players').notNull().default(10),
  minPlayers: integer('min_players').notNull().default(2),
  currencyCode: text('currency_code').notNull().default('INR'),
  currencySymbol: text('currency_symbol').notNull().default('₹'),
  displayUnit: text('display_unit').notNull().default('crores'),
  startingPurse: numeric('starting_purse', { precision: 14, scale: 2 }).notNull().default('50.00'),
  characterSlots: integer('character_slots').notNull().default(7),
  startingBid: numeric('starting_bid', { precision: 14, scale: 2 }).notNull().default('1.00'),
  countdownSeconds: integer('countdown_seconds').notNull().default(20),
  antiSnipeSeconds: integer('anti_snipe_seconds').notNull().default(5),
  warningSeconds: integer('warning_seconds').notNull().default(5),
  auctionSpeed: text('auction_speed').notNull().default('normal'), // 'slow' | 'normal' | 'fast'
  bidIncrements: jsonb('bid_increments').$type<number[]>().notNull().default([1, 2, 5, 10]),
  allowSpectators: boolean('allow_spectators').notNull().default(true),
  hostGraceSeconds: integer('host_grace_seconds').notNull().default(30),
  unsoldRule: text('unsold_rule').notNull().default('reauction'),
  budgetExhaustedPolicy: text('budget_exhausted_policy').notNull().default('disable_keep_slots'),
  autoAllocateMaxCount: integer('auto_allocate_max_count').notNull().default(2),
  autoAllocatePrice: numeric('auto_allocate_price', { precision: 14, scale: 2 }).notNull().default('0.50'),
  autoAllocateTiers: jsonb('auto_allocate_tiers').$type<string[]>().notNull().default(['C', 'B']),
  allowAutoAllocateCombatants: boolean('allow_auto_allocate_combatants').notNull().default(true),
  minPurseThreshold: numeric('min_purse_threshold', { precision: 14, scale: 2 }).notNull().default('0.00'),
  hostHandoverPolicy: text('host_handover_policy').notNull().default('cohost_then_earliest'),
  allowOriginalHostReturn: boolean('allow_original_host_return').notNull().default(true),
  originalHostUserId: integer('original_host_user_id').references(() => users.id),
  isPrivate: boolean('is_private').notNull().default(false),
  sharedDeviceMode: boolean('shared_device_mode').notNull().default(false),
  isLobbyLocked: boolean('is_lobby_locked').notNull().default(false),
  tradingEnabled: boolean('trading_enabled').notNull().default(true),
  tradeExpirySeconds: integer('trade_expiry_seconds').notNull().default(180),
  removedPlayerPolicy: text('removed_player_policy').notNull().default('freeze_roster'), // 'freeze_roster' | 'release_to_pool'
  selectedCategories: jsonb('selected_categories').$type<string[]>().notNull().default([]),
  selectedUniverses: jsonb('selected_universes').$type<string[]>().notNull().default([]),
  excludedCharacterIds: jsonb('excluded_character_ids').$type<string[]>().notNull().default([]),
  characterPoolIds: jsonb('character_pool_ids').$type<string[]>().notNull().default([]),
  reauctionQueueIds: jsonb('reauction_queue_ids').$type<string[]>().notNull().default([]),
  currentPoolIndex: integer('current_pool_index').notNull().default(0),
  status: text('status').notNull().default('WAITING'),
  pausedRemainingMs: integer('paused_remaining_ms'),
  settingsLocked: boolean('settings_locked').notNull().default(false),
  lastActivityAt: timestamp('last_activity_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const roomPlayers = pgTable(
  'room_players',
  {
    id: serial('id').primaryKey(),
    roomId: uuid('room_id')
      .references(() => rooms.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id)
      .notNull(),
    displayName: text('display_name').notNull(),
    avatarColor: text('avatar_color').notNull().default('#9B6DFF'),
    purseRemaining: numeric('purse_remaining', { precision: 14, scale: 2 }).notNull(),
    totalSpent: numeric('total_spent', { precision: 14, scale: 2 }).notNull().default('0.00'),
    slotsRemaining: integer('slots_remaining').notNull(),
    readyStatus: boolean('ready_status').notNull().default(false),
    connectionStatus: text('connection_status').notNull().default('online'),
    isHost: boolean('is_host').notNull().default(false),
    role: text('role').notNull().default('player'), // 'primary_host' | 'co_host' | 'player'
    budgetStatus: text('budget_status').notNull().default('active'), // 'active' | 'exhausted' | 'inactive' | 'slots_full'
    autoAllocationsUsed: integer('auto_allocations_used').notNull().default(0),
    isRemoved: boolean('is_removed').notNull().default(false),
    removedAt: timestamp('removed_at'),
    removedByUserId: integer('removed_by_user_id'),
    removedReason: text('removed_reason'),
    disconnectCount: integer('disconnect_count').notNull().default(0),
    lastDisconnectedAt: timestamp('last_disconnected_at'),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('room_players_room_user_uidx').on(table.roomId, table.userId),
    check('room_players_purse_non_negative', sql`${table.purseRemaining} >= 0`),
    check('room_players_spent_non_negative', sql`${table.totalSpent} >= 0`),
    check('room_players_slots_non_negative', sql`${table.slotsRemaining} >= 0`),
  ],
);

export const auctionRounds = pgTable('auction_rounds', {
  id: serial('id').primaryKey(),
  roomId: uuid('room_id')
    .references(() => rooms.id, { onDelete: 'cascade' })
    .notNull(),
  roundNumber: integer('round_number').notNull(),
  characterId: text('character_id')
    .references(() => characters.id)
    .notNull(),
  status: text('status').notNull().default('ACTIVE'),
  startingPrice: numeric('starting_price', { precision: 14, scale: 2 }).notNull(),
  currentBid: numeric('current_bid', { precision: 14, scale: 2 }).notNull(),
  highestBidderPlayerId: integer('highest_bidder_player_id').references(() => roomPlayers.id),
  passedPlayerIds: jsonb('passed_player_ids').$type<number[]>().notNull().default([]),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  endsAt: timestamp('ends_at'),
  pausedAt: timestamp('paused_at'),
  soldPrice: numeric('sold_price', { precision: 14, scale: 2 }),
  winnerPlayerId: integer('winner_player_id').references(() => roomPlayers.id),
  isReauction: boolean('is_reauction').notNull().default(false),
});

export const bids = pgTable(
  'bids',
  {
    id: serial('id').primaryKey(),
    auctionRoundId: integer('auction_round_id')
      .references(() => auctionRounds.id, { onDelete: 'cascade' })
      .notNull(),
    roomId: uuid('room_id')
      .references(() => rooms.id, { onDelete: 'cascade' })
      .notNull(),
    playerId: integer('player_id')
      .references(() => roomPlayers.id)
      .notNull(),
    bidAmount: numeric('bid_amount', { precision: 14, scale: 2 }).notNull(),
    clientRequestId: text('client_request_id'),
    acceptedAt: timestamp('accepted_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('bids_round_req_uidx').on(table.auctionRoundId, table.clientRequestId),
  ],
);

export const purchases = pgTable(
  'purchases',
  {
    id: serial('id').primaryKey(),
    roomId: uuid('room_id')
      .references(() => rooms.id, { onDelete: 'cascade' })
      .notNull(),
    playerId: integer('player_id')
      .references(() => roomPlayers.id)
      .notNull(),
    characterId: text('character_id')
      .references(() => characters.id)
      .notNull(),
    auctionRoundId: integer('auction_round_id').references(() => auctionRounds.id),
    purchasePrice: numeric('purchase_price', { precision: 14, scale: 2 }).notNull(),
    allocationType: text('allocation_type').notNull().default('auction'), // 'auction' | 'auto_allocated'
    purchasedAt: timestamp('purchased_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('purchases_room_character_uidx').on(table.roomId, table.characterId),
  ],
);

export const trades = pgTable(
  'trades',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    roomId: uuid('room_id')
      .references(() => rooms.id, { onDelete: 'cascade' })
      .notNull(),
    proposerPlayerId: integer('proposer_player_id')
      .references(() => roomPlayers.id)
      .notNull(),
    recipientPlayerId: integer('recipient_player_id')
      .references(() => roomPlayers.id)
      .notNull(),
    offeredCharacterIds: jsonb('offered_character_ids').$type<string[]>().notNull().default([]),
    requestedCharacterIds: jsonb('requested_character_ids').$type<string[]>().notNull().default([]),
    offeredCurrency: numeric('offered_currency', { precision: 14, scale: 2 }).notNull().default('0.00'),
    requestedCurrency: numeric('requested_currency', { precision: 14, scale: 2 }).notNull().default('0.00'),
    status: text('status').notNull().default('PENDING'), // 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED' | 'COUNTERED' | 'EXPIRED' | 'STALE'
    parentTradeId: uuid('parent_trade_id'),
    proposerSnapshotHash: text('proposer_snapshot_hash').notNull(),
    recipientSnapshotHash: text('recipient_snapshot_hash').notNull(),
    message: text('message'),
    expiresAt: timestamp('expires_at').notNull(),
    respondedAt: timestamp('responded_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    check('trades_offered_currency_non_negative', sql`${table.offeredCurrency} >= 0`),
    check('trades_requested_currency_non_negative', sql`${table.requestedCurrency} >= 0`),
  ],
);

export const auctionEvents = pgTable('auction_events', {
  id: serial('id').primaryKey(),
  roomId: uuid('room_id')
    .references(() => rooms.id, { onDelete: 'cascade' })
    .notNull(),
  actorPlayerId: integer('actor_player_id'),
  eventType: text('event_type').notNull(),
  summary: text('summary').notNull().default(''),
  eventData: jsonb('event_data').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const userHiddenRooms = pgTable(
  'user_hidden_rooms',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    roomId: uuid('room_id')
      .references(() => rooms.id, { onDelete: 'cascade' })
      .notNull(),
    hiddenAt: timestamp('hidden_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('user_hidden_rooms_user_room_uidx').on(table.userId, table.roomId)],
);

export const characterReports = pgTable('character_reports', {
  id: serial('id').primaryKey(),
  characterId: text('character_id')
    .references(() => characters.id, { onDelete: 'cascade' })
    .notNull(),
  roomId: uuid('room_id').references(() => rooms.id, { onDelete: 'set null' }),
  reporterUserId: integer('reporter_user_id').references(() => users.id, { onDelete: 'set null' }),
  reporterName: text('reporter_name').notNull().default('Anonymous'),
  category: text('category').notNull().default('rating'),
  details: text('details').notNull(),
  status: text('status').notNull().default('OPEN'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  hostedRooms: many(rooms),
  memberships: many(roomPlayers),
}));

export const roomsRelations = relations(rooms, ({ one, many }) => ({
  host: one(users, {
    fields: [rooms.hostUserId],
    references: [users.id],
  }),
  players: many(roomPlayers),
  rounds: many(auctionRounds),
  purchases: many(purchases),
  trades: many(trades),
  events: many(auctionEvents),
}));
