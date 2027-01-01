import crypto from 'node:crypto';
import type { Server as SocketIOServer } from 'socket.io';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auctionEvents,
  auctionRounds,
  bids,
  characterReports,
  purchases,
  roomPlayers,
  rooms,
  trades,
  userHiddenRooms,
  users,
} from '../db/schema.ts';
import { getAllCharacters, getCharactersMap } from './characters.ts';
import { AVATAR_PALETTE, formatAmount, roundMoney } from '../shared/format.ts';
import { computeChampionshipResults } from '../shared/scoring.ts';
import type {
  AuctionRoundSnapshot,
  AuctionSpeed,
  BidAcceptedDelta,
  BidEntry,
  BudgetExhaustedPolicy,
  BudgetStatus,
  ChampionshipResultsPayload,
  CurrencyCode,
  DisplayUnit,
  HostHandoverPolicy,
  PlayerRole,
  RemovedPlayerPolicy,
  RoomPlayerSnapshot,
  RoomStateSnapshot,
  RoomStatus,
  RoomSummary,
  RoundStatus,
  TradeOfferSnapshot,
  TradeStatus,
  UnsoldRule,
} from '../shared/types.ts';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SPEED_ADVANCE_MS: Record<AuctionSpeed, number> = {
  slow: 5200,
  normal: 4000,
  fast: 2400,
};

export class AuctionError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

