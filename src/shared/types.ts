export type CharacterCategory = 'Hero' | 'Villain' | 'Antihero' | 'Combatant';
export type CharacterTier = 'S' | 'A' | 'B' | 'C';
export type CardVisualStyle =
  | 'armor'
  | 'lightning'
  | 'cosmic'
  | 'mystic'
  | 'gamma'
  | 'kinetic'
  | 'web'
  | 'blade'
  | 'shadow'
  | 'flame'
  | 'mutant'
  | 'symbiote'
  | 'tech'
  | 'chaos';
export type VerificationStatus = 'verified' | 'awaiting_artwork';
export type CharacterEligibilityStatus =
  | 'VERIFIED_ELIGIBLE'
  | 'NEEDS_EVIDENCE'
  | 'NEEDS_MANUAL_REVIEW'
  | 'SUSPECTED_DUPLICATE'
  | 'CONFIRMED_DUPLICATE'
  | 'INELIGIBLE_COMIC_ONLY'
  | 'INELIGIBLE_TV_ONLY'
  | 'INELIGIBLE_NON_CHARACTER'
  | 'INELIGIBLE_NO_QUALIFYING_MOVIE_APPEARANCE';
export type ArtworkStatus =
  | 'VERIFIED_AUTHENTIC'
  | 'PENDING_REVIEW'
  | 'LICENSE_REVIEW'
  | 'WRONG_CHARACTER'
  | 'WRONG_MOVIE'
  | 'WRONG_VERSION'
  | 'DUPLICATE'
  | 'BROKEN'
  | 'REJECTED'
  | 'ORIGINAL_FALLBACK_ARTWORK';
export type LicenseStatus =
  | 'LICENSED'
  | 'PRESS_KIT'
  | 'ATTRIBUTION_REQUIRED'
  | 'FAIR_USE_REVIEW'
  | 'UNKNOWN'
  | 'UNLICENSED'
  | 'ORIGINAL_ARTWORK';
export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP' | 'AED' | 'CUSTOM';
export type DisplayUnit = 'regular' | 'thousands' | 'lakhs' | 'crores' | 'millions';
export type UnsoldRule = 'skip' | 'reauction';
export type AuctionSpeed = 'slow' | 'normal' | 'fast';
export type BudgetExhaustedPolicy =
  | 'disable_keep_slots'
  | 'auto_allocate_unsold'
  | 'leave_empty'
  | 'end_participation'
  | 'final_allocation_round';
export type HostHandoverPolicy = 'cohost_then_earliest' | 'cohost_only' | 'allow_return';
export type RemovedPlayerPolicy = 'freeze_roster' | 'release_to_pool';
export type PlayerRole = 'primary_host' | 'co_host' | 'player';
export type BudgetStatus = 'active' | 'exhausted' | 'inactive' | 'slots_full';
export type RoomStatus = 'WAITING' | 'LIVE' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED';
export type RoundStatus = 'ACTIVE' | 'PAUSED' | 'SOLD' | 'UNSOLD' | 'SKIPPED';
export type TradeStatus =
  | 'PENDING'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'COUNTERED'
  | 'EXPIRED'
  | 'STALE';

export interface CharacterRecord {
  id: string;
  name: string;
  realName: string;
  aliases: string[];
  movieTitle: string;
  movieYear: number;
  universe: string;
  actor: string;
  category: CharacterCategory;
  teamAffiliation: string;
  movieVersion: string;
  imageUrl: string | null;
  themeColor: string;
  accentColor: string;
  secondaryColor: string;
  cardStyle: CardVisualStyle;
  verificationStatus: VerificationStatus;
  imageSource: string;
  emblemKey: string;
  shortDescription: string;
  origin: string;
  powers: string[];
  abilities: string[];
  weapons: string[];
  specialMoves: string[];
  weaknesses: string[];
  feats: string[];
  connections: string[];
  strength: number;
  speed: number;
  durability: number;
  intelligence: number;
  energyProjection: number;
  combatSkills: number;
  tier: CharacterTier;
  globalRank: number;
  basePrice: number;
  imageAttribution?: string;
  pendingReason?: string | null;
  isEnabled?: boolean;
  lastValidatedAt?: string | null;
  tmdbMovieId?: number | null;
  tmdbPersonId?: number | null;
  artworkStatus?: ArtworkStatus;
  licenseStatus?: LicenseStatus;
  eligibilityStatus?: CharacterEligibilityStatus;
  eligibilityNote?: string;
  evidenceSources?: string[];
  appearanceHistory?: string[];
}

export interface AuthUserSummary {
  id: number;
  uid: string;
  displayName: string;
  email: string | null;
  authProvider: 'google' | 'guest';
  isAdmin?: boolean;
}

export interface RoomPlayerSnapshot {
  id: number;
  userId: number;
  displayName: string;
  avatarColor: string;
  purseRemaining: number;
  totalSpent: number;
  slotsRemaining: number;
  readyStatus: boolean;
  connectionStatus: 'online' | 'offline';
  isHost: boolean;
  role: PlayerRole;
  budgetStatus: BudgetStatus;
  autoAllocationsUsed: number;
  isRemoved: boolean;
  removedAt: string | null;
  removedReason: string | null;
  disconnectCount: number;
  lastDisconnectedAt: string | null;
  bidCount: number;
  tradeCount: number;
  purchasedCharacterIds: string[];
  purchases: Array<{
    characterId: string;
    purchasePrice: number;
    allocationType: 'auction' | 'auto_allocated';
    purchasedAt: string;
  }>;
}

export interface TradeOfferSnapshot {
  id: string;
  roomId: string;
  proposerPlayerId: number;
  proposerName: string;
  proposerAvatarColor: string;
  recipientPlayerId: number;
  recipientName: string;
  recipientAvatarColor: string;
  offeredCharacterIds: string[];
  requestedCharacterIds: string[];
  offeredCurrency: number;
  requestedCurrency: number;
  status: TradeStatus;
  parentTradeId: string | null;
  message: string | null;
  expiresAt: string;
  respondedAt: string | null;
  createdAt: string;
}

export interface BidEntry {
  id: number;
  auctionRoundId: number;
  playerId: number;
  playerName: string;
  avatarColor: string;
  bidAmount: number;
  acceptedAt: string;
}

export interface BidAcceptedDelta {
  roomId: string;
  roundId: number;
  currentBid: number;
  highestBidderPlayerId: number;
  highestBidderName: string;
  passedPlayerIds: number[];
  endsAt: string | null;
  extended: boolean;
  bidEntry: BidEntry;
  eventEntry: AuctionEventEntry;
  serverNow: number;
  serverProcessMs: number;
  clientRequestId: string | null;
}

export interface AuctionRoundSnapshot {
  id: number;
  roundNumber: number;
  characterId: string;
  character: CharacterRecord | null;
  status: RoundStatus;
  startingPrice: number;
  currentBid: number;
  highestBidderPlayerId: number | null;
  highestBidderName: string | null;
  passedPlayerIds: number[];
  startedAt: string;
  endsAt: string | null;
  pausedAt: string | null;
  soldPrice: number | null;
  winnerPlayerId: number | null;
  winnerName: string | null;
  isReauction: boolean;
}

export interface AuctionEventEntry {
  id: number;
  eventType: string;
  summary: string;
  eventData?: Record<string, unknown>;
  createdAt: string;
}

export interface RoomSummary {
  id: string;
  roomCode: string;
  roomName: string;
  hostUserId: number;
  coHostUserId: number | null;
  hostName: string;
  maxPlayers: number;
  minPlayers: number;
  playerCount: number;
  currencyCode: CurrencyCode;
  currencySymbol: string;
  displayUnit: DisplayUnit;
  startingPurse: number;
  characterSlots: number;
  startingBid: number;
  countdownSeconds: number;
  unsoldRule: UnsoldRule;
  budgetExhaustedPolicy: BudgetExhaustedPolicy;
  isPrivate: boolean;
  sharedDeviceMode: boolean;
  isLobbyLocked: boolean;
  tradingEnabled: boolean;
  removedPlayerPolicy: RemovedPlayerPolicy;
  status: RoomStatus;
  totalPoolCount: number;
  currentPoolIndex: number;
  isMember: boolean;
  isHost: boolean;
  isCoHost: boolean;
  canJoin: boolean;
  isHidden?: boolean;
  hasHistory?: boolean;
  canDelete?: boolean;
  createdAt: string;
  lastActivityAt: string;
}