function generateRoomCode(): string {
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function isUuid(str: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
}

function hasModeratorRights(room: typeof rooms.$inferSelect, userId: number): boolean {
  return room.hostUserId === userId || (room.coHostUserId !== null && room.coHostUserId === userId);
}

function computeTradeSnapshotHash(purseRemaining: number, ownedCharIds: string[]): string {
  const sorted = [...ownedCharIds].sort();
  return crypto
    .createHash('sha256')
    .update(`${roundMoney(purseRemaining).toFixed(2)}|${sorted.join(',')}`)
    .digest('hex')
    .slice(0, 24);
}

function uniqueSortedIds(ids: string[] | undefined): string[] {
  return Array.from(new Set((ids ?? []).map((id) => String(id).trim()).filter(Boolean))).sort();
}

function computeBudgetStatus(
  slotsRemaining: number,
  purseRemaining: number,
  startingBid: number,
  minPurseThreshold: number,
  policy: BudgetExhaustedPolicy,
  currentStatus: string,
): BudgetStatus {
  if (slotsRemaining <= 0) return 'slots_full';
  const effectiveFloor = Math.max(startingBid, minPurseThreshold);
  if (purseRemaining < effectiveFloor) {
    if (policy === 'end_participation') return 'inactive';
    return 'exhausted';
  }
  if (currentStatus === 'inactive' && policy === 'end_participation') return 'inactive';
  return 'active';
}

function formatHumanEventSummary(
  eventType: string,
  storedSummary: string,
  eventData: Record<string, unknown>,
  currencySymbol: string,
  displayUnit: DisplayUnit,
): string {
  if (storedSummary && storedSummary.trim().length > 0) return storedSummary;
  const d = eventData ?? {};
  switch (eventType) {
    case 'ROOM_CREATED':
      return `${String(d.hostName ?? 'Host')} created "${String(d.roomName ?? 'Auction Room')}" with ${Number(d.poolSize ?? 0)} fighters.`;
    case 'PLAYER_JOINED':
      return `${String(d.displayName ?? 'A player')} joined the room.`;
    case 'SHARED_PLAYER_ADDED':
      return `${String(d.displayName ?? 'A player')} was added for shared-device play.`;
    case 'PLAYER_REMOVED':
      return `${String(d.displayName ?? 'A player')} was removed from the lobby.`;
    case 'LOBBY_LOCKED':
      return 'Host locked the lobby.';
    case 'LOBBY_UNLOCKED':
      return 'Host unlocked the lobby.';
    case 'COHOST_UPDATED':
      return d.displayName
        ? `${String(d.displayName)} was appointed co-host.`
        : 'Co-host assignment was cleared.';
    case 'HOST_TRANSFERRED':
      return `Host controls transferred to ${String(d.newHostName ?? 'a new host')}.`;
    case 'HOST_CLAIMED':
      return `${String(d.newHostName ?? 'A player')} took over host controls while the previous host was offline.`;
    case 'HOST_RECLAIMED':
      return `${String(d.newHostName ?? 'The original host')} reclaimed host controls.`;
    case 'AUCTION_STARTED':
      return `Auction started with ${Number(d.playerCount ?? 0)} players and ${Number(d.poolSize ?? 0)} fighters.`;
    case 'BID_ACCEPTED': {
      const amount = Number(d.bidAmount ?? 0);
      const formatted = formatAmount(amount, currencySymbol, displayUnit);
      return `${String(d.playerName ?? 'A player')} bid ${formatted} on ${String(d.characterName ?? 'the character')}${d.extended ? ' (timer extended)' : ''}.`;
    }
    case 'ROUND_SOLD': {
      const amount = Number(d.soldPrice ?? 0);
      const formatted = formatAmount(amount, currencySymbol, displayUnit);
      return `${String(d.characterName ?? 'Character')} sold to ${String(d.winnerName ?? 'winner')}'s team for ${formatted}!`;
    }
    case 'ROUND_UNSOLD':
      return `${String(d.characterName ?? 'Character')} went unsold${d.reauctionQueued ? ' and was queued for re-auction' : ''}.`;
    case 'ROUND_SKIPPED':
      return `${String(d.characterName ?? 'Character')} was skipped by the host.`;
    case 'AUTO_ALLOCATED':
      return `${String(d.characterName ?? 'A fighter')} was auto-allocated to ${String(d.playerName ?? 'a team')}.`;
    case 'PLAYER_BUDGET_DISABLED':
      return `${String(d.displayName ?? 'A player')} ran out of budget to place bids.`;
    case 'AUCTION_PAUSED':
      return `Auction paused with ${Number(d.remainingSeconds ?? 0)}s remaining.`;
    case 'AUCTION_RESUMED':
      return `Auction resumed with ${Number(d.remainingSeconds ?? 0)}s remaining.`;
    case 'REAUCTION_QUEUED':
      return 'An unsold character was added to the re-auction queue.';
    case 'SETTINGS_UPDATED':
      return `${String(d.actorName ?? 'Host')} updated auction settings.`;
    case 'TIMER_ADJUSTED':
      return `${String(d.actorName ?? 'Host')} adjusted the round timer (${String(d.changeLabel ?? 'updated')}).`;
    case 'HOST_AUTO_TRANSFERRED':
      return `Host controls automatically moved to ${String(d.newHostName ?? 'a co-host')} after the previous host disconnected.`;
    case 'TRADE_PROPOSED':
      return `${String(d.proposerName ?? 'A player')} sent a trade offer to ${String(d.recipientName ?? 'another player')}.`;
    case 'TRADE_COUNTERED':
      return `${String(d.actorName ?? 'A player')} countered a trade offer from ${String(d.otherName ?? 'another player')}.`;
    case 'TRADE_REJECTED':
      return `${String(d.actorName ?? 'A player')} declined a trade offer.`;
    case 'TRADE_CANCELLED':
      return `${String(d.actorName ?? 'A player')} cancelled their trade offer.`;
    case 'TRADE_COMPLETED':
      return `Trade completed between ${String(d.proposerName ?? 'Player A')} and ${String(d.recipientName ?? 'Player B')}!`;
    case 'AUCTION_COMPLETED':
      return `Auction finished — ${String(d.reason ?? 'final results ready')}.`;
    case 'ROOM_ARCHIVED':
      return 'Room was archived.';
    default:
      return eventType.replace(/_/g, ' ').toLowerCase();
  }
}

export class MultiRoomAuctionEngine {
  private io: SocketIOServer | null = null;
  private roundTimers = new Map<string, NodeJS.Timeout>();
  private advanceTimers = new Map<string, NodeJS.Timeout>();
  private hostGraceTimers = new Map<string, NodeJS.Timeout>();
  private roomCodeToIdCache = new Map<string, string>();

  setSocketServer(io: SocketIOServer) {
    this.io = io;
  }

  getEngineMetrics() {
    return {
      roundTimers: this.roundTimers.size,
      advanceTimers: this.advanceTimers.size,
      hostGraceTimers: this.hostGraceTimers.size,
      cachedRoomCodes: this.roomCodeToIdCache.size,
    };
  }

  shutdownTimers() {
    for (const timer of this.roundTimers.values()) clearTimeout(timer);
    this.roundTimers.clear();
    for (const timer of this.advanceTimers.values()) clearTimeout(timer);
    this.advanceTimers.clear();
    for (const timer of this.hostGraceTimers.values()) clearTimeout(timer);
    this.hostGraceTimers.clear();
  }

  private clearRoomTimer(roomId: string) {
    const existing = this.roundTimers.get(roomId);
    if (existing) {
      clearTimeout(existing);
      this.roundTimers.delete(roomId);
    }
  }

  private clearAdvanceTimer(roomId: string) {
    const existing = this.advanceTimers.get(roomId);
    if (existing) {
      clearTimeout(existing);
      this.advanceTimers.delete(roomId);
    }
  }

  private clearHostGraceTimer(roomId: string) {
    const existing = this.hostGraceTimers.get(roomId);
    if (existing) {
      clearTimeout(existing);
      this.hostGraceTimers.delete(roomId);
    }
  }

  private scheduleAutoHostSuccession(roomId: string, graceSeconds: number) {
    this.clearHostGraceTimer(roomId);
    const delayMs = Math.max(10000, Math.min(300, graceSeconds) * 1000);
    const timer = setTimeout(() => {
      this.hostGraceTimers.delete(roomId);
      void this.tryAutoHostSuccession(roomId).catch((err) => {
        console.error(`Auto host succession error in room ${roomId}:`, err);
      });
    }, delayMs);
    this.hostGraceTimers.set(roomId, timer);
  }

  private async tryAutoHostSuccession(roomId: string): Promise<void> {
    const transferred = await db.transaction(async (tx) => {
      const rRows = await tx.select().from(rooms).where(eq(rooms.id, roomId)).for('update');
      const r = rRows[0];
      if (!r || (r.status !== 'LIVE' && r.status !== 'PAUSED')) return false;

      const playerRows = await tx
        .select()
        .from(roomPlayers)
        .where(eq(roomPlayers.roomId, r.id))
        .orderBy(roomPlayers.joinedAt)
        .for('update');

      const currentHost = playerRows.find((p) => p.userId === r.hostUserId);
      if (currentHost && currentHost.connectionStatus === 'online') {
        return false;
      }

      const policy = (r.hostHandoverPolicy || 'cohost_then_earliest') as HostHandoverPolicy;
      let candidate =
        r.coHostUserId !== null
          ? playerRows.find(
              (p) => p.userId === r.coHostUserId && !p.isRemoved && p.connectionStatus === 'online',
            )
          : undefined;

      if (!candidate && policy !== 'cohost_only') {
        candidate = playerRows.find(
          (p) => p.userId !== r.hostUserId && !p.isRemoved && p.connectionStatus === 'online',
        );
      }
      if (!candidate) return false;

      await tx
        .update(roomPlayers)
        .set({ isHost: false, role: 'player' })
        .where(and(eq(roomPlayers.roomId, r.id), eq(roomPlayers.userId, r.hostUserId)));

      await tx
        .update(roomPlayers)
        .set({ isHost: true, role: 'primary_host' })
        .where(eq(roomPlayers.id, candidate.id));

      await tx
        .update(rooms)
        .set({
          hostUserId: candidate.userId,
          coHostUserId: r.coHostUserId === candidate.userId ? null : r.coHostUserId,
          lastActivityAt: new Date(),
        })
        .where(eq(rooms.id, r.id));

      await tx.insert(auctionEvents).values({
        roomId: r.id,
        eventType: 'HOST_AUTO_TRANSFERRED',
        summary: `Host controls automatically moved to ${candidate.displayName} after the previous host went offline.`,
        eventData: {
          previousHostUserId: r.hostUserId,
          newHostUserId: candidate.userId,
          newHostName: candidate.displayName,
        },
      });
      return true;
    });

    if (transferred) {
      await this.emitRoomState(roomId, 'host:changed');
    }
  }

  private scheduleRoundExpiry(roomId: string, endsAt: Date | null) {
    this.clearRoomTimer(roomId);
    if (!endsAt) return;
    const delay = Math.max(50, endsAt.getTime() - Date.now());
    const timer = setTimeout(() => {
      this.roundTimers.delete(roomId);
      void this.finalizeActiveRound(roomId).catch((err) => {
        console.error(`Round expiry error in room ${roomId}:`, err);
      });
    }, delay);
    this.roundTimers.set(roomId, timer);
  }

  private scheduleNextRound(roomId: string, speed: AuctionSpeed = 'normal') {
    this.clearAdvanceTimer(roomId);
    const delayMs = SPEED_ADVANCE_MS[speed] ?? SPEED_ADVANCE_MS.normal;
    const timer = setTimeout(() => {
      this.advanceTimers.delete(roomId);
      void this.advanceOrCompleteRoom(roomId).catch((err) => {
        console.error(`Advance round error in room ${roomId}:`, err);
      });
    }, delayMs);
    this.advanceTimers.set(roomId, timer);
  }

  private async emitRoomState(roomId: string, eventName = 'room:state', extra?: Record<string, unknown>) {
    if (!this.io) return;
    try {
      // Broadcast sanitized snapshot (never includes host-only audit eventData or pool IDs)
      const snapshot = await this.buildRoomState(roomId, null);
      this.io.to(`room:${roomId}`).emit(eventName, { ...snapshot, ...(extra ?? {}) });
    } catch (err) {
      console.error(`Failed to broadcast room state for ${roomId}:`, err);
    }
  }

  async recoverActiveRooms(): Promise<void> {
    try {
      const liveRooms = await db
        .select({ id: rooms.id })
        .from(rooms)
        .where(eq(rooms.status, 'LIVE'));
      for (const r of liveRooms) {
        await this.reconcileIfExpired(r.id).catch((err) => {
          console.error(`Recovery check failed for room ${r.id}:`, err);
        });
      }
      if (liveRooms.length > 0) {
        console.log(`Recovered timers for ${liveRooms.length} live auction room(s).`);
      }
    } catch (err) {
      console.error('Active room recovery skipped:', err);
    }
  }

  async resolveRoomRow(idOrCode: string) {
    const value = idOrCode.trim();
    const isId = isUuid(value);
    const cacheKey = isId ? null : value.toUpperCase();
    const lookupId = isId ? value : cacheKey ? this.roomCodeToIdCache.get(cacheKey) : undefined;
    const condition = lookupId
      ? eq(rooms.id, lookupId)
      : isId
        ? eq(rooms.id, value)
        : eq(rooms.roomCode, cacheKey!);
    const found = await db.select().from(rooms).where(condition).limit(1);
    const row = found[0] ?? null;
    if (row) {
      this.roomCodeToIdCache.set(row.roomCode.toUpperCase(), row.id);
    }
    return row;
  }

  private async resolveRoomId(idOrCode: string): Promise<string | null> {
    const value = idOrCode.trim();
    if (!value) return null;
    if (isUuid(value)) return value;
    const upper = value.toUpperCase();
    const cached = this.roomCodeToIdCache.get(upper);
    if (cached) return cached;
    const found = await db
      .select({ id: rooms.id, roomCode: rooms.roomCode })
      .from(rooms)
      .where(eq(rooms.roomCode, upper))
      .limit(1);
    if (!found[0]) return null;
    this.roomCodeToIdCache.set(found[0].roomCode.toUpperCase(), found[0].id);
    return found[0].id;
  }

  async createRoom(
    hostUserId: number,
    hostDisplayName: string,
    input: {
      roomName: string;
      maxPlayers: number;
      minPlayers?: number;
      currencyCode: CurrencyCode;
      currencySymbol: string;
      displayUnit: DisplayUnit;
      startingPurse: number;
      characterSlots: number;
      startingBid: number;
      countdownSeconds: number;
      antiSnipeSeconds?: number;
      warningSeconds?: number;
      auctionSpeed?: AuctionSpeed;
      bidIncrements?: number[];
      allowSpectators?: boolean;
      hostGraceSeconds?: number;
      unsoldRule: UnsoldRule;
      budgetExhaustedPolicy?: BudgetExhaustedPolicy;
      autoAllocateMaxCount?: number;
      autoAllocatePrice?: number;
      autoAllocateTiers?: string[];
      allowAutoAllocateCombatants?: boolean;
      minPurseThreshold?: number;
      hostHandoverPolicy?: HostHandoverPolicy;
      allowOriginalHostReturn?: boolean;
      isPrivate: boolean;
      sharedDeviceMode: boolean;
      tradingEnabled?: boolean;
      tradeExpirySeconds?: number;
      removedPlayerPolicy?: RemovedPlayerPolicy;
      selectedCategories: string[];
      selectedUniverses: string[];
      excludedCharacterIds: string[];
    },
  ): Promise<RoomStateSnapshot> {
    const allChars = await getAllCharacters();
    const excludedSet = new Set(input.excludedCharacterIds ?? []);
    const categorySet = new Set(input.selectedCategories ?? []);
    const universeSet = new Set(input.selectedUniverses ?? []);

    let pool = allChars.filter((c) => !excludedSet.has(c.id));
    if (categorySet.size > 0) {
      pool = pool.filter((c) => categorySet.has(c.category));
    }
    if (universeSet.size > 0) {
      pool = pool.filter((c) => universeSet.has(c.universe));
    }

    if (pool.length < 2) {
      throw new AuctionError('Select at least 2 eligible combat characters for the auction pool.');
    }

    const shuffledPoolIds = shuffle(pool.map((c) => c.id));
    let roomCode = generateRoomCode();
    for (let attempt = 0; attempt < 5; attempt++) {
      const clash = await db
        .select({ id: rooms.id })
        .from(rooms)
        .where(eq(rooms.roomCode, roomCode))
        .limit(1);
      if (!clash.length) break;
      roomCode = generateRoomCode();
    }

    const startingPurse = roundMoney(input.startingPurse);
    const startingBid = roundMoney(input.startingBid);
    if (startingBid > startingPurse) {
      throw new AuctionError('Starting bid cannot exceed the starting purse.');
    }

    const budgetExhaustedPolicy: BudgetExhaustedPolicy =
      input.budgetExhaustedPolicy ?? 'disable_keep_slots';
    const autoAllocateMaxCount = Math.min(20, Math.max(0, input.autoAllocateMaxCount ?? 2));
    const autoAllocatePrice = roundMoney(Math.max(0, input.autoAllocatePrice ?? 0.5));
    const autoAllocateTiers =
      Array.isArray(input.autoAllocateTiers) && input.autoAllocateTiers.length > 0
        ? input.autoAllocateTiers.filter((t) => ['S', 'A', 'B', 'C'].includes(t))
        : ['C', 'B'];
    const allowAutoAllocateCombatants = input.allowAutoAllocateCombatants ?? true;
    const minPurseThreshold = roundMoney(Math.max(0, input.minPurseThreshold ?? 0));
    const hostHandoverPolicy: HostHandoverPolicy =
      input.hostHandoverPolicy ?? 'cohost_then_earliest';
    const allowOriginalHostReturn = input.allowOriginalHostReturn ?? true;
    const antiSnipeSeconds = Math.min(20, Math.max(0, Math.round(input.antiSnipeSeconds ?? 5)));
    const warningSeconds = Math.min(20, Math.max(2, Math.round(input.warningSeconds ?? 5)));
    const auctionSpeed: AuctionSpeed =
      input.auctionSpeed === 'slow' || input.auctionSpeed === 'fast' ? input.auctionSpeed : 'normal';
    const rawIncrements = Array.isArray(input.bidIncrements) ? input.bidIncrements : [1, 2, 5, 10];
    const bidIncrements = Array.from(
      new Set(
        rawIncrements
          .map((n) => roundMoney(Number(n)))
          .filter((n) => Number.isFinite(n) && n > 0),
      ),
    )
      .sort((a, b) => a - b)
      .slice(0, 5);
    const finalIncrements = bidIncrements.length > 0 ? bidIncrements : [1, 2, 5, 10];
    const allowSpectators = input.allowSpectators ?? true;
    const hostGraceSeconds = Math.min(300, Math.max(10, Math.round(input.hostGraceSeconds ?? 30)));
    const tradingEnabled = input.tradingEnabled ?? true;
    const tradeExpirySeconds = Math.min(900, Math.max(30, Math.round(input.tradeExpirySeconds ?? 180)));
    const removedPlayerPolicy: RemovedPlayerPolicy =
      input.removedPlayerPolicy === 'release_to_pool' ? 'release_to_pool' : 'freeze_roster';

    const cleanRoomName = input.roomName.trim();
    const cleanHostName = hostDisplayName.trim().slice(0, 36) || 'Host';

    const createdRoomId = await db.transaction(async (tx) => {
      const insertedRoom = await tx
        .insert(rooms)
        .values({
          roomCode,
          hostUserId,
          coHostUserId: null,
          originalHostUserId: hostUserId,
          roomName: cleanRoomName,
          maxPlayers: input.maxPlayers,
          minPlayers: Math.min(input.minPlayers ?? 2, input.maxPlayers),
          currencyCode: input.currencyCode,
          currencySymbol: input.currencySymbol,
          displayUnit: input.displayUnit,
          startingPurse: startingPurse.toFixed(2),
          characterSlots: input.characterSlots,
          startingBid: startingBid.toFixed(2),
          countdownSeconds: input.countdownSeconds,
          antiSnipeSeconds,
          warningSeconds,
          auctionSpeed,
          bidIncrements: finalIncrements,
          allowSpectators,
          hostGraceSeconds,
          unsoldRule: input.unsoldRule,
          budgetExhaustedPolicy,
          autoAllocateMaxCount,
          autoAllocatePrice: autoAllocatePrice.toFixed(2),
          autoAllocateTiers,
          allowAutoAllocateCombatants,
          minPurseThreshold: minPurseThreshold.toFixed(2),
          hostHandoverPolicy,
          allowOriginalHostReturn,
          isPrivate: input.isPrivate,
          sharedDeviceMode: input.sharedDeviceMode,
          tradingEnabled,
          tradeExpirySeconds,
          removedPlayerPolicy,
          selectedCategories: input.selectedCategories,
          selectedUniverses: input.selectedUniverses,
          excludedCharacterIds: input.excludedCharacterIds,
          characterPoolIds: shuffledPoolIds,
          reauctionQueueIds: [],
          currentPoolIndex: 0,
          status: 'WAITING',
        })
        .returning({ id: rooms.id });

      const roomId = insertedRoom[0].id;

      await tx.insert(roomPlayers).values({
        roomId,
        userId: hostUserId,
        displayName: cleanHostName,
        avatarColor: AVATAR_PALETTE[0],
        purseRemaining: startingPurse.toFixed(2),
        totalSpent: '0.00',
        slotsRemaining: input.characterSlots,
        readyStatus: true,
        connectionStatus: 'online',
        isHost: true,
        role: 'primary_host',
        budgetStatus: 'active',
        autoAllocationsUsed: 0,
      });

      await tx.insert(auctionEvents).values({
        roomId,
        eventType: 'ROOM_CREATED',
        summary: `${cleanHostName} created "${cleanRoomName}" with ${shuffledPoolIds.length} combat characters.`,
        eventData: {
          roomName: cleanRoomName,
          hostName: cleanHostName,
          poolSize: shuffledPoolIds.length,
          startingPurse,
          characterSlots: input.characterSlots,
          budgetExhaustedPolicy,
          hostHandoverPolicy,
        },
      });

      return roomId;
    });

    return this.buildRoomState(createdRoomId, hostUserId);
  }

  async listRoomsForUser(
    userId: number | null,
    options?: { includeHidden?: boolean; isAdmin?: boolean },
  ): Promise<RoomSummary[]> {
    await getAllCharacters();
    const includeHidden = Boolean(options?.includeHidden);
    const isAdmin = Boolean(options?.isAdmin);
    const allRooms = await db
      .select({
        room: rooms,
        hostName: users.displayName,
      })
      .from(rooms)
      .innerJoin(users, eq(rooms.hostUserId, users.id))
      .orderBy(desc(rooms.lastActivityAt))
      .limit(60);

    if (!allRooms.length) return [];

    const roomIds = allRooms.map((r) => r.room.id);
    const [allPlayers, roundRoomRows, purchaseRoomRows, tradeRoomRows, hiddenRows] = await Promise.all([
      db
        .select({
          roomId: roomPlayers.roomId,
          userId: roomPlayers.userId,
          isRemoved: roomPlayers.isRemoved,
        })
        .from(roomPlayers)
        .where(inArray(roomPlayers.roomId, roomIds)),
      db
        .select({ roomId: auctionRounds.roomId })
        .from(auctionRounds)
        .where(inArray(auctionRounds.roomId, roomIds)),
      db
        .select({ roomId: purchases.roomId })
        .from(purchases)
        .where(inArray(purchases.roomId, roomIds)),
      db
        .select({ roomId: trades.roomId })
        .from(trades)
        .where(inArray(trades.roomId, roomIds)),
      userId !== null
        ? db
            .select({ roomId: userHiddenRooms.roomId })
            .from(userHiddenRooms)
            .where(and(eq(userHiddenRooms.userId, userId), inArray(userHiddenRooms.roomId, roomIds)))
        : Promise.resolve([]),
    ]);

    const historyRoomSet = new Set<string>();
    for (const r of roundRoomRows) historyRoomSet.add(r.roomId);
    for (const p of purchaseRoomRows) historyRoomSet.add(p.roomId);
    for (const t of tradeRoomRows) historyRoomSet.add(t.roomId);

    const hiddenRoomSet = new Set<string>(hiddenRows.map((h) => h.roomId));

    const countByRoom = new Map<string, number>();
    const memberSet = new Set<string>();
    const removedMemberSet = new Set<string>();
    for (const p of allPlayers) {
      if (!p.isRemoved) {
        countByRoom.set(p.roomId, (countByRoom.get(p.roomId) ?? 0) + 1);
      }
      if (userId !== null && p.userId === userId) {
        if (p.isRemoved) removedMemberSet.add(p.roomId);
        else memberSet.add(p.roomId);
      }
    }

    return allRooms
      .filter(({ room }) => {
        const isHidden = hiddenRoomSet.has(room.id);
        if (isHidden && !includeHidden) return false;
        const isMember = memberSet.has(room.id);
        const isHost = userId !== null && room.hostUserId === userId;
        if (removedMemberSet.has(room.id) && room.isPrivate) return false;
        if (isMember || isHost || isAdmin) return true;
        // Private rooms NEVER appear in the public directory
        return !room.isPrivate && room.status !== 'ARCHIVED';
      })
      .map(({ room, hostName }) => {
        const playerCount = countByRoom.get(room.id) ?? 0;
        const isMember = memberSet.has(room.id);
        const isRemoved = removedMemberSet.has(room.id);
        const isHost = userId !== null && room.hostUserId === userId;
        const hasHistory = historyRoomSet.has(room.id) || room.status !== 'WAITING';
        const canJoin =
          !isRemoved &&
          (isMember ||
            (room.status === 'WAITING' && !room.isLobbyLocked && playerCount < room.maxPlayers));
        return {
          id: room.id,
          roomCode: room.roomCode,
          roomName: room.roomName,
          hostUserId: room.hostUserId,
          coHostUserId: room.coHostUserId,
          hostName,
          maxPlayers: room.maxPlayers,
          minPlayers: room.minPlayers,
          playerCount,
          currencyCode: room.currencyCode as CurrencyCode,
          currencySymbol: room.currencySymbol,
          displayUnit: room.displayUnit as DisplayUnit,
          startingPurse: Number(room.startingPurse),
          characterSlots: room.characterSlots,
          startingBid: Number(room.startingBid),
          countdownSeconds: room.countdownSeconds,
          unsoldRule: room.unsoldRule as UnsoldRule,
          budgetExhaustedPolicy: (room.budgetExhaustedPolicy || 'disable_keep_slots') as BudgetExhaustedPolicy,
          isPrivate: room.isPrivate,
          sharedDeviceMode: room.sharedDeviceMode,
          isLobbyLocked: room.isLobbyLocked,
          tradingEnabled: room.tradingEnabled ?? true,
          removedPlayerPolicy: (room.removedPlayerPolicy === 'release_to_pool'
            ? 'release_to_pool'
            : 'freeze_roster') as RemovedPlayerPolicy,
          status: room.status as RoomStatus,
          totalPoolCount: Array.isArray(room.characterPoolIds) ? room.characterPoolIds.length : 0,
          currentPoolIndex: room.currentPoolIndex,
          isMember,
          isHost,
          isCoHost: userId !== null && room.coHostUserId === userId,
          canJoin,
          isHidden: hiddenRoomSet.has(room.id),
          hasHistory,
          canDelete: (isHost || isAdmin) && room.status === 'WAITING' && !historyRoomSet.has(room.id),
          createdAt: room.createdAt.toISOString(),
          lastActivityAt: room.lastActivityAt.toISOString(),
        };
      });
  }

  async joinRoom(idOrCode: string, userId: number, displayName: string): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(idOrCode);
    if (!room) throw new AuctionError('Room not found. Check the room code or invite link.', 404);

    await db.transaction(async (tx) => {
      const lockedRoomRows = await tx
        .select()
        .from(rooms)
        .where(eq(rooms.id, room.id))
        .for('update');
      const r = lockedRoomRows[0];
      if (!r) throw new AuctionError('Room not found.', 404);

      const existing = await tx
        .select()
        .from(roomPlayers)
        .where(and(eq(roomPlayers.roomId, r.id), eq(roomPlayers.userId, userId)))
        .limit(1);

      if (existing.length > 0) {
        if (existing[0].isRemoved) {
          throw new AuctionError('You were removed from this room by the host and cannot rejoin.', 403);
        }
        await tx
          .update(roomPlayers)
          .set({ connectionStatus: 'online' })
          .where(eq(roomPlayers.id, existing[0].id));
        await tx
          .update(rooms)
          .set({ lastActivityAt: new Date() })
          .where(eq(rooms.id, r.id));
        return;
      }

      if (r.status === 'ARCHIVED') {
        throw new AuctionError('This room has been archived and cannot accept new players.', 403);
      }
      if (r.status !== 'WAITING') {
        throw new AuctionError('Auction already in progress. Only existing members can rejoin.', 403);
      }
      if (r.isLobbyLocked) {
        throw new AuctionError('The host has locked this lobby.', 403);
      }

      const currentPlayers = await tx
        .select({ id: roomPlayers.id })
        .from(roomPlayers)
        .where(and(eq(roomPlayers.roomId, r.id), eq(roomPlayers.isRemoved, false)));

      if (currentPlayers.length >= r.maxPlayers) {
        throw new AuctionError(`This room is full (${r.maxPlayers}/${r.maxPlayers} players).`, 403);
      }

      const cleanName = displayName.trim().slice(0, 36) || 'Player';
      const avatarColor = AVATAR_PALETTE[currentPlayers.length % AVATAR_PALETTE.length];
      const isPrimaryHost = r.hostUserId === userId;

      await tx.insert(roomPlayers).values({
        roomId: r.id,
        userId,
        displayName: cleanName,
        avatarColor,
        purseRemaining: r.startingPurse,
        totalSpent: '0.00',
        slotsRemaining: r.characterSlots,
        readyStatus: false,
        connectionStatus: 'online',
        isHost: isPrimaryHost,
        role: isPrimaryHost ? 'primary_host' : 'player',
        budgetStatus: 'active',
        autoAllocationsUsed: 0,
      });

      await tx.insert(auctionEvents).values({
        roomId: r.id,
        eventType: 'PLAYER_JOINED',
        summary: `${cleanName} joined the room.`,
        eventData: { displayName: cleanName, userId },
      });

      await tx
        .update(rooms)
        .set({ lastActivityAt: new Date() })
        .where(eq(rooms.id, r.id));
    });

    await this.emitRoomState(room.id);
    return this.buildRoomState(room.id, userId);
  }

  async addSharedModePlayer(roomId: string, hostUserId: number, playerName: string): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);
    if (room.hostUserId !== hostUserId) throw new AuctionError('Only the host can add shared-device players.', 403);
    if (!room.sharedDeviceMode) {
      throw new AuctionError('Enable shared-device mode when creating the room to add pass-around players.', 400);
    }
    if (room.status !== 'WAITING') throw new AuctionError('Players can only be added before the auction starts.', 400);

    const cleanName = playerName.trim().slice(0, 36);
    if (cleanName.length < 1) throw new AuctionError('Enter a player name.');

    await db.transaction(async (tx) => {
      const currentPlayers = await tx
        .select({ id: roomPlayers.id })
        .from(roomPlayers)
        .where(eq(roomPlayers.roomId, room.id));
      if (currentPlayers.length >= room.maxPlayers) {
        throw new AuctionError('Room is at maximum player capacity.');
      }
      const syntheticUser = await tx
        .insert(users)
        .values({
          uid: `shared_${crypto.randomUUID()}`,
          displayName: cleanName,
          email: null,
          authProvider: 'guest',
        })
        .returning({ id: users.id });

      await tx.insert(roomPlayers).values({
        roomId: room.id,
        userId: syntheticUser[0].id,
        displayName: cleanName,
        avatarColor: AVATAR_PALETTE[currentPlayers.length % AVATAR_PALETTE.length],
        purseRemaining: room.startingPurse,
        totalSpent: '0.00',
        slotsRemaining: room.characterSlots,
        readyStatus: true,
        connectionStatus: 'online',
        isHost: false,
        role: 'player',
        budgetStatus: 'active',
        autoAllocationsUsed: 0,
      });

      await tx.insert(auctionEvents).values({
        roomId: room.id,
        eventType: 'SHARED_PLAYER_ADDED',
        summary: `${cleanName} was added for shared-device play.`,
        eventData: { displayName: cleanName },
      });
    });

    await this.emitRoomState(room.id);
    return this.buildRoomState(room.id, hostUserId);
  }

  async appointCoHost(
    roomId: string,
    actorUserId: number,
    targetPlayerId: number | null,
  ): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);
    if (room.hostUserId !== actorUserId) {
      throw new AuctionError('Only the primary host can appoint or clear a co-host.', 403);
    }

    await db.transaction(async (tx) => {
      const allPlayers = await tx
        .select()
        .from(roomPlayers)
        .where(eq(roomPlayers.roomId, room.id));

      let nextCoHostUserId: number | null = null;
      let nextCoHostName: string | null = null;

      if (targetPlayerId !== null) {
        const target = allPlayers.find((p) => p.id === targetPlayerId);
        if (!target || target.isRemoved) throw new AuctionError('Active player not found in this room.', 404);
        if (target.userId === room.hostUserId) {
          throw new AuctionError('The primary host cannot also be assigned as co-host.');
        }
        nextCoHostUserId = target.userId;
        nextCoHostName = target.displayName;
      }

      // Reset previous co-hosts back to player role
      await tx
        .update(roomPlayers)
        .set({ role: 'player' })
        .where(and(eq(roomPlayers.roomId, room.id), eq(roomPlayers.role, 'co_host')));

      if (targetPlayerId !== null) {
        await tx
          .update(roomPlayers)
          .set({ role: 'co_host' })
          .where(eq(roomPlayers.id, targetPlayerId));
      }

      await tx
        .update(rooms)
        .set({ coHostUserId: nextCoHostUserId, lastActivityAt: new Date() })
        .where(eq(rooms.id, room.id));

      await tx.insert(auctionEvents).values({
        roomId: room.id,
        eventType: 'COHOST_UPDATED',
        summary: nextCoHostName
          ? `${nextCoHostName} was appointed co-host.`
          : 'Co-host assignment was cleared.',
        eventData: { displayName: nextCoHostName, coHostUserId: nextCoHostUserId },
      });
    });

    await this.emitRoomState(room.id);
    return this.buildRoomState(room.id, actorUserId);
  }

  async transferHost(
    roomId: string,
    actorUserId: number,
    targetPlayerId: number,
  ): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);
    if (room.hostUserId !== actorUserId) {
      throw new AuctionError('Only the primary host can transfer host authority.', 403);
    }

    await db.transaction(async (tx) => {
      const targetRows = await tx
        .select()
        .from(roomPlayers)
        .where(and(eq(roomPlayers.roomId, room.id), eq(roomPlayers.id, targetPlayerId)))
        .limit(1);
      const target = targetRows[0];
      if (!target || target.isRemoved) throw new AuctionError('Selected active player not found in this room.', 404);
      if (target.userId === room.hostUserId) {
        throw new AuctionError('You already hold primary host controls.');
      }

      const prevHostUserId = room.hostUserId;

      await tx
        .update(roomPlayers)
        .set({ isHost: false, role: room.coHostUserId === target.userId ? 'player' : 'player' })
        .where(and(eq(roomPlayers.roomId, room.id), eq(roomPlayers.userId, prevHostUserId)));

      await tx
        .update(roomPlayers)
        .set({ isHost: true, role: 'primary_host', readyStatus: true })
        .where(eq(roomPlayers.id, target.id));

      // Demote previous host to co-host if room had no other co-host
      const nextCoHostUserId =
        room.coHostUserId === target.userId ? prevHostUserId : room.coHostUserId;
      if (nextCoHostUserId === prevHostUserId) {
        await tx
          .update(roomPlayers)
          .set({ role: 'co_host' })
          .where(and(eq(roomPlayers.roomId, room.id), eq(roomPlayers.userId, prevHostUserId)));
      }

      await tx
        .update(rooms)
        .set({
          hostUserId: target.userId,
          coHostUserId: nextCoHostUserId,
          lastActivityAt: new Date(),
        })
        .where(eq(rooms.id, room.id));

      await tx.insert(auctionEvents).values({
        roomId: room.id,
        eventType: 'HOST_TRANSFERRED',
        summary: `Host controls were transferred to ${target.displayName}.`,
        eventData: {
          previousHostUserId: prevHostUserId,
          newHostUserId: target.userId,
          newHostName: target.displayName,
        },
      });
    });

    await this.emitRoomState(room.id);
    return this.buildRoomState(room.id, actorUserId);
  }

  async claimHost(roomId: string, claimantUserId: number): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);
    if (room.hostUserId === claimantUserId) {
      throw new AuctionError('You already hold primary host controls.');
    }

    await db.transaction(async (tx) => {
      const lockedRoomRows = await tx
        .select()
        .from(rooms)
        .where(eq(rooms.id, room.id))
        .for('update');
      const r = lockedRoomRows[0];
      if (!r) throw new AuctionError('Room not found.', 404);

      const allPlayers = await tx
        .select()
        .from(roomPlayers)
        .where(eq(roomPlayers.roomId, r.id))
        .orderBy(roomPlayers.joinedAt);

      const currentHost = allPlayers.find((p) => p.userId === r.hostUserId);
      if (currentHost && currentHost.connectionStatus === 'online') {
        throw new AuctionError('The primary host is currently online. Ask them to transfer host controls.', 403);
      }

      const claimant = allPlayers.find((p) => p.userId === claimantUserId);
      if (!claimant || claimant.isRemoved) {
        throw new AuctionError('You must be an active member of this room to claim host controls.', 403);
      }

      const isCoHost = r.coHostUserId !== null && r.coHostUserId === claimantUserId;
      const coHostOnline =
        r.coHostUserId !== null &&
        allPlayers.some(
          (p) => p.userId === r.coHostUserId && !p.isRemoved && p.connectionStatus === 'online',
        );

      const policy = (r.hostHandoverPolicy || 'cohost_then_earliest') as HostHandoverPolicy;
      if (policy === 'cohost_only' && !isCoHost) {
        throw new AuctionError('Only the appointed co-host can take over host controls in this room.', 403);
      }
      if (!isCoHost && coHostOnline) {
        throw new AuctionError('The appointed co-host is online and has priority to take over.', 403);
      }

      if (!isCoHost && policy !== 'cohost_only') {
        const earliestOnline = allPlayers.find(
          (p) => p.userId !== r.hostUserId && !p.isRemoved && p.connectionStatus === 'online',
        );
        if (earliestOnline && earliestOnline.userId !== claimantUserId) {
          throw new AuctionError(
            `${earliestOnline.displayName} joined earlier and has priority to claim host controls.`,
            403,
          );
        }
      }

      await tx
        .update(roomPlayers)
        .set({ isHost: false, role: 'player' })
        .where(and(eq(roomPlayers.roomId, r.id), eq(roomPlayers.userId, r.hostUserId)));

      await tx
        .update(roomPlayers)
        .set({ isHost: true, role: 'primary_host', readyStatus: true })
        .where(eq(roomPlayers.id, claimant.id));

      await tx
        .update(rooms)
        .set({
          hostUserId: claimantUserId,
          coHostUserId: isCoHost ? null : r.coHostUserId,
          lastActivityAt: new Date(),
        })
        .where(eq(rooms.id, r.id));

      await tx.insert(auctionEvents).values({
        roomId: r.id,
        actorPlayerId: claimant.id,
        eventType: 'HOST_CLAIMED',
        summary: `${claimant.displayName} took over host controls while the previous host was offline.`,
        eventData: { newHostName: claimant.displayName, wasCoHost: isCoHost },
      });
    });

    await this.emitRoomState(room.id);
    return this.buildRoomState(room.id, claimantUserId);
  }

  async reclaimHost(roomId: string, originalUserId: number): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);
    if (!room.allowOriginalHostReturn) {
      throw new AuctionError('This room does not allow the original host to reclaim controls.', 403);
    }
    if (room.originalHostUserId !== originalUserId) {
      throw new AuctionError('Only the original room creator can reclaim host controls.', 403);
    }
    if (room.hostUserId === originalUserId) {
      return this.buildRoomState(room.id, originalUserId);
    }

    await db.transaction(async (tx) => {
      const meRows = await tx
        .select()
        .from(roomPlayers)
        .where(and(eq(roomPlayers.roomId, room.id), eq(roomPlayers.userId, originalUserId)))
        .limit(1);
      const me = meRows[0];
      if (!me) throw new AuctionError('You are not a member of this room.', 403);

      const currentHostUserId = room.hostUserId;

      await tx
        .update(roomPlayers)
        .set({ isHost: false, role: 'co_host' })
        .where(and(eq(roomPlayers.roomId, room.id), eq(roomPlayers.userId, currentHostUserId)));

      await tx
        .update(roomPlayers)
        .set({ isHost: true, role: 'primary_host', readyStatus: true })
        .where(eq(roomPlayers.id, me.id));

      await tx
        .update(rooms)
        .set({
          hostUserId: originalUserId,
          coHostUserId: currentHostUserId,
          lastActivityAt: new Date(),
        })
        .where(eq(rooms.id, room.id));

      await tx.insert(auctionEvents).values({
        roomId: room.id,
        actorPlayerId: me.id,
        eventType: 'HOST_RECLAIMED',
        summary: `${me.displayName} reclaimed primary host controls.`,
        eventData: { newHostName: me.displayName, previousHostUserId: currentHostUserId },
      });
    });

    await this.emitRoomState(room.id);
    return this.buildRoomState(room.id, originalUserId);
  }

  async toggleReady(roomId: string, userId: number, ready?: boolean): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);
    if (room.status !== 'WAITING') throw new AuctionError('Auction has already started.');

    const rows = await db
      .select()
      .from(roomPlayers)
      .where(and(eq(roomPlayers.roomId, room.id), eq(roomPlayers.userId, userId)))
      .limit(1);
    if (!rows.length || rows[0].isRemoved) {
      throw new AuctionError('You are not an active member of this room.', 403);
    }

    const next = typeof ready === 'boolean' ? ready : !rows[0].readyStatus;
    await db
      .update(roomPlayers)
      .set({ readyStatus: next })
      .where(eq(roomPlayers.id, rows[0].id));

    await this.emitRoomState(room.id);
    return this.buildRoomState(room.id, userId);
  }

  async removePlayer(
    roomId: string,
    actorUserId: number,
    targetPlayerId: number,
    reason?: string,
  ): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);
    if (!hasModeratorRights(room, actorUserId)) {
      throw new AuctionError('Only the host or co-host can remove players.', 403);
    }
    if (room.status === 'COMPLETED' || room.status === 'ARCHIVED') {
      throw new AuctionError('Players cannot be removed after the auction is completed.');
    }

    const charMap = await getCharactersMap();
    const cleanReason = reason?.trim().slice(0, 140) || null;

    const removedInfo = await db.transaction(async (tx) => {
      const rRows = await tx.select().from(rooms).where(eq(rooms.id, room.id)).for('update');
      const r = rRows[0];
      if (!r) throw new AuctionError('Room not found.', 404);

      const targetRows = await tx
        .select()
        .from(roomPlayers)
        .where(and(eq(roomPlayers.roomId, r.id), eq(roomPlayers.id, targetPlayerId)))
        .limit(1)
        .for('update');
      const target = targetRows[0];
      if (!target) throw new AuctionError('Player not found in this room.', 404);
      if (target.isRemoved) throw new AuctionError('This player has already been removed.');
      if (target.userId === actorUserId) {
        throw new AuctionError('You cannot remove yourself from the room.');
      }
      if (target.isHost) {
        throw new AuctionError('Transfer host controls before removing the primary host.');
      }

      if (r.status === 'WAITING') {
        // Hard-delete in waiting lobby if no history exists, otherwise soft remove
        await tx
          .update(trades)
          .set({ status: 'CANCELLED', respondedAt: new Date() })
          .where(
            and(
              eq(trades.roomId, r.id),
              eq(trades.status, 'PENDING'),
              or(eq(trades.proposerPlayerId, target.id), eq(trades.recipientPlayerId, target.id)),
            ),
          );
        await tx.delete(roomPlayers).where(eq(roomPlayers.id, targetPlayerId));
      } else {
        // Mid-auction soft removal preserves all historical bids, rounds, purchases, and trade records
        await tx
          .update(roomPlayers)
          .set({
            isRemoved: true,
            removedAt: new Date(),
            removedByUserId: actorUserId,
            removedReason: cleanReason,
            connectionStatus: 'offline',
            budgetStatus: 'inactive',
            role: 'player',
            isHost: false,
          })
          .where(eq(roomPlayers.id, targetPlayerId));

        // Cancel all pending trades involving the removed player
        await tx
          .update(trades)
          .set({ status: 'CANCELLED', respondedAt: new Date() })
          .where(
            and(
              eq(trades.roomId, r.id),
              eq(trades.status, 'PENDING'),
              or(eq(trades.proposerPlayerId, target.id), eq(trades.recipientPlayerId, target.id)),
            ),
          );

        // If the removed player currently leads the active/paused round, roll back to the highest valid active bidder (or starting price)
        let activeBidResetNote = '';
        const activeRounds = await tx
          .select()
          .from(auctionRounds)
          .where(
            and(
              eq(auctionRounds.roomId, r.id),
              or(eq(auctionRounds.status, 'ACTIVE'), eq(auctionRounds.status, 'PAUSED')),
            ),
          )
          .orderBy(desc(auctionRounds.roundNumber))
          .limit(1)
          .for('update');
        const activeRound = activeRounds[0];
        if (activeRound && activeRound.highestBidderPlayerId === target.id) {
          const priorBids = await tx
            .select()
            .from(bids)
            .where(eq(bids.auctionRoundId, activeRound.id))
            .orderBy(desc(bids.bidAmount), desc(bids.acceptedAt));
          const activePlayerRows = await tx
            .select()
            .from(roomPlayers)
            .where(and(eq(roomPlayers.roomId, r.id), eq(roomPlayers.isRemoved, false)));
          const activePlayerMap = new Map(activePlayerRows.map((p) => [p.id, p]));
          const fallbackBid = priorBids.find((b) => {
            if (b.playerId === target.id) return false;
            const candidate = activePlayerMap.get(b.playerId);
            return (
              candidate &&
              !candidate.isRemoved &&
              candidate.slotsRemaining > 0 &&
              candidate.budgetStatus !== 'inactive' &&
              Number(candidate.purseRemaining) >= Number(b.bidAmount)
            );
          });
          if (fallbackBid) {
            const fallbackBidder = activePlayerMap.get(fallbackBid.playerId)!;
            await tx
              .update(auctionRounds)
              .set({
                highestBidderPlayerId: fallbackBid.playerId,
                currentBid: Number(fallbackBid.bidAmount).toFixed(2),
              })
              .where(eq(auctionRounds.id, activeRound.id));
            activeBidResetNote = ` Active high bid rolled back to ${fallbackBidder.displayName} (${formatAmount(Number(fallbackBid.bidAmount), r.currencySymbol, r.displayUnit as DisplayUnit)}).`;
          } else {
            await tx
              .update(auctionRounds)
              .set({
                highestBidderPlayerId: null,
                currentBid: activeRound.startingPrice,
              })
              .where(eq(auctionRounds.id, activeRound.id));
            activeBidResetNote = ` Active high bid cleared back to starting bid (${formatAmount(Number(activeRound.startingPrice), r.currencySymbol, r.displayUnit as DisplayUnit)}).`;
          }
        }

        const policy: RemovedPlayerPolicy =
          r.removedPlayerPolicy === 'release_to_pool' ? 'release_to_pool' : 'freeze_roster';

        let releasedNames: string[] = [];
        if (policy === 'release_to_pool') {
          const targetPurchases = await tx
            .select()
            .from(purchases)
            .where(and(eq(purchases.roomId, r.id), eq(purchases.playerId, target.id)));

          if (targetPurchases.length > 0) {
            const queue = Array.isArray(r.reauctionQueueIds) ? [...r.reauctionQueueIds] : [];
            for (const p of targetPurchases) {
              if (!queue.includes(p.characterId)) {
                queue.push(p.characterId);
              }
              releasedNames.push(charMap.get(p.characterId)?.name ?? p.characterId);
            }
            await tx.delete(purchases).where(and(eq(purchases.roomId, r.id), eq(purchases.playerId, target.id)));
            await tx
              .update(rooms)
              .set({ reauctionQueueIds: queue, lastActivityAt: new Date() })
              .where(eq(rooms.id, r.id));
          }
        }

        if (r.coHostUserId === target.userId) {
          await tx
            .update(rooms)
            .set({ coHostUserId: null, lastActivityAt: new Date() })
            .where(eq(rooms.id, r.id));
        }

        await tx.insert(auctionEvents).values({
          roomId: r.id,
          actorPlayerId: null,
          eventType: 'PLAYER_REMOVED',
          summary:
            (releasedNames.length > 0
              ? `${target.displayName} was removed from the auction. Released back to pool: ${releasedNames.join(', ')}.`
              : `${target.displayName} was removed from the auction (roster frozen).`) + activeBidResetNote,
          eventData: {
            displayName: target.displayName,
            removedPlayerId: target.id,
            removedUserId: target.userId,
            policy,
            reason: cleanReason,
            releasedCharacters: releasedNames,
            activeBidResetNote: activeBidResetNote.trim() || null,
          },
        });

        return {
          displayName: target.displayName,
          removedPlayerId: target.id,
          removedUserId: target.userId,
          reason: cleanReason,
          policy,
          releasedCount: releasedNames.length,
        };
      }

      if (r.coHostUserId === target.userId) {
        await tx
          .update(rooms)
          .set({ coHostUserId: null, lastActivityAt: new Date() })
          .where(eq(rooms.id, r.id));
      }

      await tx.insert(auctionEvents).values({
        roomId: r.id,
        eventType: 'PLAYER_REMOVED',
        summary: `${target.displayName} was removed from the lobby.`,
        eventData: {
          displayName: target.displayName,
          removedPlayerId: target.id,
          removedUserId: target.userId,
          reason: cleanReason,
        },
      });

      return {
        displayName: target.displayName,
        removedPlayerId: target.id,
        removedUserId: target.userId,
        reason: cleanReason,
        policy: (r.removedPlayerPolicy === 'release_to_pool'
          ? 'release_to_pool'
          : 'freeze_roster') as RemovedPlayerPolicy,
        releasedCount: 0,
      };
    });

    if (this.io) {
      this.io.to(`room:${room.id}`).emit('player:removed', removedInfo);
    }
    await this.emitRoomState(room.id);
    return this.buildRoomState(room.id, actorUserId);
  }

  async setLobbyLock(roomId: string, actorUserId: number, locked: boolean): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);
    if (!hasModeratorRights(room, actorUserId)) {
      throw new AuctionError('Only the host or co-host can lock or unlock the lobby.', 403);
    }
    if (room.status !== 'WAITING') throw new AuctionError('Lobby lock only applies before the auction begins.');

    await db
      .update(rooms)
      .set({ isLobbyLocked: locked, lastActivityAt: new Date() })
      .where(eq(rooms.id, room.id));

    await db.insert(auctionEvents).values({
      roomId: room.id,
      eventType: locked ? 'LOBBY_LOCKED' : 'LOBBY_UNLOCKED',
      summary: locked ? 'Lobby locked to new players.' : 'Lobby unlocked for new players.',
      eventData: { locked },
    });

    await this.emitRoomState(room.id);
    return this.buildRoomState(room.id, actorUserId);
  }

  async startAuction(roomId: string, actorUserId: number): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);
    if (!hasModeratorRights(room, actorUserId)) {
      throw new AuctionError('Only the host or co-host can start the auction.', 403);
    }
    if (room.status !== 'WAITING') throw new AuctionError('Auction has already started or ended.');

    const players = await db
      .select()
      .from(roomPlayers)
      .where(eq(roomPlayers.roomId, room.id));

    if (players.length < room.minPlayers) {
      throw new AuctionError(`At least ${room.minPlayers} players are required to start.`);
    }

    const notReady = players.filter((p) => !p.isHost && !p.readyStatus);
    if (notReady.length > 0 && !room.sharedDeviceMode) {
      throw new AuctionError(`Waiting for players to mark Ready: ${notReady.map((p) => p.displayName).join(', ')}`);
    }

    const poolIds = Array.isArray(room.characterPoolIds) ? room.characterPoolIds : [];
    if (poolIds.length === 0) {
      throw new AuctionError('Auction pool is empty.');
    }

    const nextEndsAt = await db.transaction(async (tx) => {
      const endsAt = new Date(Date.now() + room.countdownSeconds * 1000);
      await tx
        .update(rooms)
        .set({
          status: 'LIVE',
          settingsLocked: true,
          isLobbyLocked: true,
          currentPoolIndex: 1,
          pausedRemainingMs: null,
          lastActivityAt: new Date(),
        })
        .where(eq(rooms.id, room.id));

      await tx.insert(auctionRounds).values({
        roomId: room.id,
        roundNumber: 1,
        characterId: poolIds[0],
        status: 'ACTIVE',
        startingPrice: room.startingBid,
        currentBid: room.startingBid,
        highestBidderPlayerId: null,
        passedPlayerIds: [],
        startedAt: new Date(),
        endsAt,
        isReauction: false,
      });

      await tx.insert(auctionEvents).values({
        roomId: room.id,
        eventType: 'AUCTION_STARTED',
        summary: `Auction started with ${players.length} players and ${poolIds.length} fighters.`,
        eventData: { playerCount: players.length, poolSize: poolIds.length },
      });

      return endsAt;
    });

    this.scheduleRoundExpiry(room.id, nextEndsAt);
    await this.emitRoomState(room.id, 'auction:round_started');
    return this.buildRoomState(room.id, actorUserId);
  }

  async placeBid(
    roomId: string,
    userId: number,
    amountRaw: number,
    options?: { clientRequestId?: string; onBehalfOfPlayerId?: number },
  ): Promise<{ ok: true; duplicate: boolean; delta: BidAcceptedDelta | null; serverProcessMs: number }> {
    const tStart = performance.now();
    const bidAmount = roundMoney(amountRaw);
    if (!Number.isFinite(bidAmount) || bidAmount <= 0) {
      throw new AuctionError('Enter a valid positive bid amount.');
    }

    const resolvedRoomId = await this.resolveRoomId(roomId);
    if (!resolvedRoomId) throw new AuctionError('Room not found.', 404);

    // Pure in-memory character map hit after warm-up
    const charMap = await getCharactersMap();
    const cleanRequestId = options?.clientRequestId?.trim().slice(0, 80) || null;
    const onBehalfId = options?.onBehalfOfPlayerId ?? null;

    let result:
      | { duplicate: true; endsAt: Date | null }
      | { duplicate: false; endsAt: Date | null; delta: BidAcceptedDelta };

    try {
      result = await db.transaction(async (tx) => {
        // Step 1: Acquire exclusive lock on the room FIRST so the next statement's READ COMMITTED snapshot
        // is guaranteed to include any bid committed by a competing transaction waiting on this lock.
        const roomLock = await tx.execute<{
          room_id: string;
          room_status: string;
          host_user_id: number;
          co_host_user_id: number | null;
          shared_device_mode: boolean;
          countdown_seconds: number;
          anti_snipe_seconds: number | null;
          min_purse_threshold: string | null;
          currency_symbol: string;
          display_unit: string;
        }>(sql`
          SELECT
            id AS room_id,
            status AS room_status,
            host_user_id,
            co_host_user_id,
            shared_device_mode,
            countdown_seconds,
            anti_snipe_seconds,
            min_purse_threshold,
            currency_symbol,
            display_unit
          FROM rooms
          WHERE id = ${resolvedRoomId}::uuid
          FOR UPDATE
        `);

        const roomRow = roomLock.rows[0];
        if (!roomRow) throw new AuctionError('Room not found.', 404);

        // Step 2: Read and lock the active round row directly (no outer-join FOR UPDATE),
        // then fetch the bidder row and duplicate request flag from the same fresh snapshot.
        const roundQuery = await tx.execute<{
          round_id: number;
          round_character_id: string;
          round_current_bid: string;
          round_starting_price: string;
          round_highest_bidder_player_id: number | null;
          round_passed_player_ids: number[] | null;
          round_ends_at: string | Date | null;
        }>(sql`
          SELECT
            id AS round_id,
            character_id AS round_character_id,
            current_bid AS round_current_bid,
            starting_price AS round_starting_price,
            highest_bidder_player_id AS round_highest_bidder_player_id,
            passed_player_ids AS round_passed_player_ids,
            ends_at AS round_ends_at
          FROM auction_rounds
          WHERE room_id = ${roomRow.room_id}::uuid AND status = 'ACTIVE'
          ORDER BY round_number DESC
          LIMIT 1
          FOR UPDATE
        `);
        const roundRow = roundQuery.rows[0] ?? null;

        const bidderQuery = await tx.execute<{
          bidder_id: number;
          bidder_display_name: string;
          bidder_avatar_color: string | null;
          bidder_purse_remaining: string;
          bidder_slots_remaining: number;
          bidder_budget_status: string;
          bidder_is_removed: boolean;
          is_dup_req: boolean;
        }>(sql`
          SELECT
            bp.id AS bidder_id,
            bp.display_name AS bidder_display_name,
            bp.avatar_color AS bidder_avatar_color,
            bp.purse_remaining AS bidder_purse_remaining,
            bp.slots_remaining AS bidder_slots_remaining,
            bp.budget_status AS bidder_budget_status,
            bp.is_removed AS bidder_is_removed,
            CASE
              WHEN ${cleanRequestId}::text IS NOT NULL AND ${roundRow?.round_id ?? null}::int IS NOT NULL
              THEN EXISTS (
                SELECT 1 FROM bids b_dup
                WHERE b_dup.auction_round_id = ${roundRow?.round_id ?? null}::int
                  AND b_dup.player_id = bp.id
                  AND b_dup.client_request_id = ${cleanRequestId}::text
              )
              ELSE false
            END AS is_dup_req
          FROM room_players bp
          WHERE bp.room_id = ${roomRow.room_id}::uuid
            AND (
              CASE
                WHEN ${onBehalfId}::int IS NOT NULL
                 AND ${roomRow.shared_device_mode}::boolean = true
                 AND (${roomRow.host_user_id}::int = ${userId}::int OR ${roomRow.co_host_user_id}::int = ${userId}::int)
                THEN bp.id = ${onBehalfId}::int
                ELSE bp.user_id = ${userId}::int
              END
            )
          LIMIT 1
        `);
        const bidderRow = bidderQuery.rows[0] ?? null;

        const row = {
          ...roomRow,
          round_id: roundRow?.round_id ?? null,
          round_character_id: roundRow?.round_character_id ?? null,
          round_current_bid: roundRow?.round_current_bid ?? null,
          round_starting_price: roundRow?.round_starting_price ?? null,
          round_highest_bidder_player_id: roundRow?.round_highest_bidder_player_id ?? null,
          round_passed_player_ids: roundRow?.round_passed_player_ids ?? null,
          round_ends_at: roundRow?.round_ends_at ?? null,
          bidder_id: bidderRow?.bidder_id ?? null,
          bidder_display_name: bidderRow?.bidder_display_name ?? null,
          bidder_avatar_color: bidderRow?.bidder_avatar_color ?? null,
          bidder_purse_remaining: bidderRow?.bidder_purse_remaining ?? null,
          bidder_slots_remaining: bidderRow?.bidder_slots_remaining ?? null,
          bidder_budget_status: bidderRow?.bidder_budget_status ?? null,
          bidder_is_removed: bidderRow?.bidder_is_removed ?? null,
          is_dup_req: bidderRow?.is_dup_req ?? false,
        };
        if (cleanRequestId && row.is_dup_req) {
          return { duplicate: true as const, endsAt: null };
        }
        if (row.room_status === 'PAUSED') {
          throw new AuctionError('Auction is currently paused.', 409);
        }
        if (row.room_status !== 'LIVE') {
          throw new AuctionError('Auction is not currently accepting bids.', 409);
        }
        if (!row.round_id || !row.round_character_id) {
          throw new AuctionError('No active character round right now.', 409);
        }

        const nowMs = Date.now();
        const roundEndsAt = row.round_ends_at ? new Date(row.round_ends_at) : null;
        if (roundEndsAt && nowMs >= roundEndsAt.getTime()) {
          throw new AuctionError('Countdown has expired for this character.', 409);
        }

        if (!row.bidder_id || !row.bidder_display_name) {
          throw new AuctionError('You are not authorized to bid in this room.', 403);
        }
        if (row.bidder_is_removed) {
          throw new AuctionError('You were removed from this room by the host and cannot bid.', 403);
        }
        if ((row.bidder_slots_remaining ?? 0) <= 0 || row.bidder_budget_status === 'slots_full') {
          throw new AuctionError('All your character slots are already filled.');
        }
        if (row.bidder_budget_status === 'inactive') {
          throw new AuctionError('Your bidding participation ended after your budget was exhausted.');
        }

        const purse = Number(row.bidder_purse_remaining ?? 0);
        const minThreshold = Number(row.min_purse_threshold ?? 0);
        if (purse < minThreshold) {
          throw new AuctionError(
            `Purse is below the minimum threshold (${formatAmount(minThreshold, row.currency_symbol, row.display_unit as DisplayUnit)}).`,
          );
        }

        const currentBid = Number(row.round_current_bid ?? 0);
        const startingPrice = Number(row.round_starting_price ?? 0);

        if (row.round_highest_bidder_player_id === null) {
          if (bidAmount < startingPrice) {
            throw new AuctionError(
              `First bid must be at least ${formatAmount(startingPrice, row.currency_symbol, row.display_unit as DisplayUnit)}.`,
            );
          }
        } else {
          if (row.round_highest_bidder_player_id === row.bidder_id) {
            throw new AuctionError('You already hold the highest bid.');
          }
          if (bidAmount <= currentBid) {
            throw new AuctionError(
              `Bid must be higher than ${formatAmount(currentBid, row.currency_symbol, row.display_unit as DisplayUnit)}.`,
            );
          }
        }

        if (bidAmount > purse) {
          throw new AuctionError(
            `Insufficient budget. You have ${formatAmount(purse, row.currency_symbol, row.display_unit as DisplayUnit)} remaining.`,
          );
        }

        // Every accepted valid bid resets the countdown to the full configured duration.
        // Rejected bids and duplicate retries never reach this point and never alter endsAt.
        const fullCountdownMs = Math.max(5, Number(row.countdown_seconds ?? 20)) * 1000;
        const newEndsAt = new Date(nowMs + fullCountdownMs);
        const extended = roundEndsAt !== null && newEndsAt.getTime() > roundEndsAt.getTime();

        const passedList = Array.isArray(row.round_passed_player_ids)
          ? row.round_passed_player_ids.filter((id) => id !== row.bidder_id)
          : [];

        const charName = charMap.get(row.round_character_id)?.name ?? row.round_character_id;
        const formattedBid = formatAmount(bidAmount, row.currency_symbol, row.display_unit as DisplayUnit);
        const summary = `${row.bidder_display_name} placed a bid of ${formattedBid} on ${charName}${extended ? ' (timer extended)' : ''}.`;
        const eventDataJson = JSON.stringify({
          playerName: row.bidder_display_name,
          characterName: charName,
          bidAmount,
          extended,
        });
        const passedListJson = JSON.stringify(passedList);
        const endsAtIso = newEndsAt ? newEndsAt.toISOString() : null;
        const nowIso = new Date(nowMs).toISOString();

        // Step 3: Atomic CTE with strict conditional UPDATE guard on auction_rounds (defense-in-depth).
        const writeRes = await tx.execute<{
          bid_id: number;
          bid_accepted_at: string | Date;
          event_id: number;
          event_created_at: string | Date;
          round_updated_id: number | null;
        }>(sql`
          WITH upd_round AS (
            UPDATE auction_rounds
            SET current_bid = ${bidAmount.toFixed(2)}::numeric,
                highest_bidder_player_id = ${row.bidder_id}::int,
                passed_player_ids = ${passedListJson}::jsonb,
                ends_at = ${endsAtIso}::timestamptz
            WHERE id = ${row.round_id}::int
              AND status = 'ACTIVE'
              AND (
                (highest_bidder_player_id IS NULL AND ${bidAmount.toFixed(2)}::numeric >= starting_price)
                OR (highest_bidder_player_id IS NOT NULL AND highest_bidder_player_id <> ${row.bidder_id}::int AND ${bidAmount.toFixed(2)}::numeric > current_bid)
              )
            RETURNING id
          ),
          ins_bid AS (
            INSERT INTO bids (auction_round_id, room_id, player_id, bid_amount, client_request_id)
            SELECT ${row.round_id}::int, ${row.room_id}::uuid, ${row.bidder_id}::int, ${bidAmount.toFixed(2)}::numeric, ${cleanRequestId}
            FROM upd_round
            RETURNING id, accepted_at
          ),
          upd_room AS (
            UPDATE rooms
            SET last_activity_at = ${nowIso}::timestamptz
            WHERE id = ${row.room_id}::uuid
              AND EXISTS (SELECT 1 FROM upd_round)
          ),
          ins_event AS (
            INSERT INTO auction_events (room_id, actor_player_id, event_type, summary, event_data)
            SELECT ${row.room_id}::uuid, ${row.bidder_id}::int, 'BID_ACCEPTED', ${summary}, ${eventDataJson}::jsonb
            FROM upd_round
            RETURNING id, created_at
          )
          SELECT
            ins_bid.id AS bid_id,
            ins_bid.accepted_at AS bid_accepted_at,
            ins_event.id AS event_id,
            ins_event.created_at AS event_created_at,
            (SELECT id FROM upd_round) AS round_updated_id
          FROM ins_bid, ins_event
        `);

        const w = writeRes.rows[0];
        if (!w || !w.round_updated_id) {
          throw new AuctionError('A higher or competing bid was accepted just before yours. Please bid again.', 409);
        }
        const serverNow = Date.now();
        const serverProcessMs = Math.round((performance.now() - tStart) * 10) / 10;

        const delta: BidAcceptedDelta = {
          roomId: row.room_id,
          roundId: row.round_id,
          currentBid: bidAmount,
          highestBidderPlayerId: row.bidder_id,
          highestBidderName: row.bidder_display_name,
          passedPlayerIds: passedList,
          endsAt: endsAtIso,
          extended,
          bidEntry: {
            id: w.bid_id,
            auctionRoundId: row.round_id,
            playerId: row.bidder_id,
            playerName: row.bidder_display_name,
            avatarColor: row.bidder_avatar_color ?? '#E8BD64',
            bidAmount,
            acceptedAt: w.bid_accepted_at ? new Date(w.bid_accepted_at).toISOString() : new Date(serverNow).toISOString(),
          },
          eventEntry: {
            id: w.event_id,
            eventType: 'BID_ACCEPTED',
            summary,
            createdAt: w.event_created_at ? new Date(w.event_created_at).toISOString() : new Date(serverNow).toISOString(),
          },
          serverNow,
          serverProcessMs,
          clientRequestId: cleanRequestId,
        };

        return { duplicate: false as const, endsAt: newEndsAt, delta };
      });
    } catch (err) {
      // Unique index bids_round_req_uidx guarantees idempotent duplicate handling with zero extra SELECT
      const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ?? (err as { cause?: { code?: string } })?.cause?.code;
      if (cleanRequestId && pgCode === '23505') {
        const serverProcessMs = Math.round((performance.now() - tStart) * 10) / 10;
        return { ok: true, duplicate: true, delta: null, serverProcessMs };
      }
      throw err;
    }

    const totalServerProcessMs = Math.round((performance.now() - tStart) * 10) / 10;

    if (!result.duplicate) {
      result.delta.serverProcessMs = totalServerProcessMs;
      this.scheduleRoundExpiry(resolvedRoomId, result.endsAt);
      if (this.io) {
        this.io.to(`room:${resolvedRoomId}`).emit('auction:bid_accepted', result.delta);
      }
      return { ok: true, duplicate: false, delta: result.delta, serverProcessMs: totalServerProcessMs };
    }

    return { ok: true, duplicate: true, delta: null, serverProcessMs: totalServerProcessMs };
  }

  async passRound(
    roomId: string,
    userId: number,
    onBehalfOfPlayerId?: number,
  ): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);

    let allEligiblePassed = false;
    await db.transaction(async (tx) => {
      const rRows = await tx.select().from(rooms).where(eq(rooms.id, room.id)).for('update');
      const r = rRows[0];
      if (!r || r.status !== 'LIVE') return;

      const activeRounds = await tx
        .select()
        .from(auctionRounds)
        .where(and(eq(auctionRounds.roomId, r.id), eq(auctionRounds.status, 'ACTIVE')))
        .orderBy(desc(auctionRounds.roundNumber))
        .limit(1)
        .for('update');
      const round = activeRounds[0];
      if (!round) return;

      let pRow: typeof roomPlayers.$inferSelect | undefined;
      if (onBehalfOfPlayerId && r.sharedDeviceMode && hasModeratorRights(r, userId)) {
        const rows = await tx
          .select()
          .from(roomPlayers)
          .where(and(eq(roomPlayers.roomId, r.id), eq(roomPlayers.id, onBehalfOfPlayerId)))
          .limit(1);
        pRow = rows[0];
      } else {
        const rows = await tx
          .select()
          .from(roomPlayers)
          .where(and(eq(roomPlayers.roomId, r.id), eq(roomPlayers.userId, userId)))
          .limit(1);
        pRow = rows[0];
      }
      if (!pRow || pRow.isRemoved) return;
      if (round.highestBidderPlayerId === pRow.id) {
        throw new AuctionError('You are currently the highest bidder and cannot pass.');
      }

      const passedSet = new Set(Array.isArray(round.passedPlayerIds) ? round.passedPlayerIds : []);
      passedSet.add(pRow.id);
      const nextPassed = Array.from(passedSet);

      await tx
        .update(auctionRounds)
        .set({ passedPlayerIds: nextPassed })
        .where(eq(auctionRounds.id, round.id));

      const allPlayers = await tx
        .select()
        .from(roomPlayers)
        .where(eq(roomPlayers.roomId, r.id));

      const floor = Math.max(Number(r.startingBid), Number(r.minPurseThreshold ?? 0));
      const remainingCanBid = allPlayers.filter(
        (p) =>
          !p.isRemoved &&
          p.slotsRemaining > 0 &&
          p.budgetStatus === 'active' &&
          Number(p.purseRemaining) >= floor &&
          p.id !== round.highestBidderPlayerId &&
          !passedSet.has(p.id),
      );
      if (remainingCanBid.length === 0) {
        allEligiblePassed = true;
      }
    });

    if (allEligiblePassed) {
      await this.finalizeActiveRound(room.id);
    } else {
      await this.emitRoomState(room.id);
    }

    return this.buildRoomState(room.id, userId);
  }

  async pauseAuction(roomId: string, actorUserId: number): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);
    if (!hasModeratorRights(room, actorUserId)) {
      throw new AuctionError('Only the host or co-host can pause the auction.', 403);
    }

    this.clearRoomTimer(room.id);
    this.clearAdvanceTimer(room.id);

    await db.transaction(async (tx) => {
      const rRows = await tx.select().from(rooms).where(eq(rooms.id, room.id)).for('update');
      const r = rRows[0];
      if (!r || r.status !== 'LIVE') {
        throw new AuctionError('Only a live auction can be paused.');
      }

      const activeRounds = await tx
        .select()
        .from(auctionRounds)
        .where(and(eq(auctionRounds.roomId, r.id), eq(auctionRounds.status, 'ACTIVE')))
        .orderBy(desc(auctionRounds.roundNumber))
        .limit(1)
        .for('update');
      const round = activeRounds[0];

      let remainingMs = r.countdownSeconds * 1000;
      if (round && round.endsAt) {
        remainingMs = Math.max(1000, round.endsAt.getTime() - Date.now());
        await tx
          .update(auctionRounds)
          .set({ status: 'PAUSED', pausedAt: new Date() })
          .where(eq(auctionRounds.id, round.id));
      }

      await tx
        .update(rooms)
        .set({
          status: 'PAUSED',
          pausedRemainingMs: remainingMs,
          lastActivityAt: new Date(),
        })
        .where(eq(rooms.id, r.id));

      const remainingSeconds = Math.ceil(remainingMs / 1000);
      await tx.insert(auctionEvents).values({
        roomId: r.id,
        eventType: 'AUCTION_PAUSED',
        summary: `Auction paused with ${remainingSeconds}s remaining.`,
        eventData: { remainingSeconds },
      });
    });

    await this.emitRoomState(room.id, 'auction:paused');
    return this.buildRoomState(room.id, actorUserId);
  }

  async resumeAuction(roomId: string, actorUserId: number): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);
    if (!hasModeratorRights(room, actorUserId)) {
      throw new AuctionError('Only the host or co-host can resume the auction.', 403);
    }

    const outcome = await db.transaction(async (tx) => {
      const rRows = await tx.select().from(rooms).where(eq(rooms.id, room.id)).for('update');
      const r = rRows[0];
      if (!r || r.status !== 'PAUSED') {
        throw new AuctionError('Only a paused auction can be resumed.');
      }

      const pausedRounds = await tx
        .select()
        .from(auctionRounds)
        .where(and(eq(auctionRounds.roomId, r.id), eq(auctionRounds.status, 'PAUSED')))
        .orderBy(desc(auctionRounds.roundNumber))
        .limit(1)
        .for('update');
      const round = pausedRounds[0];

      const remainingMs = Math.max(1000, r.pausedRemainingMs ?? r.countdownSeconds * 1000);
      // Small commit buffer (~600ms) keeps cross-region resume feeling faithful to the frozen remaining time
      const nextEndsAt = new Date(Date.now() + remainingMs + 600);

      await tx
        .update(rooms)
        .set({
          status: 'LIVE',
          pausedRemainingMs: null,
          lastActivityAt: new Date(),
        })
        .where(eq(rooms.id, r.id));

      if (round) {
        await tx
          .update(auctionRounds)
          .set({
            status: 'ACTIVE',
            endsAt: nextEndsAt,
            pausedAt: null,
          })
          .where(eq(auctionRounds.id, round.id));
      }

      const remainingSeconds = Math.ceil(remainingMs / 1000);
      await tx.insert(auctionEvents).values({
        roomId: r.id,
        eventType: 'AUCTION_RESUMED',
        summary: `Auction resumed with ${remainingSeconds}s remaining.`,
        eventData: { remainingSeconds },
      });

      return { hasRound: Boolean(round), endsAt: nextEndsAt };
    });

    if (outcome.hasRound) {
      this.scheduleRoundExpiry(room.id, outcome.endsAt);
      const [snapshot] = await Promise.all([
        this.buildRoomState(room.id, actorUserId),
        this.emitRoomState(room.id, 'auction:resumed'),
      ]);
      return snapshot;
    }

    await this.advanceOrCompleteRoom(room.id);
    return this.buildRoomState(room.id, actorUserId);
  }

  async skipCurrentRound(roomId: string, actorUserId: number): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);
    if (!hasModeratorRights(room, actorUserId)) {
      throw new AuctionError('Only the host or co-host can skip a character.', 403);
    }

    this.clearRoomTimer(room.id);
    this.clearAdvanceTimer(room.id);

    const charMap = await getCharactersMap();
    await db.transaction(async (tx) => {
      const rounds = await tx
        .select()
        .from(auctionRounds)
        .where(
          and(
            eq(auctionRounds.roomId, room.id),
            or(eq(auctionRounds.status, 'ACTIVE'), eq(auctionRounds.status, 'PAUSED')),
          ),
        )
        .orderBy(desc(auctionRounds.roundNumber))
        .limit(1)
        .for('update');
      const round = rounds[0];
      if (!round) return;

      const charName = charMap.get(round.characterId)?.name ?? round.characterId;
      await tx
        .update(auctionRounds)
        .set({ status: 'SKIPPED', endsAt: null })
        .where(eq(auctionRounds.id, round.id));

      await tx.insert(auctionEvents).values({
        roomId: room.id,
        eventType: 'ROUND_SKIPPED',
        summary: `${charName} was skipped.`,
        eventData: { characterName: charName, characterId: round.characterId },
      });
    });

    await this.advanceOrCompleteRoom(room.id);
    return this.buildRoomState(room.id, actorUserId);
  }

  async requeueUnsoldCharacter(roomId: string, actorUserId: number, characterId: string): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);
    if (!hasModeratorRights(room, actorUserId)) {
      throw new AuctionError('Only the host or co-host can trigger a re-auction.', 403);
    }

    const purchased = await db
      .select({ id: purchases.id })
      .from(purchases)
      .where(and(eq(purchases.roomId, room.id), eq(purchases.characterId, characterId)))
      .limit(1);
    if (purchased.length > 0) {
      throw new AuctionError('That character has already been purchased in this room.');
    }

    const charMap = await getCharactersMap();
    const charName = charMap.get(characterId)?.name ?? 'Character';

    await db.transaction(async (tx) => {
      const rRows = await tx.select().from(rooms).where(eq(rooms.id, room.id)).for('update');
      const r = rRows[0];
      if (!r) return;
      const queue = Array.isArray(r.reauctionQueueIds) ? [...r.reauctionQueueIds] : [];
      if (!queue.includes(characterId)) {
        queue.push(characterId);
      }
      await tx
        .update(rooms)
        .set({ reauctionQueueIds: queue, lastActivityAt: new Date() })
        .where(eq(rooms.id, r.id));

      await tx.insert(auctionEvents).values({
        roomId: r.id,
        eventType: 'REAUCTION_QUEUED',
        summary: `${charName} was queued for re-auction.`,
        eventData: { characterId, characterName: charName },
      });
    });

    await this.emitRoomState(room.id);
    return this.buildRoomState(room.id, actorUserId);
  }

  async updateRoomSettings(
    roomId: string,
    actorUserId: number,
    patch: {
      countdownSeconds?: number;
      antiSnipeSeconds?: number;
      warningSeconds?: number;
      auctionSpeed?: AuctionSpeed;
      bidIncrements?: number[];
      allowSpectators?: boolean;
      hostGraceSeconds?: number;
      tradingEnabled?: boolean;
      tradeExpirySeconds?: number;
      removedPlayerPolicy?: RemovedPlayerPolicy;
    },
  ): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);
    if (!hasModeratorRights(room, actorUserId)) {
      throw new AuctionError('Only the host or co-host can change auction settings.', 403);
    }
    if (room.status === 'COMPLETED' || room.status === 'ARCHIVED') {
      throw new AuctionError('Settings cannot be changed after an auction has ended.');
    }

    const updates: Partial<typeof rooms.$inferInsert> = {
      lastActivityAt: new Date(),
    };
    const changedKeys: string[] = [];

    if (patch.countdownSeconds !== undefined) {
      updates.countdownSeconds = Math.min(120, Math.max(5, Math.round(patch.countdownSeconds)));
      changedKeys.push(`Timer: ${updates.countdownSeconds}s`);
    }
    if (patch.antiSnipeSeconds !== undefined) {
      updates.antiSnipeSeconds = Math.min(20, Math.max(0, Math.round(patch.antiSnipeSeconds)));
      changedKeys.push(
        updates.antiSnipeSeconds === 0
          ? 'Anti-snipe: Off'
          : `Anti-snipe: +${updates.antiSnipeSeconds}s`,
      );
    }
    if (patch.warningSeconds !== undefined) {
      updates.warningSeconds = Math.min(20, Math.max(2, Math.round(patch.warningSeconds)));
      changedKeys.push(`Warning: ${updates.warningSeconds}s`);
    }
    if (patch.auctionSpeed !== undefined) {
      updates.auctionSpeed = patch.auctionSpeed;
      changedKeys.push(`Speed: ${patch.auctionSpeed}`);
    }
    if (patch.bidIncrements !== undefined) {
      const clean = Array.from(
        new Set(
          patch.bidIncrements
            .map((n) => roundMoney(Number(n)))
            .filter((n) => Number.isFinite(n) && n > 0),
        ),
      )
        .sort((a, b) => a - b)
        .slice(0, 5);
      if (clean.length > 0) {
        updates.bidIncrements = clean;
        changedKeys.push(`Increments: ${clean.join('/')}`);
      }
    }
    if (patch.allowSpectators !== undefined) {
      updates.allowSpectators = patch.allowSpectators;
      changedKeys.push(patch.allowSpectators ? 'Spectators: Allowed' : 'Spectators: Blocked');
    }
    if (patch.hostGraceSeconds !== undefined) {
      updates.hostGraceSeconds = Math.min(300, Math.max(10, Math.round(patch.hostGraceSeconds)));
      changedKeys.push(`Host grace: ${updates.hostGraceSeconds}s`);
    }
    if (patch.tradingEnabled !== undefined) {
      if (room.settingsLocked) {
        throw new AuctionError('Trading can only be enabled or disabled before the auction starts.');
      }
      updates.tradingEnabled = patch.tradingEnabled;
      changedKeys.push(patch.tradingEnabled ? 'Trading: Enabled' : 'Trading: Disabled');
    }
    if (patch.tradeExpirySeconds !== undefined) {
      updates.tradeExpirySeconds = Math.min(900, Math.max(30, Math.round(patch.tradeExpirySeconds)));
      changedKeys.push(`Trade expiry: ${updates.tradeExpirySeconds}s`);
    }
    if (patch.removedPlayerPolicy !== undefined) {
      if (room.settingsLocked) {
        throw new AuctionError('Removed player policy is locked once the auction starts.');
      }
      updates.removedPlayerPolicy =
        patch.removedPlayerPolicy === 'release_to_pool' ? 'release_to_pool' : 'freeze_roster';
      changedKeys.push(`Removal policy: ${updates.removedPlayerPolicy}`);
    }

    const actor = await db
      .select({ displayName: users.displayName })
      .from(users)
      .where(eq(users.id, actorUserId))
      .limit(1);
    const actorName = actor[0]?.displayName ?? 'Host';

    await db.transaction(async (tx) => {
      await tx.update(rooms).set(updates).where(eq(rooms.id, room.id));
      await tx.insert(auctionEvents).values({
        roomId: room.id,
        eventType: 'SETTINGS_UPDATED',
        summary:
          changedKeys.length > 0
            ? `${actorName} updated settings (${changedKeys.join(', ')}).`
            : `${actorName} updated auction settings.`,
        eventData: {
          actorName,
          changes: patch,
          changedLabels: changedKeys,
        },
      });
    });

    await this.emitRoomState(room.id, 'room:settings_updated');
    return this.buildRoomState(room.id, actorUserId);
  }

  async adjustRoundTimer(
    roomId: string,
    actorUserId: number,
    input: { deltaSeconds?: number; setSeconds?: number },
  ): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);
    if (!hasModeratorRights(room, actorUserId)) {
      throw new AuctionError('Only the host or co-host can adjust the timer.', 403);
    }

    const actor = await db
      .select({ displayName: users.displayName })
      .from(users)
      .where(eq(users.id, actorUserId))
      .limit(1);
    const actorName = actor[0]?.displayName ?? 'Host';

    const outcome = await db.transaction(async (tx) => {
      const rRows = await tx.select().from(rooms).where(eq(rooms.id, room.id)).for('update');
      const r = rRows[0];
      if (!r || (r.status !== 'LIVE' && r.status !== 'PAUSED')) {
        throw new AuctionError('Timer can only be adjusted during a live or paused auction.');
      }

      const activeRounds = await tx
        .select()
        .from(auctionRounds)
        .where(
          and(
            eq(auctionRounds.roomId, r.id),
            or(eq(auctionRounds.status, 'ACTIVE'), eq(auctionRounds.status, 'PAUSED')),
          ),
        )
        .orderBy(desc(auctionRounds.roundNumber))
        .limit(1)
        .for('update');
      const round = activeRounds[0];
      if (!round) {
        throw new AuctionError('No active character round to adjust right now.');
      }

      let changeLabel = '';
      if (r.status === 'PAUSED' || round.status === 'PAUSED') {
        const baseMs = r.pausedRemainingMs ?? r.countdownSeconds * 1000;
        const nextMs =
          input.setSeconds !== undefined
            ? Math.min(180000, Math.max(3000, Math.round(input.setSeconds * 1000)))
            : Math.min(180000, Math.max(3000, baseMs + Math.round((input.deltaSeconds ?? 0) * 1000)));
        changeLabel =
          input.setSeconds !== undefined
            ? `set to ${Math.round(nextMs / 1000)}s`
            : `${(input.deltaSeconds ?? 0) >= 0 ? '+' : ''}${Math.round(input.deltaSeconds ?? 0)}s`;
        await tx
          .update(rooms)
          .set({ pausedRemainingMs: nextMs, lastActivityAt: new Date() })
          .where(eq(rooms.id, r.id));
        await tx.insert(auctionEvents).values({
          roomId: r.id,
          eventType: 'TIMER_ADJUSTED',
          summary: `${actorName} adjusted the paused timer (${changeLabel}).`,
          eventData: { actorName, changeLabel, nextSeconds: Math.round(nextMs / 1000) },
        });
        return { rescheduleEndsAt: null };
      }

      const baseMs = round.endsAt ? Math.max(0, round.endsAt.getTime() - Date.now()) : r.countdownSeconds * 1000;
      const nextMs =
        input.setSeconds !== undefined
          ? Math.min(180000, Math.max(3000, Math.round(input.setSeconds * 1000)))
          : Math.min(180000, Math.max(3000, baseMs + Math.round((input.deltaSeconds ?? 0) * 1000)));
      const nextEndsAt = new Date(Date.now() + nextMs);
      changeLabel =
        input.setSeconds !== undefined
          ? `set to ${Math.round(nextMs / 1000)}s`
          : `${(input.deltaSeconds ?? 0) >= 0 ? '+' : ''}${Math.round(input.deltaSeconds ?? 0)}s`;

      await tx
        .update(auctionRounds)
        .set({ endsAt: nextEndsAt })
        .where(eq(auctionRounds.id, round.id));
      await tx
        .update(rooms)
        .set({ lastActivityAt: new Date() })
        .where(eq(rooms.id, r.id));
      await tx.insert(auctionEvents).values({
        roomId: r.id,
        eventType: 'TIMER_ADJUSTED',
        summary: `${actorName} adjusted the round timer (${changeLabel}).`,
        eventData: { actorName, changeLabel, nextSeconds: Math.round(nextMs / 1000) },
      });
      return { rescheduleEndsAt: nextEndsAt };
    });

    if (outcome.rescheduleEndsAt) {
      this.scheduleRoundExpiry(room.id, outcome.rescheduleEndsAt);
    }

    await this.emitRoomState(room.id, 'auction:timer_adjusted');
    return this.buildRoomState(room.id, actorUserId);
  }

  async endAuction(roomId: string, actorUserId: number): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);
    if (!hasModeratorRights(room, actorUserId)) {
      throw new AuctionError('Only the host or co-host can end the auction.', 403);
    }

    await db.transaction(async (tx) => {
      const rRows = await tx.select().from(rooms).where(eq(rooms.id, room.id)).for('update');
      const r = rRows[0];
      if (!r) throw new AuctionError('Room not found.', 404);
      if (r.status === 'COMPLETED' || r.status === 'ARCHIVED') {
        throw new AuctionError(`Auction is already ${r.status.toLowerCase()}.`, 409);
      }

      await tx
        .update(auctionRounds)
        .set({ status: 'SKIPPED', endsAt: null })
        .where(
          and(
            eq(auctionRounds.roomId, r.id),
            or(eq(auctionRounds.status, 'ACTIVE'), eq(auctionRounds.status, 'PAUSED')),
          ),
        );

      await tx
        .update(trades)
        .set({ status: 'EXPIRED', respondedAt: new Date() })
        .where(and(eq(trades.roomId, r.id), eq(trades.status, 'PENDING')));

      await tx
        .update(rooms)
        .set({ status: 'COMPLETED', pausedRemainingMs: null, lastActivityAt: new Date() })
        .where(eq(rooms.id, r.id));

      await tx.insert(auctionEvents).values({
        roomId: r.id,
        eventType: 'AUCTION_COMPLETED',
        summary: 'Auction finalized — championship results are ready.',
        eventData: { reason: 'Finalized by host' },
      });
    });

    this.clearRoomTimer(room.id);
    this.clearAdvanceTimer(room.id);

    await this.emitRoomState(room.id, 'auction:completed');
    return this.buildRoomState(room.id, actorUserId);
  }

  async archiveRoom(roomId: string, actorUserId: number): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);

    await db.transaction(async (tx) => {
      const rRows = await tx.select().from(rooms).where(eq(rooms.id, room.id)).for('update');
      const r = rRows[0];
      if (!r) throw new AuctionError('Room not found.', 404);
      if (r.hostUserId !== actorUserId) {
        throw new AuctionError('Only the primary host can archive this room.', 403);
      }
      if (r.status === 'LIVE' || r.status === 'PAUSED') {
        throw new AuctionError('End the auction before archiving the room.');
      }

      await tx
        .update(rooms)
        .set({ status: 'ARCHIVED', lastActivityAt: new Date() })
        .where(eq(rooms.id, r.id));

      await tx.insert(auctionEvents).values({
        roomId: r.id,
        eventType: 'ROOM_ARCHIVED',
        summary: 'Room was archived.',
        eventData: {},
      });
    });

    this.clearRoomTimer(room.id);
    this.clearAdvanceTimer(room.id);

    await this.emitRoomState(room.id, 'room:archived');
    return this.buildRoomState(room.id, actorUserId);
  }

  /** Hide a room from the requesting user's personal room list (non-destructive). */
  async hideRoomForUser(idOrCode: string, userId: number): Promise<{ hidden: true; roomId: string; roomCode: string }> {
    const room = await this.resolveRoomRow(idOrCode);
    if (!room) throw new AuctionError('Room not found.', 404);
    await db
      .insert(userHiddenRooms)
      .values({ userId, roomId: room.id })
      .onConflictDoNothing();
    return { hidden: true, roomId: room.id, roomCode: room.roomCode };
  }

  /** Restore a previously hidden room to the requesting user's personal room list. */
  async unhideRoomForUser(idOrCode: string, userId: number): Promise<{ hidden: false; roomId: string; roomCode: string }> {
    const room = await this.resolveRoomRow(idOrCode);
    if (!room) throw new AuctionError('Room not found.', 404);
    await db
      .delete(userHiddenRooms)
      .where(and(eq(userHiddenRooms.userId, userId), eq(userHiddenRooms.roomId, room.id)));
    return { hidden: false, roomId: room.id, roomCode: room.roomCode };
  }

  /**
   * Safely delete an eligible empty WAITING room.
   * Rooms that are LIVE/PAUSED or have any auction history (rounds, bids, purchases, trades)
   * are strictly protected from hard deletion to preserve historical records.
   */
  async deleteRoom(
    idOrCode: string,
    actorUserId: number,
    isAdmin = false,
  ): Promise<{ deleted: true; roomId: string; roomCode: string; roomName: string }> {
    const room = await this.resolveRoomRow(idOrCode);
    if (!room) throw new AuctionError('Room not found.', 404);

    let deletedCode = room.roomCode;
    let deletedName = room.roomName;

    await db.transaction(async (tx) => {
      const rRows = await tx.select().from(rooms).where(eq(rooms.id, room.id)).for('update');
      const r = rRows[0];
      if (!r) throw new AuctionError('Room not found.', 404);
      deletedCode = r.roomCode;
      deletedName = r.roomName;

      if (r.hostUserId !== actorUserId && !isAdmin) {
        throw new AuctionError('Only the room owner or an administrator can delete this room.', 403);
      }

      if (r.status === 'LIVE' || r.status === 'PAUSED') {
        throw new AuctionError(
          'Active or paused auctions cannot be deleted. End the auction first, or use "Remove from My Rooms" to hide it from your list.',
          409,
        );
      }

      const [roundRow, bidRow, purchaseRow, tradeRow] = await Promise.all([
        tx.select({ count: sql<number>`count(*)::int` }).from(auctionRounds).where(eq(auctionRounds.roomId, r.id)),
        tx.select({ count: sql<number>`count(*)::int` }).from(bids).where(eq(bids.roomId, r.id)),
        tx.select({ count: sql<number>`count(*)::int` }).from(purchases).where(eq(purchases.roomId, r.id)),
        tx.select({ count: sql<number>`count(*)::int` }).from(trades).where(eq(trades.roomId, r.id)),
      ]);

      const hasHistory =
        (roundRow[0]?.count ?? 0) > 0 ||
        (bidRow[0]?.count ?? 0) > 0 ||
        (purchaseRow[0]?.count ?? 0) > 0 ||
        (tradeRow[0]?.count ?? 0) > 0;

      if (r.status !== 'WAITING' || hasHistory) {
        throw new AuctionError(
          'This room has auction history and is protected by the retention policy. Use "Archive Room" (owner) or "Remove from My Rooms" instead.',
          409,
        );
      }

      await tx.delete(rooms).where(eq(rooms.id, r.id));
    });

    this.clearRoomTimer(room.id);
    this.clearAdvanceTimer(room.id);
    this.clearHostGraceTimer(room.id);
    this.io?.to(`room:${room.id}`).emit('room:deleted', {
      roomId: room.id,
      roomCode: deletedCode,
      roomName: deletedName,
    });

    return { deleted: true, roomId: room.id, roomCode: deletedCode, roomName: deletedName };
  }

  /** Save a user-submitted character fact or rating dispute report for admin review. */
  async submitCharacterReport(input: {
    characterId: string;
    roomId?: string | null;
    reporterUserId?: number | null;
    reporterName?: string;
    category: 'rating' | 'power_fact' | 'movie_version' | 'weakness' | 'other';
    details: string;
  }) {
    const charMap = await getCharactersMap();
    if (!charMap.has(input.characterId)) {
      throw new AuctionError('Character not found.', 404);
    }
    let validRoomId: string | null = null;
    if (input.roomId) {
      const r = await this.resolveRoomRow(input.roomId);
      if (r) validRoomId = r.id;
    }
    const [inserted] = await db
      .insert(characterReports)
      .values({
        characterId: input.characterId,
        roomId: validRoomId,
        reporterUserId: input.reporterUserId ?? null,
        reporterName: (input.reporterName || 'Player').slice(0, 80),
        category: input.category,
        details: input.details.trim().slice(0, 1200),
        status: 'OPEN',
      })
      .returning();
    return inserted;
  }

  async listCharacterReports() {
    return db
      .select()
      .from(characterReports)
      .orderBy(desc(characterReports.createdAt))
      .limit(100);
  }

  async reconcileIfExpired(roomId: string): Promise<void> {
    const rows = await db
      .select({ id: rooms.id, status: rooms.status })
      .from(rooms)
      .where(eq(rooms.id, roomId))
      .limit(1);
    const room = rows[0];
    if (!room || room.status !== 'LIVE') return;

    const activeRounds = await db
      .select()
      .from(auctionRounds)
      .where(and(eq(auctionRounds.roomId, roomId), eq(auctionRounds.status, 'ACTIVE')))
      .orderBy(desc(auctionRounds.roundNumber))
      .limit(1);

    const round = activeRounds[0];
    if (!round) {
      if (!this.advanceTimers.has(roomId)) {
        await this.advanceOrCompleteRoom(roomId);
      }
      return;
    }

    if (round.endsAt && Date.now() >= round.endsAt.getTime()) {
      await this.finalizeActiveRound(roomId);
    } else if (round.endsAt && !this.roundTimers.has(roomId)) {
      this.scheduleRoundExpiry(roomId, round.endsAt);
    }
  }

  async finalizeActiveRound(roomId: string): Promise<void> {
    this.clearRoomTimer(roomId);
    const charMap = await getCharactersMap();

    const finalized = await db.transaction(async (tx) => {
      const rRows = await tx.select().from(rooms).where(eq(rooms.id, roomId)).for('update');
      const r = rRows[0];
      if (!r || r.status !== 'LIVE') return null;

      const rounds = await tx
        .select()
        .from(auctionRounds)
        .where(and(eq(auctionRounds.roomId, r.id), eq(auctionRounds.status, 'ACTIVE')))
        .orderBy(desc(auctionRounds.roundNumber))
        .limit(1)
        .for('update');

      const round = rounds[0];
      if (!round) return null;

      const characterName = charMap.get(round.characterId)?.name ?? round.characterId;
      const policy = (r.budgetExhaustedPolicy || 'disable_keep_slots') as BudgetExhaustedPolicy;
      const startingBid = Number(r.startingBid);
      const minThreshold = Number(r.minPurseThreshold ?? 0);

      if (round.highestBidderPlayerId !== null) {
        const winnerRows = await tx
          .select()
          .from(roomPlayers)
          .where(eq(roomPlayers.id, round.highestBidderPlayerId))
          .for('update');
        const winner = winnerRows[0];
        const salePrice = roundMoney(Number(round.currentBid));

        if (winner && !winner.isRemoved && Number(winner.purseRemaining) >= salePrice && winner.slotsRemaining > 0) {
          const existingPurchase = await tx
            .select({ id: purchases.id })
            .from(purchases)
            .where(and(eq(purchases.roomId, r.id), eq(purchases.characterId, round.characterId)))
            .limit(1);

          let nextBudgetStatus = winner.budgetStatus;
          if (!existingPurchase.length) {
            await tx.insert(purchases).values({
              roomId: r.id,
              playerId: winner.id,
              characterId: round.characterId,
              auctionRoundId: round.id,
              purchasePrice: salePrice.toFixed(2),
              allocationType: 'auction',
            });

            const nextPurse = roundMoney(Number(winner.purseRemaining) - salePrice);
            const nextSpent = roundMoney(Number(winner.totalSpent) + salePrice);
            const nextSlots = winner.slotsRemaining - 1;
            nextBudgetStatus = computeBudgetStatus(
              nextSlots,
              nextPurse,
              startingBid,
              minThreshold,
              policy,
              winner.budgetStatus,
            );

            await tx
              .update(roomPlayers)
              .set({
                purseRemaining: nextPurse.toFixed(2),
                totalSpent: nextSpent.toFixed(2),
                slotsRemaining: nextSlots,
                budgetStatus: nextBudgetStatus,
              })
              .where(eq(roomPlayers.id, winner.id));

            if (nextBudgetStatus === 'exhausted' || nextBudgetStatus === 'inactive') {
              await tx.insert(auctionEvents).values({
                roomId: r.id,
                actorPlayerId: winner.id,
                eventType: 'PLAYER_BUDGET_DISABLED',
                summary:
                  nextBudgetStatus === 'inactive'
                    ? `${winner.displayName} ran out of budget and exited active bidding.`
                    : `${winner.displayName} can no longer place bids due to remaining budget.`,
                eventData: { displayName: winner.displayName, policy, nextPurse, nextSlots },
              });
            }
          }

          await tx
            .update(auctionRounds)
            .set({
              status: 'SOLD',
              soldPrice: salePrice.toFixed(2),
              winnerPlayerId: winner.id,
              endsAt: null,
            })
            .where(eq(auctionRounds.id, round.id));

          const formattedSale = formatAmount(salePrice, r.currencySymbol, r.displayUnit as DisplayUnit);
          await tx.insert(auctionEvents).values({
            roomId: r.id,
            actorPlayerId: winner.id,
            eventType: 'ROUND_SOLD',
            summary: `${characterName} joined ${winner.displayName}'s team — sold for ${formattedSale}!`,
            eventData: {
              characterId: round.characterId,
              characterName,
              winnerName: winner.displayName,
              soldPrice: salePrice,
            },
          });

          await tx
            .update(rooms)
            .set({ lastActivityAt: new Date() })
            .where(eq(rooms.id, r.id));

          return {
            status: 'SOLD' as const,
            characterId: round.characterId,
            characterName,
            winnerName: winner.displayName,
            soldPrice: salePrice,
            auctionSpeed: (r.auctionSpeed === 'slow' || r.auctionSpeed === 'fast'
              ? r.auctionSpeed
              : 'normal') as AuctionSpeed,
          };
        }
      }

      // Mark UNSOLD
      await tx
        .update(auctionRounds)
        .set({ status: 'UNSOLD', endsAt: null })
        .where(eq(auctionRounds.id, round.id));

      const requeue = r.unsoldRule === 'reauction' && !round.isReauction;
      if (requeue) {
        const queue = Array.isArray(r.reauctionQueueIds) ? [...r.reauctionQueueIds] : [];
        if (!queue.includes(round.characterId)) {
          queue.push(round.characterId);
          await tx
            .update(rooms)
            .set({ reauctionQueueIds: queue, lastActivityAt: new Date() })
            .where(eq(rooms.id, r.id));
        }
      }

      await tx.insert(auctionEvents).values({
        roomId: r.id,
        eventType: 'ROUND_UNSOLD',
        summary: `${characterName} went unsold${requeue ? ' and was added to the re-auction queue' : ''}.`,
        eventData: {
          characterId: round.characterId,
          characterName,
          reauctionQueued: requeue,
        },
      });

      return {
        status: 'UNSOLD' as const,
        characterId: round.characterId,
        characterName,
        auctionSpeed: (r.auctionSpeed === 'slow' || r.auctionSpeed === 'fast'
          ? r.auctionSpeed
          : 'normal') as AuctionSpeed,
      };
    });

    if (finalized) {
      const { auctionSpeed, ...outcome } = finalized;
      // Schedule next round BEFORE emitting state so buildRoomState's reconcileIfExpired cannot race ahead of the transition delay
      this.scheduleNextRound(roomId, auctionSpeed);
      await this.emitRoomState(roomId, 'auction:round_ended', { outcome });
    }
  }

  private async runAutoAllocationIfConfigured(roomId: string): Promise<void> {
    const charMap = await getCharactersMap();
    await db.transaction(async (tx) => {
      const rRows = await tx.select().from(rooms).where(eq(rooms.id, roomId)).for('update');
      const r = rRows[0];
      if (!r || r.budgetExhaustedPolicy !== 'auto_allocate_unsold') return;
      const maxPerPlayer = Math.max(0, r.autoAllocateMaxCount ?? 0);
      if (maxPerPlayer === 0) return;

      const allocPrice = roundMoney(Math.max(0, Number(r.autoAllocatePrice ?? 0)));
      const allowedTiers = new Set(
        Array.isArray(r.autoAllocateTiers) && r.autoAllocateTiers.length > 0
          ? r.autoAllocateTiers
          : ['C', 'B'],
      );
      const allowCombatants = r.allowAutoAllocateCombatants ?? true;

      const allPurchases = await tx
        .select({ characterId: purchases.characterId })
        .from(purchases)
        .where(eq(purchases.roomId, r.id));
      const purchasedIds = new Set(allPurchases.map((p) => p.characterId));

      const poolIds = Array.isArray(r.characterPoolIds) ? r.characterPoolIds : [];
      const candidates = poolIds
        .filter((id) => !purchasedIds.has(id))
        .map((id) => charMap.get(id))
        .filter((c): c is NonNullable<typeof c> => Boolean(c))
        .filter((c) => allowedTiers.has(c.tier))
        .filter((c) => allowCombatants || c.category !== 'Combatant');

      if (!candidates.length) return;

      const playerRows = await tx
        .select()
        .from(roomPlayers)
        .where(eq(roomPlayers.roomId, r.id))
        .orderBy(roomPlayers.joinedAt)
        .for('update');

      let candidateIdx = 0;
      for (const p of playerRows) {
        if (p.isRemoved) continue;
        let slotsLeft = p.slotsRemaining;
        let used = p.autoAllocationsUsed ?? 0;
        let purse = Number(p.purseRemaining);
        let spent = Number(p.totalSpent);

        while (slotsLeft > 0 && used < maxPerPlayer && purse >= allocPrice && candidateIdx < candidates.length) {
          const picked = candidates[candidateIdx++];
          await tx
            .insert(purchases)
            .values({
              roomId: r.id,
              playerId: p.id,
              characterId: picked.id,
              auctionRoundId: null,
              purchasePrice: allocPrice.toFixed(2),
              allocationType: 'auto_allocated',
            })
            .onConflictDoNothing();

          purse = roundMoney(purse - allocPrice);
          spent = roundMoney(spent + allocPrice);
          slotsLeft -= 1;
          used += 1;

          await tx.insert(auctionEvents).values({
            roomId: r.id,
            actorPlayerId: p.id,
            eventType: 'AUTO_ALLOCATED',
            summary: `${picked.name} was auto-allocated to ${p.displayName}'s team for ${formatAmount(allocPrice, r.currencySymbol, r.displayUnit as DisplayUnit)}.`,
            eventData: {
              playerName: p.displayName,
              characterId: picked.id,
              characterName: picked.name,
              price: allocPrice,
            },
          });
        }

        if (slotsLeft !== p.slotsRemaining || used !== (p.autoAllocationsUsed ?? 0)) {
          await tx
            .update(roomPlayers)
            .set({
              slotsRemaining: slotsLeft,
              autoAllocationsUsed: used,
              purseRemaining: purse.toFixed(2),
              totalSpent: spent.toFixed(2),
              budgetStatus: slotsLeft <= 0 ? 'slots_full' : p.budgetStatus,
            })
            .where(eq(roomPlayers.id, p.id));
        }
      }
    });
  }

  async advanceOrCompleteRoom(roomId: string): Promise<void> {
    this.clearAdvanceTimer(roomId);

    const outcome = await db.transaction(async (tx) => {
      const rRows = await tx.select().from(rooms).where(eq(rooms.id, roomId)).for('update');
      const r = rRows[0];
      if (!r || r.status !== 'LIVE') return null;

      const existingActive = await tx
        .select({ id: auctionRounds.id, endsAt: auctionRounds.endsAt })
        .from(auctionRounds)
        .where(and(eq(auctionRounds.roomId, r.id), eq(auctionRounds.status, 'ACTIVE')))
        .limit(1);
      if (existingActive.length > 0) {
        return { kind: 'already_active' as const, endsAt: existingActive[0].endsAt };
      }

      const allPlayers = await tx
        .select({
          slotsRemaining: roomPlayers.slotsRemaining,
          budgetStatus: roomPlayers.budgetStatus,
          purseRemaining: roomPlayers.purseRemaining,
          isRemoved: roomPlayers.isRemoved,
        })
        .from(roomPlayers)
        .where(eq(roomPlayers.roomId, r.id));

      const floor = Math.max(Number(r.startingBid), Number(r.minPurseThreshold ?? 0));
      const anyEligibleBidder = allPlayers.some(
        (p) =>
          !p.isRemoved &&
          p.slotsRemaining > 0 &&
          p.budgetStatus === 'active' &&
          Number(p.purseRemaining) >= floor,
      );
      const anySlotsOpen = allPlayers.some((p) => !p.isRemoved && p.slotsRemaining > 0);

      const poolIds = Array.isArray(r.characterPoolIds) ? r.characterPoolIds : [];
      const queueIds = Array.isArray(r.reauctionQueueIds) ? [...r.reauctionQueueIds] : [];
      const existingPurchases = await tx
        .select({ characterId: purchases.characterId })
        .from(purchases)
        .where(eq(purchases.roomId, r.id));
      const soldCharIds = new Set(existingPurchases.map((p) => p.characterId));

      let nextCharacterId: string | null = null;
      let isReauction = false;
      let nextPoolIndex = r.currentPoolIndex;

      if (anySlotsOpen && anyEligibleBidder) {
        // Permanently skip any character already owned in this room
        while (nextPoolIndex < poolIds.length) {
          const candidateId = poolIds[nextPoolIndex];
          nextPoolIndex += 1;
          if (!soldCharIds.has(candidateId)) {
            nextCharacterId = candidateId;
            break;
          }
        }
        if (!nextCharacterId) {
          while (queueIds.length > 0) {
            const candidateId = queueIds.shift() ?? '';
            if (candidateId && !soldCharIds.has(candidateId)) {
              nextCharacterId = candidateId;
              isReauction = true;
              break;
            }
          }
        }
      }

      if (!nextCharacterId) {
        const reason = !anySlotsOpen
          ? 'All team slots filled'
          : !anyEligibleBidder
            ? 'No remaining eligible bidders'
            : 'Character pool completed';

        await tx
          .update(rooms)
          .set({ status: 'COMPLETED', pausedRemainingMs: null, lastActivityAt: new Date() })
          .where(eq(rooms.id, r.id));
        await tx.insert(auctionEvents).values({
          roomId: r.id,
          eventType: 'AUCTION_COMPLETED',
          summary: `Auction completed — ${reason.toLowerCase()}.`,
          eventData: { reason },
        });
        return { kind: 'completed' as const };
      }

      const maxRoundRes = await tx
        .select({ maxNum: sql<number>`coalesce(max(${auctionRounds.roundNumber}), 0)` })
        .from(auctionRounds)
        .where(eq(auctionRounds.roomId, r.id));
      const nextRoundNumber = Number(maxRoundRes[0]?.maxNum ?? 0) + 1;
      const endsAt = new Date(Date.now() + r.countdownSeconds * 1000);

      await tx.insert(auctionRounds).values({
        roomId: r.id,
        roundNumber: nextRoundNumber,
        characterId: nextCharacterId,
        status: 'ACTIVE',
        startingPrice: r.startingBid,
        currentBid: r.startingBid,
        highestBidderPlayerId: null,
        passedPlayerIds: [],
        startedAt: new Date(),
        endsAt,
        isReauction,
      });

      await tx
        .update(rooms)
        .set({
          currentPoolIndex: nextPoolIndex,
          reauctionQueueIds: queueIds,
          lastActivityAt: new Date(),
        })
        .where(eq(rooms.id, r.id));

      return { kind: 'started' as const, endsAt };
    });

    if (!outcome) return;
    if (outcome.kind === 'started' || outcome.kind === 'already_active') {
      this.scheduleRoundExpiry(roomId, outcome.endsAt);
      if (outcome.kind === 'started') {
        await this.emitRoomState(roomId, 'auction:round_started');
      }
    } else if (outcome.kind === 'completed') {
      await this.runAutoAllocationIfConfigured(roomId).catch((err) => {
        console.error(`Auto-allocation error in room ${roomId}:`, err);
      });
      await this.emitRoomState(roomId, 'auction:completed');
    }
  }

  async setPlayerConnection(roomId: string, userId: number, status: 'online' | 'offline'): Promise<void> {
    const existingRows = await db
      .select({
        id: roomPlayers.id,
        connectionStatus: roomPlayers.connectionStatus,
        isRemoved: roomPlayers.isRemoved,
        disconnectCount: roomPlayers.disconnectCount,
      })
      .from(roomPlayers)
      .where(and(eq(roomPlayers.roomId, roomId), eq(roomPlayers.userId, userId)))
      .limit(1);

    const existing = existingRows[0];
    if (!existing || existing.isRemoved) return;

    if (status === 'offline' && existing.connectionStatus !== 'offline') {
      await db
        .update(roomPlayers)
        .set({
          connectionStatus: 'offline',
          disconnectCount: (existing.disconnectCount ?? 0) + 1,
          lastDisconnectedAt: new Date(),
        })
        .where(eq(roomPlayers.id, existing.id));
    } else if (status === 'online' && existing.connectionStatus !== 'online') {
      await db
        .update(roomPlayers)
        .set({ connectionStatus: 'online' })
        .where(eq(roomPlayers.id, existing.id));
    }

    const rRows = await db
      .select({
        hostUserId: rooms.hostUserId,
        status: rooms.status,
        hostGraceSeconds: rooms.hostGraceSeconds,
      })
      .from(rooms)
      .where(eq(rooms.id, roomId))
      .limit(1);
    const room = rRows[0];
    if (room && room.hostUserId === userId) {
      if (status === 'online') {
        this.clearHostGraceTimer(roomId);
      } else if (room.status === 'LIVE' || room.status === 'PAUSED') {
        this.scheduleAutoHostSuccession(roomId, room.hostGraceSeconds ?? 30);
      }
    }

    await this.emitRoomState(roomId);
  }

  // ==================== PLAYER-TO-PLAYER TRADING ENGINE ====================

  private async expireStaleTrades(roomId: string): Promise<void> {
    await db
      .update(trades)
      .set({ status: 'EXPIRED', respondedAt: new Date() })
      .where(
        and(
          eq(trades.roomId, roomId),
          eq(trades.status, 'PENDING'),
          sql`${trades.expiresAt} <= NOW()`,
        ),
      );
  }

  async proposeTrade(
    roomId: string,
    actorUserId: number,
    input: {
      recipientPlayerId: number;
      offeredCharacterIds: string[];
      requestedCharacterIds: string[];
      offeredCurrency?: number;
      requestedCurrency?: number;
      message?: string;
      onBehalfOfPlayerId?: number;
    },
  ): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);
    await this.expireStaleTrades(room.id);

    const offeredChars = uniqueSortedIds(input.offeredCharacterIds);
    const requestedChars = uniqueSortedIds(input.requestedCharacterIds);
    const offeredCurrency = roundMoney(Math.max(0, Number(input.offeredCurrency ?? 0)));
    const requestedCurrency = roundMoney(Math.max(0, Number(input.requestedCurrency ?? 0)));
    const cleanMessage = input.message?.trim().slice(0, 180) || null;

    if (
      offeredChars.length === 0 &&
      requestedChars.length === 0 &&
      offeredCurrency <= 0 &&
      requestedCurrency <= 0
    ) {
      throw new AuctionError('Include at least one character or currency amount in your offer.');
    }

    const overlap = offeredChars.filter((id) => requestedChars.includes(id));
    if (overlap.length > 0) {
      throw new AuctionError('The same character cannot be on both sides of a trade.');
    }

    const tradeSummary = await db.transaction(async (tx) => {
      const rRows = await tx.select().from(rooms).where(eq(rooms.id, room.id)).for('update');
      const r = rRows[0];
      if (!r) throw new AuctionError('Room not found.', 404);
      if (!r.tradingEnabled) {
        throw new AuctionError('Player-to-player trading is disabled in this room.', 403);
      }
      if (r.status !== 'LIVE' && r.status !== 'PAUSED') {
        throw new AuctionError('Trading is only open during a live or paused auction before finalization.', 409);
      }

      let proposerRow: typeof roomPlayers.$inferSelect | undefined;
      if (input.onBehalfOfPlayerId && r.sharedDeviceMode && hasModeratorRights(r, actorUserId)) {
        const rows = await tx
          .select()
          .from(roomPlayers)
          .where(and(eq(roomPlayers.roomId, r.id), eq(roomPlayers.id, input.onBehalfOfPlayerId)))
          .limit(1);
        proposerRow = rows[0];
      } else {
        const rows = await tx
          .select()
          .from(roomPlayers)
          .where(and(eq(roomPlayers.roomId, r.id), eq(roomPlayers.userId, actorUserId)))
          .limit(1);
        proposerRow = rows[0];
      }
      if (!proposerRow || proposerRow.isRemoved) {
        throw new AuctionError('Only active players in this room can propose trades.', 403);
      }

      const recipientRows = await tx
        .select()
        .from(roomPlayers)
        .where(and(eq(roomPlayers.roomId, r.id), eq(roomPlayers.id, input.recipientPlayerId)))
        .limit(1);
      const recipientRow = recipientRows[0];
      if (!recipientRow || recipientRow.isRemoved) {
        throw new AuctionError('Recipient player is not active in this room.', 404);
      }
      if (recipientRow.id === proposerRow.id) {
        throw new AuctionError('You cannot propose a trade with yourself.');
      }

      const allPurchases = await tx
        .select()
        .from(purchases)
        .where(eq(purchases.roomId, r.id));

      const proposerOwned = allPurchases
        .filter((p) => p.playerId === proposerRow!.id)
        .map((p) => p.characterId);
      const recipientOwned = allPurchases
        .filter((p) => p.playerId === recipientRow.id)
        .map((p) => p.characterId);

      for (const cid of offeredChars) {
        if (!proposerOwned.includes(cid)) {
          throw new AuctionError('You can only offer characters that you currently own.');
        }
      }
      for (const cid of requestedChars) {
        if (!recipientOwned.includes(cid)) {
          throw new AuctionError(`${recipientRow.displayName} does not own one of the requested characters.`);
        }
      }

      const proposerPurse = Number(proposerRow.purseRemaining);
      const recipientPurse = Number(recipientRow.purseRemaining);
      if (offeredCurrency > proposerPurse) {
        throw new AuctionError(
          `Insufficient purse to offer ${formatAmount(offeredCurrency, r.currencySymbol, r.displayUnit as DisplayUnit)}.`,
        );
      }
      if (requestedCurrency > recipientPurse) {
        throw new AuctionError(
          `${recipientRow.displayName} does not have enough purse for that requested amount.`,
        );
      }

      // Check slot limits after swap
      const proposerAfterCount = proposerOwned.length - offeredChars.length + requestedChars.length;
      const recipientAfterCount = recipientOwned.length - requestedChars.length + offeredChars.length;
      if (proposerAfterCount > r.characterSlots) {
        throw new AuctionError(`This trade would exceed your team limit of ${r.characterSlots} characters.`);
      }
      if (recipientAfterCount > r.characterSlots) {
        throw new AuctionError(
          `This trade would exceed ${recipientRow.displayName}'s team limit of ${r.characterSlots} characters.`,
        );
      }

      // Prevent duplicate identical pending offers and double-offering locked characters
      const activePending = await tx
        .select({
          id: trades.id,
          recipientPlayerId: trades.recipientPlayerId,
          offeredCharacterIds: trades.offeredCharacterIds,
          requestedCharacterIds: trades.requestedCharacterIds,
          offeredCurrency: trades.offeredCurrency,
          requestedCurrency: trades.requestedCurrency,
        })
        .from(trades)
        .where(
          and(
            eq(trades.roomId, r.id),
            eq(trades.status, 'PENDING'),
            eq(trades.proposerPlayerId, proposerRow.id),
          ),
        );
      for (const existing of activePending) {
        const locked = Array.isArray(existing.offeredCharacterIds) ? existing.offeredCharacterIds : [];
        const existingReq = Array.isArray(existing.requestedCharacterIds) ? existing.requestedCharacterIds : [];
        const samePayload =
          existing.recipientPlayerId === recipientRow.id &&
          uniqueSortedIds(locked).join(',') === offeredChars.join(',') &&
          uniqueSortedIds(existingReq).join(',') === requestedChars.join(',') &&
          roundMoney(Number(existing.offeredCurrency)) === offeredCurrency &&
          roundMoney(Number(existing.requestedCurrency)) === requestedCurrency;
        if (samePayload) {
          throw new AuctionError(
            'An identical pending trade offer already exists. Cancel it before sending again.',
            409,
          );
        }
        if (offeredChars.length > 0 && offeredChars.some((cid) => locked.includes(cid))) {
          throw new AuctionError(
            'One of your offered characters is already locked in a pending outgoing trade. Cancel that offer first.',
            409,
          );
        }
      }

      const expirySeconds = Math.min(900, Math.max(30, r.tradeExpirySeconds ?? 180));
      const expiresAt = new Date(Date.now() + expirySeconds * 1000);
      const proposerSnapshotHash = computeTradeSnapshotHash(proposerPurse, offeredChars);
      const recipientSnapshotHash = computeTradeSnapshotHash(recipientPurse, requestedChars);

      const inserted = await tx
        .insert(trades)
        .values({
          roomId: r.id,
          proposerPlayerId: proposerRow.id,
          recipientPlayerId: recipientRow.id,
          offeredCharacterIds: offeredChars,
          requestedCharacterIds: requestedChars,
          offeredCurrency: offeredCurrency.toFixed(2),
          requestedCurrency: requestedCurrency.toFixed(2),
          status: 'PENDING',
          proposerSnapshotHash,
          recipientSnapshotHash,
          message: cleanMessage,
          expiresAt,
        })
        .returning({ id: trades.id });

      await tx.insert(auctionEvents).values({
        roomId: r.id,
        actorPlayerId: proposerRow.id,
        eventType: 'TRADE_PROPOSED',
        summary: `${proposerRow.displayName} sent a trade offer to ${recipientRow.displayName}.`,
        eventData: {
          tradeId: inserted[0].id,
          proposerName: proposerRow.displayName,
          recipientName: recipientRow.displayName,
          offeredCount: offeredChars.length,
          requestedCount: requestedChars.length,
          offeredCurrency,
          requestedCurrency,
        },
      });

      return {
        tradeId: inserted[0].id,
        proposerName: proposerRow.displayName,
        recipientName: recipientRow.displayName,
        proposerPlayerId: proposerRow.id,
        recipientPlayerId: recipientRow.id,
      };
    });

    if (this.io) {
      this.io.to(`room:${room.id}`).emit('trade:updated', {
        kind: 'proposed',
        ...tradeSummary,
      });
    }
    await this.emitRoomState(room.id);
    return this.buildRoomState(room.id, actorUserId);
  }

  async respondToTrade(
    roomId: string,
    actorUserId: number,
    tradeId: string,
    action: 'accept' | 'reject' | 'cancel' | 'counter',
    counterInput?: {
      offeredCharacterIds: string[];
      requestedCharacterIds: string[];
      offeredCurrency?: number;
      requestedCurrency?: number;
      message?: string;
      onBehalfOfPlayerId?: number;
    },
    onBehalfOfPlayerId?: number,
  ): Promise<RoomStateSnapshot> {
    const room = await this.resolveRoomRow(roomId);
    if (!room) throw new AuctionError('Room not found.', 404);
    await this.expireStaleTrades(room.id);

    const charMap = await getCharactersMap();
    const outcome = await db.transaction(async (tx) => {
      const rRows = await tx.select().from(rooms).where(eq(rooms.id, room.id)).for('update');
      const r = rRows[0];
      if (!r) throw new AuctionError('Room not found.', 404);

      const tRows = await tx
        .select()
        .from(trades)
        .where(and(eq(trades.id, tradeId), eq(trades.roomId, r.id)))
        .limit(1)
        .for('update');
      const trade = tRows[0];
      if (!trade) throw new AuctionError('Trade offer not found.', 404);
      if (trade.status !== 'PENDING') {
        throw new AuctionError(`This trade offer is already ${trade.status.toLowerCase()}.`, 409);
      }
      if (trade.expiresAt.getTime() <= Date.now()) {
        await tx
          .update(trades)
          .set({ status: 'EXPIRED', respondedAt: new Date() })
          .where(eq(trades.id, trade.id));
        throw new AuctionError('This trade offer has expired.', 409);
      }

      // Lock both players in ascending ID order to prevent deadlocks
      const lockIds = [trade.proposerPlayerId, trade.recipientPlayerId].sort((a, b) => a - b);
      const lockedPlayers = await tx
        .select()
        .from(roomPlayers)
        .where(and(eq(roomPlayers.roomId, r.id), inArray(roomPlayers.id, lockIds)))
        .for('update');

      const proposer = lockedPlayers.find((p) => p.id === trade.proposerPlayerId);
      const recipient = lockedPlayers.find((p) => p.id === trade.recipientPlayerId);
      if (!proposer || !recipient) {
        throw new AuctionError('One of the trading players is no longer available.', 404);
      }

      const effectiveOnBehalf = counterInput?.onBehalfOfPlayerId ?? onBehalfOfPlayerId;
      let actorPlayer: typeof roomPlayers.$inferSelect | undefined;
      if (effectiveOnBehalf && r.sharedDeviceMode && hasModeratorRights(r, actorUserId)) {
        actorPlayer = lockedPlayers.find((p) => p.id === effectiveOnBehalf);
      } else {
        actorPlayer = lockedPlayers.find((p) => p.userId === actorUserId);
      }
      if (!actorPlayer || actorPlayer.isRemoved) {
        throw new AuctionError('You are not authorized to respond to this trade.', 403);
      }

      if (action === 'cancel') {
        if (actorPlayer.id !== proposer.id) {
          throw new AuctionError('Only the sender can cancel a pending trade offer.', 403);
        }
        await tx
          .update(trades)
          .set({ status: 'CANCELLED', respondedAt: new Date() })
          .where(eq(trades.id, trade.id));
        await tx.insert(auctionEvents).values({
          roomId: r.id,
          actorPlayerId: actorPlayer.id,
          eventType: 'TRADE_CANCELLED',
          summary: `${actorPlayer.displayName} cancelled their trade offer to ${recipient.displayName}.`,
          eventData: { tradeId: trade.id, actorName: actorPlayer.displayName },
        });
        return { kind: 'cancelled' as const, tradeId: trade.id };
      }

      if (actorPlayer.id !== recipient.id) {
        throw new AuctionError('Only the recipient can accept, reject, or counter this trade offer.', 403);
      }

      if (action === 'reject') {
        await tx
          .update(trades)
          .set({ status: 'REJECTED', respondedAt: new Date() })
          .where(eq(trades.id, trade.id));
        await tx.insert(auctionEvents).values({
          roomId: r.id,
          actorPlayerId: actorPlayer.id,
          eventType: 'TRADE_REJECTED',
          summary: `${actorPlayer.displayName} declined ${proposer.displayName}'s trade offer.`,
          eventData: { tradeId: trade.id, actorName: actorPlayer.displayName },
        });
        return { kind: 'rejected' as const, tradeId: trade.id };
      }

      if (!r.tradingEnabled) {
        throw new AuctionError('Trading is disabled in this room.', 403);
      }
      if (r.status !== 'LIVE' && r.status !== 'PAUSED') {
        throw new AuctionError('Trading closed because the auction is no longer active.', 409);
      }
      if (proposer.isRemoved || recipient.isRemoved) {
        await tx
          .update(trades)
          .set({ status: 'CANCELLED', respondedAt: new Date() })
          .where(eq(trades.id, trade.id));
        throw new AuctionError('One of the players has been removed from this room.', 409);
      }

      if (action === 'counter') {
        if (!counterInput) {
          throw new AuctionError('Counter-offer terms are required.');
        }
        const nextOfferedChars = uniqueSortedIds(counterInput.offeredCharacterIds);
        const nextRequestedChars = uniqueSortedIds(counterInput.requestedCharacterIds);
        const nextOfferedCurr = roundMoney(Math.max(0, Number(counterInput.offeredCurrency ?? 0)));
        const nextRequestedCurr = roundMoney(Math.max(0, Number(counterInput.requestedCurrency ?? 0)));

        if (
          nextOfferedChars.length === 0 &&
          nextRequestedChars.length === 0 &&
          nextOfferedCurr <= 0 &&
          nextRequestedCurr <= 0
        ) {
          throw new AuctionError('Counter-offer must include at least one character or currency amount.');
        }

        const counterOverlap = nextOfferedChars.filter((id) => nextRequestedChars.includes(id));
        if (counterOverlap.length > 0) {
          throw new AuctionError('The same character cannot be on both sides of a counter-offer.');
        }

        const allPurchases = await tx.select().from(purchases).where(eq(purchases.roomId, r.id));
        const myOwned = allPurchases.filter((p) => p.playerId === recipient.id).map((p) => p.characterId);
        const theirOwned = allPurchases.filter((p) => p.playerId === proposer.id).map((p) => p.characterId);

        for (const cid of nextOfferedChars) {
          if (!myOwned.includes(cid)) {
            throw new AuctionError('You can only offer characters currently on your team.');
          }
        }
        for (const cid of nextRequestedChars) {
          if (!theirOwned.includes(cid)) {
            throw new AuctionError(`${proposer.displayName} does not own one of the requested characters.`);
          }
        }

        const myPurse = Number(recipient.purseRemaining);
        const theirPurse = Number(proposer.purseRemaining);
        if (nextOfferedCurr > myPurse || nextRequestedCurr > theirPurse) {
          throw new AuctionError('Currency amount exceeds one of the players’ remaining purses.');
        }
        const myAfter = myOwned.length - nextOfferedChars.length + nextRequestedChars.length;
        const theirAfter = theirOwned.length - nextRequestedChars.length + nextOfferedChars.length;
        if (myAfter > r.characterSlots || theirAfter > r.characterSlots) {
          throw new AuctionError(`Counter-offer would exceed the ${r.characterSlots}-character team limit.`);
        }

        await tx
          .update(trades)
          .set({ status: 'COUNTERED', respondedAt: new Date() })
          .where(eq(trades.id, trade.id));

        const expirySeconds = Math.min(900, Math.max(30, r.tradeExpirySeconds ?? 180));
        const created = await tx
          .insert(trades)
          .values({
            roomId: r.id,
            proposerPlayerId: recipient.id,
            recipientPlayerId: proposer.id,
            offeredCharacterIds: nextOfferedChars,
            requestedCharacterIds: nextRequestedChars,
            offeredCurrency: nextOfferedCurr.toFixed(2),
            requestedCurrency: nextRequestedCurr.toFixed(2),
            status: 'PENDING',
            parentTradeId: trade.id,
            proposerSnapshotHash: computeTradeSnapshotHash(myPurse, nextOfferedChars),
            recipientSnapshotHash: computeTradeSnapshotHash(theirPurse, nextRequestedChars),
            message: counterInput.message?.trim().slice(0, 180) || null,
            expiresAt: new Date(Date.now() + expirySeconds * 1000),
          })
          .returning({ id: trades.id });

        await tx.insert(auctionEvents).values({
          roomId: r.id,
          actorPlayerId: recipient.id,
          eventType: 'TRADE_COUNTERED',
          summary: `${recipient.displayName} sent a counter-offer to ${proposer.displayName}.`,
          eventData: {
            tradeId: created[0].id,
            parentTradeId: trade.id,
            actorName: recipient.displayName,
            otherName: proposer.displayName,
          },
        });
        return { kind: 'countered' as const, tradeId: created[0].id };
      }

      // action === 'accept' — ATOMIC SWAP
      const offeredChars = uniqueSortedIds(trade.offeredCharacterIds);
      const requestedChars = uniqueSortedIds(trade.requestedCharacterIds);
      const offeredCurrency = roundMoney(Number(trade.offeredCurrency));
      const requestedCurrency = roundMoney(Number(trade.requestedCurrency));

      const allPurchases = await tx
        .select()
        .from(purchases)
        .where(eq(purchases.roomId, r.id))
        .for('update');

      const proposerOwned = allPurchases
        .filter((p) => p.playerId === proposer.id)
        .map((p) => p.characterId);
      const recipientOwned = allPurchases
        .filter((p) => p.playerId === recipient.id)
        .map((p) => p.characterId);

      // Re-verify exact ownership
      const ownershipValid =
        offeredChars.every((cid) => proposerOwned.includes(cid)) &&
        requestedChars.every((cid) => recipientOwned.includes(cid));

      if (!ownershipValid) {
        await tx
          .update(trades)
          .set({ status: 'STALE', respondedAt: new Date() })
          .where(eq(trades.id, trade.id));
        throw new AuctionError('Trade became invalid because character ownership changed.', 409);
      }

      const proposerPurse = roundMoney(Number(proposer.purseRemaining));
      const recipientPurse = roundMoney(Number(recipient.purseRemaining));

      // Verify snapshot hashes (detect purse or ownership mutation since proposal)
      const currentProposerHash = computeTradeSnapshotHash(proposerPurse, offeredChars);
      const currentRecipientHash = computeTradeSnapshotHash(recipientPurse, requestedChars);
      if (
        currentProposerHash !== trade.proposerSnapshotHash ||
        currentRecipientHash !== trade.recipientSnapshotHash
      ) {
        await tx
          .update(trades)
          .set({ status: 'STALE', respondedAt: new Date() })
          .where(eq(trades.id, trade.id));
        throw new AuctionError(
          'This trade offer is stale because one player’s purse changed after the offer was sent.',
          409,
        );
      }

      const nextProposerPurse = roundMoney(proposerPurse - offeredCurrency + requestedCurrency);
      const nextRecipientPurse = roundMoney(recipientPurse - requestedCurrency + offeredCurrency);
      if (nextProposerPurse < 0 || nextRecipientPurse < 0) {
        await tx
          .update(trades)
          .set({ status: 'STALE', respondedAt: new Date() })
          .where(eq(trades.id, trade.id));
        throw new AuctionError('Insufficient remaining purse to complete this trade.', 409);
      }

      const nextProposerCount = proposerOwned.length - offeredChars.length + requestedChars.length;
      const nextRecipientCount = recipientOwned.length - requestedChars.length + offeredChars.length;
      if (nextProposerCount > r.characterSlots || nextRecipientCount > r.characterSlots) {
        await tx
          .update(trades)
          .set({ status: 'STALE', respondedAt: new Date() })
          .where(eq(trades.id, trade.id));
        throw new AuctionError(`Trade exceeds the ${r.characterSlots}-character team limit.`, 409);
      }

      // 1. Transfer ownership atomically
      if (offeredChars.length > 0) {
        await tx
          .update(purchases)
          .set({ playerId: recipient.id })
          .where(
            and(
              eq(purchases.roomId, r.id),
              eq(purchases.playerId, proposer.id),
              inArray(purchases.characterId, offeredChars),
            ),
          );
      }
      if (requestedChars.length > 0) {
        await tx
          .update(purchases)
          .set({ playerId: proposer.id })
          .where(
            and(
              eq(purchases.roomId, r.id),
              eq(purchases.playerId, recipient.id),
              inArray(purchases.characterId, requestedChars),
            ),
          );
      }

      // 2. Adjust purses, totalSpent, slotsRemaining, and budgetStatus symmetrically
      const policy = (r.budgetExhaustedPolicy || 'disable_keep_slots') as BudgetExhaustedPolicy;
      const startingBid = Number(r.startingBid);
      const minThreshold = Number(r.minPurseThreshold ?? 0);

      const nextProposerSpent = roundMoney(
        Math.max(0, Number(proposer.totalSpent) + offeredCurrency - requestedCurrency),
      );
      const nextRecipientSpent = roundMoney(
        Math.max(0, Number(recipient.totalSpent) + requestedCurrency - offeredCurrency),
      );
      const nextProposerSlots = r.characterSlots - nextProposerCount;
      const nextRecipientSlots = r.characterSlots - nextRecipientCount;

      const nextProposerBudget = computeBudgetStatus(
        nextProposerSlots,
        nextProposerPurse,
        startingBid,
        minThreshold,
        policy,
        proposer.budgetStatus,
      );
      const nextRecipientBudget = computeBudgetStatus(
        nextRecipientSlots,
        nextRecipientPurse,
        startingBid,
        minThreshold,
        policy,
        recipient.budgetStatus,
      );

      await tx
        .update(roomPlayers)
        .set({
          purseRemaining: nextProposerPurse.toFixed(2),
          totalSpent: nextProposerSpent.toFixed(2),
          slotsRemaining: nextProposerSlots,
          budgetStatus: nextProposerBudget,
        })
        .where(eq(roomPlayers.id, proposer.id));

      await tx
        .update(roomPlayers)
        .set({
          purseRemaining: nextRecipientPurse.toFixed(2),
          totalSpent: nextRecipientSpent.toFixed(2),
          slotsRemaining: nextRecipientSlots,
          budgetStatus: nextRecipientBudget,
        })
        .where(eq(roomPlayers.id, recipient.id));

      // 3. Mark this trade ACCEPTED
      await tx
        .update(trades)
        .set({ status: 'ACCEPTED', respondedAt: new Date() })
        .where(eq(trades.id, trade.id));

      // 4. Mark any other overlapping pending trades for either player as STALE
      await tx
        .update(trades)
        .set({ status: 'STALE', respondedAt: new Date() })
        .where(
          and(
            eq(trades.roomId, r.id),
            eq(trades.status, 'PENDING'),
            sql`${trades.id} <> ${trade.id}`,
            or(
              eq(trades.proposerPlayerId, proposer.id),
              eq(trades.recipientPlayerId, proposer.id),
              eq(trades.proposerPlayerId, recipient.id),
              eq(trades.recipientPlayerId, recipient.id),
            ),
          ),
        );

      const offeredLabels = offeredChars.map((cid) => charMap.get(cid)?.name ?? cid);
      const requestedLabels = requestedChars.map((cid) => charMap.get(cid)?.name ?? cid);
      const parts: string[] = [];
      if (offeredLabels.length > 0) parts.push(offeredLabels.join(', '));
      if (offeredCurrency > 0)
        parts.push(formatAmount(offeredCurrency, r.currencySymbol, r.displayUnit as DisplayUnit));
      const giveText = parts.join(' + ') || 'nothing';
      const rParts: string[] = [];
      if (requestedLabels.length > 0) rParts.push(requestedLabels.join(', '));
      if (requestedCurrency > 0)
        rParts.push(formatAmount(requestedCurrency, r.currencySymbol, r.displayUnit as DisplayUnit));
      const getText = rParts.join(' + ') || 'nothing';

      await tx.insert(auctionEvents).values({
        roomId: r.id,
        actorPlayerId: recipient.id,
        eventType: 'TRADE_COMPLETED',
        summary: `Trade completed! ${proposer.displayName} sent ${giveText} to ${recipient.displayName} for ${getText}.`,
        eventData: {
          tradeId: trade.id,
          proposerName: proposer.displayName,
          recipientName: recipient.displayName,
          offeredCharacterIds: offeredChars,
          requestedCharacterIds: requestedChars,
          offeredCurrency,
          requestedCurrency,
        },
      });

      await tx
        .update(rooms)
        .set({ lastActivityAt: new Date() })
        .where(eq(rooms.id, r.id));

      return {
        kind: 'completed' as const,
        tradeId: trade.id,
        proposerPlayerId: proposer.id,
        recipientPlayerId: recipient.id,
        proposerName: proposer.displayName,
        recipientName: recipient.displayName,
        offeredLabels,
        requestedLabels,
        offeredCurrency,
        requestedCurrency,
      };
    });

    if (this.io) {
      if (outcome.kind === 'completed') {
        this.io.to(`room:${room.id}`).emit('trade:completed', outcome);
      } else {
        this.io.to(`room:${room.id}`).emit('trade:updated', outcome);
      }
    }
    await this.emitRoomState(room.id);
    return this.buildRoomState(room.id, actorUserId);
  }

  async buildRoomState(roomId: string, viewerUserId: number | null): Promise<RoomStateSnapshot> {
    await this.reconcileIfExpired(roomId);
    await this.expireStaleTrades(roomId);
    const charMap = await getCharactersMap();

    const roomRows = await db.select().from(rooms).where(eq(rooms.id, roomId)).limit(1);
    const r = roomRows[0];
    if (!r) throw new AuctionError('Room not found.', 404);

    const playerRows = await db
      .select()
      .from(roomPlayers)
      .where(eq(roomPlayers.roomId, r.id))
      .orderBy(roomPlayers.joinedAt);

    const purchaseRows = await db
      .select()
      .from(purchases)
      .where(eq(purchases.roomId, r.id))
      .orderBy(purchases.purchasedAt);

    const allBidCounts = await db
      .select({
        playerId: bids.playerId,
        cnt: sql<number>`count(*)::int`,
      })
      .from(bids)
      .where(eq(bids.roomId, r.id))
      .groupBy(bids.playerId);

    const bidCountMap = new Map<number, number>();
    for (const row of allBidCounts) {
      bidCountMap.set(row.playerId, Number(row.cnt ?? 0));
    }

    const tradeRows = await db
      .select()
      .from(trades)
      .where(eq(trades.roomId, r.id))
      .orderBy(desc(trades.createdAt))
      .limit(80);

    const tradeCountMap = new Map<number, number>();
    for (const tr of tradeRows) {
      tradeCountMap.set(tr.proposerPlayerId, (tradeCountMap.get(tr.proposerPlayerId) ?? 0) + 1);
      tradeCountMap.set(tr.recipientPlayerId, (tradeCountMap.get(tr.recipientPlayerId) ?? 0) + 1);
    }

    const purchasesByPlayer = new Map<
      number,
      Array<{
        characterId: string;
        purchasePrice: number;
        allocationType: 'auction' | 'auto_allocated';
        purchasedAt: string;
      }>
    >();
    for (const p of purchaseRows) {
      const list = purchasesByPlayer.get(p.playerId) ?? [];
      list.push({
        characterId: p.characterId,
        purchasePrice: Number(p.purchasePrice),
        allocationType: p.allocationType === 'auto_allocated' ? 'auto_allocated' : 'auction',
        purchasedAt: p.purchasedAt.toISOString(),
      });
      purchasesByPlayer.set(p.playerId, list);
    }

    const playerNameMap = new Map<number, { name: string; color: string }>();
    const players: RoomPlayerSnapshot[] = playerRows.map((p) => {
      playerNameMap.set(p.id, { name: p.displayName, color: p.avatarColor });
      const myPurchases = purchasesByPlayer.get(p.id) ?? [];
      const derivedRole: PlayerRole = p.isHost
        ? 'primary_host'
        : r.coHostUserId !== null && p.userId === r.coHostUserId
          ? 'co_host'
          : ((p.role as PlayerRole) || 'player');
      return {
        id: p.id,
        userId: p.userId,
        displayName: p.displayName,
        avatarColor: p.avatarColor,
        purseRemaining: Number(p.purseRemaining),
        totalSpent: Number(p.totalSpent),
        slotsRemaining: p.slotsRemaining,
        readyStatus: p.readyStatus,
        connectionStatus: p.connectionStatus === 'offline' ? 'offline' : 'online',
        isHost: p.isHost,
        role: derivedRole,
        budgetStatus: (p.budgetStatus || 'active') as BudgetStatus,
        autoAllocationsUsed: p.autoAllocationsUsed ?? 0,
        isRemoved: p.isRemoved ?? false,
        removedAt: p.removedAt ? p.removedAt.toISOString() : null,
        removedReason: p.removedReason ?? null,
        disconnectCount: p.disconnectCount ?? 0,
        lastDisconnectedAt: p.lastDisconnectedAt ? p.lastDisconnectedAt.toISOString() : null,
        bidCount: bidCountMap.get(p.id) ?? 0,
        tradeCount: tradeCountMap.get(p.id) ?? 0,
        purchasedCharacterIds: myPurchases.map((m) => m.characterId),
        purchases: myPurchases,
      };
    });

    const mappedTrades: TradeOfferSnapshot[] = tradeRows.map((t) => {
      const prop = playerNameMap.get(t.proposerPlayerId);
      const rec = playerNameMap.get(t.recipientPlayerId);
      return {
        id: t.id,
        roomId: t.roomId,
        proposerPlayerId: t.proposerPlayerId,
        proposerName: prop?.name ?? 'Player',
        proposerAvatarColor: prop?.color ?? '#9B6DFF',
        recipientPlayerId: t.recipientPlayerId,
        recipientName: rec?.name ?? 'Player',
        recipientAvatarColor: rec?.color ?? '#32D5F5',
        offeredCharacterIds: Array.isArray(t.offeredCharacterIds) ? t.offeredCharacterIds : [],
        requestedCharacterIds: Array.isArray(t.requestedCharacterIds) ? t.requestedCharacterIds : [],
        offeredCurrency: Number(t.offeredCurrency),
        requestedCurrency: Number(t.requestedCurrency),
        status: t.status as TradeStatus,
        parentTradeId: t.parentTradeId ?? null,
        message: t.message ?? null,
        expiresAt: t.expiresAt.toISOString(),
        respondedAt: t.respondedAt ? t.respondedAt.toISOString() : null,
        createdAt: t.createdAt.toISOString(),
      };
    });
    const pendingTrades = mappedTrades.filter((t) => t.status === 'PENDING');
    const tradeHistory = mappedTrades.filter((t) => t.status !== 'PENDING');

    const allRoundRows = await db
      .select()
      .from(auctionRounds)
      .where(eq(auctionRounds.roomId, r.id))
      .orderBy(desc(auctionRounds.roundNumber));

    const activeRow = allRoundRows.find((rd) => rd.status === 'ACTIVE' || rd.status === 'PAUSED') ?? null;
    const completedRows = allRoundRows.filter((rd) => rd.status === 'SOLD' || rd.status === 'UNSOLD');
    const completedRow = completedRows[0] ?? null;

    const toRoundSnapshot = (row: typeof auctionRounds.$inferSelect | null): AuctionRoundSnapshot | null => {
      if (!row) return null;
      const highest = row.highestBidderPlayerId ? playerNameMap.get(row.highestBidderPlayerId) : null;
      const winner = row.winnerPlayerId ? playerNameMap.get(row.winnerPlayerId) : null;
      return {
        id: row.id,
        roundNumber: row.roundNumber,
        characterId: row.characterId,
        character: charMap.get(row.characterId) ?? null,
        status: row.status as RoundStatus,
        startingPrice: Number(row.startingPrice),
        currentBid: Number(row.currentBid),
        highestBidderPlayerId: row.highestBidderPlayerId,
        highestBidderName: highest?.name ?? null,
        passedPlayerIds: Array.isArray(row.passedPlayerIds) ? row.passedPlayerIds : [],
        startedAt: row.startedAt.toISOString(),
        endsAt: row.endsAt ? row.endsAt.toISOString() : null,
        pausedAt: row.pausedAt ? row.pausedAt.toISOString() : null,
        soldPrice: row.soldPrice !== null ? Number(row.soldPrice) : null,
        winnerPlayerId: row.winnerPlayerId,
        winnerName: winner?.name ?? null,
        isReauction: row.isReauction,
      };
    };

    const currentRound = toRoundSnapshot(activeRow);
    const lastCompletedRound = toRoundSnapshot(completedRow);

    const purchasedCharIds = new Set(purchaseRows.map((p) => p.characterId));
    const reauctionQueue = Array.isArray(r.reauctionQueueIds) ? r.reauctionQueueIds : [];
    const soldCount = allRoundRows.filter((rd) => rd.status === 'SOLD').length;
    const unsoldCount = allRoundRows.filter((rd) => rd.status === 'UNSOLD').length;

    const recentlyAuctioned = completedRows.slice(0, 12).map((rd) => {
      const char = charMap.get(rd.characterId);
      const winner = rd.winnerPlayerId ? playerNameMap.get(rd.winnerPlayerId) : null;
      return {
        roundId: rd.id,
        characterId: rd.characterId,
        characterName: char?.name ?? rd.characterId,
        tier: char?.tier ?? 'C',
        status: rd.status as RoundStatus,
        winnerName: winner?.name ?? null,
        soldPrice: rd.soldPrice !== null ? Number(rd.soldPrice) : null,
      };
    });

    const seenUnsold = new Set<string>();
    const unsoldCharacters: RoomStateSnapshot['unsoldCharacters'] = [];
    for (const rd of allRoundRows) {
      if ((rd.status === 'UNSOLD' || rd.status === 'SKIPPED') && !purchasedCharIds.has(rd.characterId)) {
        if (seenUnsold.has(rd.characterId)) continue;
        seenUnsold.add(rd.characterId);
        const char = charMap.get(rd.characterId);
        if (!char) continue;
        unsoldCharacters.push({
          characterId: rd.characterId,
          characterName: char.name,
          tier: char.tier,
          queued: reauctionQueue.includes(rd.characterId),
        });
      }
    }

    let bidHistory: BidEntry[] = [];
    const bidRoundId = activeRow?.id ?? completedRow?.id;
    if (bidRoundId) {
      const bidRows = await db
        .select()
        .from(bids)
        .where(eq(bids.auctionRoundId, bidRoundId))
        .orderBy(desc(bids.acceptedAt))
        .limit(40);
      bidHistory = bidRows.map((b) => {
        const info = playerNameMap.get(b.playerId);
        return {
          id: b.id,
          auctionRoundId: b.auctionRoundId,
          playerId: b.playerId,
          playerName: info?.name ?? 'Player',
          avatarColor: info?.color ?? '#9B6DFF',
          bidAmount: Number(b.bidAmount),
          acceptedAt: b.acceptedAt.toISOString(),
        };
      });
    }

    const eventRows = await db
      .select()
      .from(auctionEvents)
      .where(eq(auctionEvents.roomId, r.id))
      .orderBy(desc(auctionEvents.createdAt))
      .limit(25);

    const mePlayer = viewerUserId !== null ? players.find((p) => p.userId === viewerUserId) : null;
    let myBids: RoomStateSnapshot['myBids'] = [];
    if (mePlayer) {
      const roundCharMap = new Map(allRoundRows.map((rd) => [rd.id, rd.characterId]));
      const myBidRows = await db
        .select()
        .from(bids)
        .where(and(eq(bids.roomId, r.id), eq(bids.playerId, mePlayer.id)))
        .orderBy(desc(bids.acceptedAt))
        .limit(20);
      myBids = myBidRows.map((b) => {
        const charId = roundCharMap.get(b.auctionRoundId) ?? '';
        const char = charMap.get(charId);
        return {
          id: b.id,
          characterName: char?.name ?? 'Fighter',
          bidAmount: Number(b.bidAmount),
          acceptedAt: b.acceptedAt.toISOString(),
        };
      });
    }

    const isHost = viewerUserId !== null && r.hostUserId === viewerUserId;
    const isCoHost = viewerUserId !== null && r.coHostUserId !== null && r.coHostUserId === viewerUserId;
    const isOriginalHost = viewerUserId !== null && r.originalHostUserId !== null && r.originalHostUserId === viewerUserId;
    const isModerator = isHost || isCoHost;
    const isSpectator = viewerUserId !== null && !mePlayer;

    // Determine whether viewer can claim host controls when primary host disconnects
    let canClaimHost = false;
    if (viewerUserId !== null && !isHost && mePlayer && r.status !== 'COMPLETED' && r.status !== 'ARCHIVED') {
      const primaryHostRow = players.find((p) => p.userId === r.hostUserId);
      const hostOffline = primaryHostRow ? primaryHostRow.connectionStatus === 'offline' : true;
      if (hostOffline) {
        const policy = (r.hostHandoverPolicy || 'cohost_then_earliest') as HostHandoverPolicy;
        const coHostOnline =
          r.coHostUserId !== null &&
          players.some((p) => p.userId === r.coHostUserId && p.connectionStatus === 'online');
        if (isCoHost) {
          canClaimHost = true;
        } else if (policy !== 'cohost_only' && !coHostOnline) {
          const earliestOnline = players.find(
            (p) => p.userId !== r.hostUserId && p.connectionStatus === 'online',
          );
          canClaimHost = earliestOnline?.userId === viewerUserId;
        }
      }
    }

    const totalPoolCount = Array.isArray(r.characterPoolIds) ? r.characterPoolIds.length : 0;
    const reauctionQueueCount = reauctionQueue.length;
    const remainingPoolCount = Math.max(0, totalPoolCount - r.currentPoolIndex);
    const bidIncrements =
      Array.isArray(r.bidIncrements) && r.bidIncrements.length > 0
        ? r.bidIncrements.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)
        : [1, 2, 5, 10];

    return {
      room: {
        id: r.id,
        roomCode: r.roomCode,
        roomName: r.roomName,
        hostUserId: r.hostUserId,
        coHostUserId: r.coHostUserId,
        originalHostUserId: r.originalHostUserId,
        maxPlayers: r.maxPlayers,
        minPlayers: r.minPlayers,
        currencyCode: r.currencyCode as CurrencyCode,
        currencySymbol: r.currencySymbol,
        displayUnit: r.displayUnit as DisplayUnit,
        startingPurse: Number(r.startingPurse),
        characterSlots: r.characterSlots,
        startingBid: Number(r.startingBid),
        countdownSeconds: r.countdownSeconds,
        antiSnipeSeconds: r.antiSnipeSeconds ?? 5,
        warningSeconds: r.warningSeconds ?? 5,
        auctionSpeed: (r.auctionSpeed === 'slow' || r.auctionSpeed === 'fast'
          ? r.auctionSpeed
          : 'normal') as AuctionSpeed,
        bidIncrements: bidIncrements.length > 0 ? bidIncrements : [1, 2, 5, 10],
        allowSpectators: r.allowSpectators ?? true,
        hostGraceSeconds: r.hostGraceSeconds ?? 30,
        unsoldRule: r.unsoldRule as UnsoldRule,
        budgetExhaustedPolicy: (r.budgetExhaustedPolicy || 'disable_keep_slots') as BudgetExhaustedPolicy,
        autoAllocateMaxCount: r.autoAllocateMaxCount ?? 2,
        autoAllocatePrice: Number(r.autoAllocatePrice ?? 0.5),
        autoAllocateTiers: Array.isArray(r.autoAllocateTiers) ? r.autoAllocateTiers : ['C', 'B'],
        allowAutoAllocateCombatants: r.allowAutoAllocateCombatants ?? true,
        minPurseThreshold: Number(r.minPurseThreshold ?? 0),
        hostHandoverPolicy: (r.hostHandoverPolicy || 'cohost_then_earliest') as HostHandoverPolicy,
        allowOriginalHostReturn: r.allowOriginalHostReturn ?? true,
        isPrivate: r.isPrivate,
        sharedDeviceMode: r.sharedDeviceMode,
        isLobbyLocked: r.isLobbyLocked,
        tradingEnabled: r.tradingEnabled ?? true,
        tradeExpirySeconds: r.tradeExpirySeconds ?? 180,
        removedPlayerPolicy: (r.removedPlayerPolicy === 'release_to_pool'
          ? 'release_to_pool'
          : 'freeze_roster') as RemovedPlayerPolicy,
        settingsLocked: r.settingsLocked,
        selectedCategories: Array.isArray(r.selectedCategories) ? r.selectedCategories : [],
        selectedUniverses: Array.isArray(r.selectedUniverses) ? r.selectedUniverses : [],
        totalPoolCount,
        remainingPoolCount,
        reauctionQueueCount,
        soldCount,
        unsoldCount,
        currentPoolIndex: r.currentPoolIndex,
        status: r.status as RoomStatus,
        pausedRemainingMs: r.pausedRemainingMs,
        createdAt: r.createdAt.toISOString(),
        lastActivityAt: r.lastActivityAt.toISOString(),
      },
      serverNow: Date.now(),
      players,
      currentRound,
      lastCompletedRound,
      recentlyAuctioned,
      unsoldCharacters,
      bidHistory,
      myBids,
      recentEvents: eventRows.map((e) => {
        const data = (e.eventData ?? {}) as Record<string, unknown>;
        const summary = formatHumanEventSummary(
          e.eventType,
          e.summary,
          data,
          r.currencySymbol,
          r.displayUnit as DisplayUnit,
        );
        return {
          id: e.id,
          eventType: e.eventType,
          summary,
          ...(isModerator ? { eventData: data } : {}),
          createdAt: e.createdAt.toISOString(),
        };
      }),
      trades: pendingTrades,
      tradeHistory,
      mePlayerId: mePlayer && !mePlayer.isRemoved ? mePlayer.id : null,
      isHost,
      isCoHost,
      isOriginalHost,
      isSpectator: viewerUserId !== null && (!mePlayer || mePlayer.isRemoved),
      canClaimHost,
    };
  }

  async getResults(idOrCode: string): Promise<ChampionshipResultsPayload> {
    const room = await this.resolveRoomRow(idOrCode);
    if (!room) throw new AuctionError('Room not found.', 404);
    const snapshot = await this.buildRoomState(room.id, null);
    const charMap = await getCharactersMap();
    const purchaseRows = await db
      .select()
      .from(purchases)
      .where(eq(purchases.roomId, room.id))
      .orderBy(desc(purchases.purchasedAt));

    const roundRows = await db
      .select({
        id: auctionRounds.id,
        roundNumber: auctionRounds.roundNumber,
        characterId: auctionRounds.characterId,
        status: auctionRounds.status,
        startingPrice: auctionRounds.startingPrice,
      })
      .from(auctionRounds)
      .where(eq(auctionRounds.roomId, room.id));
    const roundById = new Map(roundRows.map((rd) => [rd.id, rd]));
    const unsoldRounds = roundRows.filter((rd) => rd.status === 'UNSOLD');
    const unsoldCount = unsoldRounds.length;

    const bidRows = await db
      .select({
        playerId: bids.playerId,
        auctionRoundId: bids.auctionRoundId,
      })
      .from(bids)
      .where(eq(bids.roomId, room.id));

    const bidCountByPlayer = new Map<number, number>();
    const bidCountByRound = new Map<number, number>();
    for (const b of bidRows) {
      bidCountByPlayer.set(b.playerId, (bidCountByPlayer.get(b.playerId) ?? 0) + 1);
      bidCountByRound.set(b.auctionRoundId, (bidCountByRound.get(b.auctionRoundId) ?? 0) + 1);
    }
    let mostActiveBidder: string | null = null;
    let mostActiveBidCount = 0;
    for (const [playerId, count] of bidCountByPlayer.entries()) {
      if (count > mostActiveBidCount) {
        mostActiveBidCount = count;
        mostActiveBidder = snapshot.players.find((p) => p.id === playerId)?.displayName ?? null;
      }
    }

    // Deduplicate unsold characters (keep latest round if re-auctioned and still unsold)
    const purchasedCharIds = new Set(purchaseRows.map((p) => p.characterId));
    const unsoldCharMap = new Map<
      string,
      {
        characterId: string;
        name: string;
        tier: 'S' | 'A' | 'B' | 'C';
        globalRank: number;
        startingPrice: number;
        roundNumber: number | null;
        actor: string;
        movieTitle: string;
      }
    >();
    for (const rd of unsoldRounds) {
      if (purchasedCharIds.has(rd.characterId)) continue;
      const char = charMap.get(rd.characterId);
      if (!char) continue;
      const existing = unsoldCharMap.get(rd.characterId);
      if (!existing || (rd.roundNumber ?? 0) > (existing.roundNumber ?? 0)) {
        unsoldCharMap.set(rd.characterId, {
          characterId: char.id,
          name: char.name,
          tier: char.tier,
          globalRank: char.globalRank,
          startingPrice: Number(rd.startingPrice),
          roundNumber: rd.roundNumber ?? null,
          actor: char.actor,
          movieTitle: char.movieTitle,
        });
      }
    }
    const unsoldCharacters = Array.from(unsoldCharMap.values()).sort(
      (a, b) => a.globalRank - b.globalRank,
    );

    return computeChampionshipResults(
      snapshot.room,
      snapshot.players,
      charMap,
      purchaseRows.map((p) => {
        const rd = p.auctionRoundId !== null ? roundById.get(p.auctionRoundId) : undefined;
        return {
          id: p.id,
          playerId: p.playerId,
          characterId: p.characterId,
          purchasePrice: Number(p.purchasePrice),
          allocationType: p.allocationType === 'auto_allocated' ? 'auto_allocated' : 'auction',
          purchasedAt: p.purchasedAt.toISOString(),
          roundNumber: rd?.roundNumber ?? null,
          startingPrice: rd ? Number(rd.startingPrice) : null,
          bidCount: p.auctionRoundId !== null ? (bidCountByRound.get(p.auctionRoundId) ?? 0) : null,
        };
      }),
      {
        unsoldCount,
        totalBidsPlaced: bidRows.length,
        mostActiveBidder,
        mostActiveBidCount,
        totalRounds: roundRows.length,
        unsoldCharacters,
      },
    );
  }
}

export const auctionEngine = new MultiRoomAuctionEngine();