export interface RoomStateSnapshot {
  room: {
    id: string;
    roomCode: string;
    roomName: string;
    hostUserId: number;
    coHostUserId: number | null;
    originalHostUserId: number | null;
    maxPlayers: number;
    minPlayers: number;
    currencyCode: CurrencyCode;
    currencySymbol: string;
    displayUnit: DisplayUnit;
    startingPurse: number;
    characterSlots: number;
    startingBid: number;
    countdownSeconds: number;
    antiSnipeSeconds: number;
    warningSeconds: number;
    auctionSpeed: AuctionSpeed;
    bidIncrements: number[];
    allowSpectators: boolean;
    hostGraceSeconds: number;
    unsoldRule: UnsoldRule;
    budgetExhaustedPolicy: BudgetExhaustedPolicy;
    autoAllocateMaxCount: number;
    autoAllocatePrice: number;
    autoAllocateTiers: string[];
    allowAutoAllocateCombatants: boolean;
    minPurseThreshold: number;
    hostHandoverPolicy: HostHandoverPolicy;
    allowOriginalHostReturn: boolean;
    isPrivate: boolean;
    sharedDeviceMode: boolean;
    isLobbyLocked: boolean;
    tradingEnabled: boolean;
    tradeExpirySeconds: number;
    removedPlayerPolicy: RemovedPlayerPolicy;
    settingsLocked: boolean;
    selectedCategories: string[];
    selectedUniverses: string[];
    totalPoolCount: number;
    remainingPoolCount: number;
    reauctionQueueCount: number;
    soldCount: number;
    unsoldCount: number;
    currentPoolIndex: number;
    status: RoomStatus;
    pausedRemainingMs: number | null;
    createdAt: string;
    lastActivityAt: string;
  };
  serverNow: number;
  players: RoomPlayerSnapshot[];
  currentRound: AuctionRoundSnapshot | null;
  lastCompletedRound: AuctionRoundSnapshot | null;
  recentlyAuctioned: Array<{
    roundId: number;
    characterId: string;
    characterName: string;
    tier: CharacterTier;
    status: RoundStatus;
    winnerName: string | null;
    soldPrice: number | null;
  }>;
  unsoldCharacters: Array<{
    characterId: string;
    characterName: string;
    tier: CharacterTier;
    queued: boolean;
  }>;
  bidHistory: BidEntry[];
  myBids: Array<{
    id: number;
    characterName: string;
    bidAmount: number;
    acceptedAt: string;
  }>;
  recentEvents: AuctionEventEntry[];
  trades: TradeOfferSnapshot[];
  tradeHistory: TradeOfferSnapshot[];
  mePlayerId: number | null;
  isHost: boolean;
  isCoHost: boolean;
  isOriginalHost: boolean;
  isSpectator: boolean;
  canClaimHost: boolean;
}

export interface TeamScoreBreakdown {
  playerId: number;
  displayName: string;
  avatarColor: string;
  rank: number;
  startingPurse: number;
  totalSpent: number;
  purseRemaining: number;
  slotsFilled: number;
  maxSlots: number;
  avgAttributes: {
    strength: number;
    speed: number;
    durability: number;
    intelligence: number;
    energyProjection: number;
    combatSkills: number;
  };
  meanAttributeScore: number;
  synergyScore: number;
  slotCompletionScore: number;
  purseEfficiencyScore: number;
  championshipIndex: number;
  attributeBalanceStdDev: number;
  highestRankedCharacter: {
    character: CharacterRecord;
    purchasePrice: number;
  } | null;
  roster: Array<{
    character: CharacterRecord;
    purchasePrice: number;
    allocationType: 'auction' | 'auto_allocated';
    purchasedAt: string;
  }>;
}

export interface SpecialAward {
  id: string;
  title: string;
  winnerName: string;
  winnerPlayerId: number;
  detail: string;
  valueLabel: string;
}

export interface AuctionStats {
  totalSpent: number;
  averagePrice: number;
  highestBid: number;
  mostExpensiveCharacter: string | null;
  mostExpensiveWinner: string | null;
  unsoldCount: number;
  totalBidsPlaced: number;
  mostActiveBidder: string | null;
  mostActiveBidCount: number;
  smartestSteal: {
    characterName: string;
    playerName: string;
    price: number;
    globalRank: number;
  } | null;
  totalRounds?: number;
  unsoldCharacters?: Array<{
    characterId: string;
    name: string;
    tier: CharacterTier;
    globalRank: number;
    startingPrice: number;
    roundNumber: number | null;
    actor: string;
    movieTitle: string;
  }>;
}

export interface ChampionshipResultsPayload {
  room: RoomStateSnapshot['room'];
  leaderboard: TeamScoreBreakdown[];
  awards: SpecialAward[];
  stats: AuctionStats;
  methodology: string[];
  purchaseHistory: Array<{
    id: number;
    playerName: string;
    characterName: string;
    characterId: string;
    tier: CharacterTier;
    purchasePrice: number;
    allocationType: 'auction' | 'auto_allocated';
    purchasedAt: string;
    roundNumber?: number | null;
    startingPrice?: number | null;
    bidCount?: number | null;
  }>;
}

export interface CharacterCompletenessReport {
  totalCharacters: number;
  enabledCharacters: number;
  disabledCharacters: number;
  verifiedWithArtwork: number;
  awaitingArtwork: number;
  duplicateImageCount: number;
  byUniverse: Array<{
    universe: string;
    total: number;
    verified: number;
    awaitingArtwork: number;
  }>;
  byCategory: Record<CharacterCategory, number>;
  byTier: Record<CharacterTier, number>;
  excludedPolicyNote: string;
  tmdbConfigured: boolean;
}

export interface ArtworkAuditSummary {
  totalCharacters: number;
  enabledCharacters: number;
  disabledCharacters: number;
  verifiedPortraits: number;
  pendingPortraits: number;
  pendingReviewImages: number;
  licenseReviewImages: number;
  fallbackArtworks: number;
  brokenImages: number;
  rejectedImages: number;
  duplicateImageAssignments: number;
  missingSourceAttribution: number;
  requiringManualReview: number;
  tmdbConfigured: boolean;
  uploadStorageConfigured: boolean;
  uploadStorageNote: string;
  byArtworkStatus: Record<ArtworkStatus, number>;
}

export interface CharacterVerificationSummary {
  totalCharacters: number;
  enabledCharacters: number;
  disabledCharacters: number;
  byStatus: Record<CharacterEligibilityStatus, number>;
  flaggedRecords: Array<{
    id: string;
    name: string;
    actor: string;
    movieTitle: string;
    movieYear: number;
    universe: string;
    isEnabled: boolean;
    eligibilityStatus: CharacterEligibilityStatus;
    reason: string;
    evidenceSources: string[];
  }>;
}

export interface RankAuditReport {
  enabledCount: number;
  disabledCount: number;
  duplicateEnabledRanks: Array<{ rank: number; ids: string[] }>;
  missingRanksInRange: number[];
  enabledDisabledCollisions: Array<{
    rank: number;
    enabledIds: string[];
    disabledIds: string[];
  }>;
  tierOrderInversions: Array<{
    id: string;
    name: string;
    tier: CharacterTier;
    globalRank: number;
    reason: string;
  }>;
  totalTierOrderInversions: number;
  note: string;
}

export interface BulkCsvPreviewRow {
  rowNumber: number;
  characterId: string;
  characterName: string;
  imageUrl: string;
  sourceUrl: string;
  sourceName: string;
  movieTitle: string;
  actorName: string;
  cinematicVersion: string;
  licenseStatus: LicenseStatus;
  attribution: string;
  notes: string;
  valid: boolean;
  proposedStatus: ArtworkStatus;
  errors: string[];
  warnings: string[];
  matchedCharacter?: {
    id: string;
    name: string;
    actor: string;
    movieTitle: string;
    movieYear: number;
    movieVersion: string;
  };
  contentHash?: string | null;
}

export interface BulkCsvImportResult {
  dryRun: boolean;
  totalRows: number;
  validRows: number;
  importedRows: number;
  rejectedRows: number;
  duplicateUrlsFound: number;
  duplicateHashesFound: number;
  rows: BulkCsvPreviewRow[];
}
