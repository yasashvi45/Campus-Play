import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  Crown,
  Eye,
  History,
  Info,
  List,
  Loader2,
  ScrollText,
  Send,
  Shield,
  Sliders,
  Sparkles,
  Star,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import type {
  CharacterRecord,
  RoomStateSnapshot,
} from '../shared/types.ts';
import { formatAmount, formatRelativeTime, getInitials, roundMoney } from '../shared/format.ts';
import { soundEngine, type AudioPreferences } from '../lib/sound.ts';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock.ts';
import { CharacterCard3D } from '../components/CharacterCard3D.tsx';
import { CharacterArtwork } from '../components/CharacterEmblem.tsx';
import { CharacterIntelligenceSheet } from '../components/CharacterIntelligenceSheet.tsx';
import { HostControlCentre, type HostSettingsPatch } from '../components/HostControlCentre.tsx';
import { MyTeamPanel } from '../components/MyTeamPanel.tsx';
import { TradeCenterModal } from '../components/TradeCenterModal.tsx';
import { PremiumButton } from '../components/PremiumButton.tsx';

interface LiveAuctionViewProps {
  state: RoomStateSnapshot;
  charactersMap: Map<string, CharacterRecord>;
  audioPrefs: AudioPreferences;
  onUpdateAudioPrefs: (partial: Partial<AudioPreferences>) => void;
  reduceMotion: boolean;
  onToggleReduceMotion: () => void;
  confirmBeforeBid: boolean;
  onToggleConfirmBeforeBid: () => void;
  lastBidRttMs: number | null;
  lastServerProcessMs: number | null;
  connectionState: 'connected' | 'reconnecting' | 'offline' | 'reconnected';
  watchlist: string[];
  onToggleWatchlist: (characterId: string) => void;
  onPlaceBid: (amount: number, onBehalfOfPlayerId?: number) => Promise<void>;
  onPassRound: (onBehalfOfPlayerId?: number) => Promise<void>;
  onPause: () => Promise<void>;
  onResume: () => Promise<void>;
  onSkip: () => Promise<void>;
  onEndAuction: () => Promise<void>;
  onUpdateSettings: (patch: HostSettingsPatch) => Promise<void>;
  onAdjustTimer: (input: { deltaSeconds?: number; setSeconds?: number }) => Promise<void>;
  onRequeueUnsold: (characterId: string) => Promise<void>;
  onAppointCoHost: (playerId: number | null) => Promise<void>;
  onTransferHost: (playerId: number) => Promise<void>;
  onRemovePlayer: (playerId: number, reason?: string) => Promise<void>;
  onProposeTrade: (payload: {
    recipientPlayerId: number;
    offeredCharacterIds: string[];
    requestedCharacterIds: string[];
    offeredCurrency: number;
    requestedCurrency: number;
    message?: string;
  }) => Promise<void>;
  onRespondTrade: (
    tradeId: string,
    action: 'accept' | 'reject' | 'cancel' | 'counter',
    counterOffer?: {
      offeredCharacterIds: string[];
      requestedCharacterIds: string[];
      offeredCurrency: number;
      requestedCurrency: number;
      message?: string;
    },
  ) => Promise<void>;
  onClaimHost: () => Promise<void>;
  onReclaimHost: () => Promise<void>;
  onViewResults: () => void;
  onExitRoom: () => void;
}

type InfoTab = 'bids' | 'recent' | 'log';
type MobileSheetTab = 'teams' | 'recent' | 'log';

const COMPACT_ATTRS: Array<{
  key: keyof Pick<
    CharacterRecord,
    'strength' | 'speed' | 'durability' | 'intelligence' | 'energyProjection' | 'combatSkills'
  >;
  short: string;
}> = [
  { key: 'strength', short: 'STR' },
  { key: 'speed', short: 'SPD' },
  { key: 'durability', short: 'DUR' },
  { key: 'intelligence', short: 'INT' },
  { key: 'energyProjection', short: 'ENG' },
  { key: 'combatSkills', short: 'CMB' },
];

const TIER_COLORS: Record<string, string> = {
  S: '#E8BD64',
  A: '#32D5F5',
  B: '#9B6DFF',
  C: '#A0A9BC',
};

export function LiveAuctionView({
  state,
  charactersMap,
  audioPrefs,
  onUpdateAudioPrefs,
  reduceMotion,
  onToggleReduceMotion,
  confirmBeforeBid,
  onToggleConfirmBeforeBid,
  lastBidRttMs,
  lastServerProcessMs,
  connectionState,
  watchlist,
  onToggleWatchlist,
  onPlaceBid,
  onPassRound,
  onPause,
  onResume,
  onSkip,
  onEndAuction,
  onUpdateSettings,
  onAdjustTimer,
  onRequeueUnsold,
  onAppointCoHost,
  onTransferHost,
  onRemovePlayer,
  onProposeTrade,
  onRespondTrade,
  onClaimHost,
  onReclaimHost,
  onViewResults,
  onExitRoom,
}: LiveAuctionViewProps) {
  const {
    room,
    players,
    currentRound,
    lastCompletedRound,
    recentlyAuctioned,
    unsoldCharacters,
    bidHistory,
    recentEvents,
    trades,
    tradeHistory,
    mePlayerId,
    isHost,
    isCoHost,
    isOriginalHost,
    isSpectator,
    canClaimHost,
  } = state;
  const isModerator = isHost || isCoHost;
  const activePlayers = useMemo(() => players.filter((p) => !p.isRemoved), [players]);
  const incomingTradeCount = useMemo(
    () => (mePlayerId ? trades.filter((t) => t.recipientPlayerId === mePlayerId).length : 0),
    [trades, mePlayerId],
  );
  const showTradeButton = room.tradingEnabled || trades.length > 0 || tradeHistory.length > 0;

  const [nowMs, setNowMs] = useState(Date.now());
  const [customBid, setCustomBid] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingConfirmBid, setPendingConfirmBid] = useState<number | null>(null);
  const [bidFeedback, setBidFeedback] = useState<{
    kind: 'pending' | 'accepted' | 'rejected';
    text: string;
  } | null>(null);
  const [outbidNotice, setOutbidNotice] = useState<string | null>(null);
  const [desktopTab, setDesktopTab] = useState<InfoTab>('bids');
  const [mobileSheetTab, setMobileSheetTab] = useState<MobileSheetTab | null>(null);
  const [controlOpen, setControlOpen] = useState(false);
  const [intelOpen, setIntelOpen] = useState(false);
  const [selectedSharedBidderId, setSelectedSharedBidderId] = useState<number | null>(null);
  const [teamPanelPlayerId, setTeamPanelPlayerId] = useState<number | null>(null);
  const [tradeOpen, setTradeOpen] = useState(false);
  const [tradeInitialTab, setTradeInitialTab] = useState<'compose' | 'inbox' | 'history'>('compose');
  const [tradeInitialCharId, setTradeInitialCharId] = useState<string | null>(null);
  const [revealKey, setRevealKey] = useState<string>('');
  const [showSuspense, setShowSuspense] = useState(false);

  useBodyScrollLock(Boolean(mobileSheetTab));
  const [showStamp, setShowStamp] = useState<{
    status: 'SOLD' | 'UNSOLD';
    characterName: string;
    winnerName: string | null;
    soldPrice: number | null;
    tier: 'S' | 'A' | 'B' | 'C';
  } | null>(null);

  const serverOffsetRef = useRef(0);
  const prevRoundIdRef = useRef<number | null>(null);
  const prevCompletedIdRef = useRef<number | null>(null);
  const prevHighestRef = useRef<{ roundId: number | null; bidderId: number | null; bid: number }>({
    roundId: null,
    bidderId: null,
    bid: 0,
  });
  const lastTickSecRef = useRef<number | null>(null);
  const warnedRoundIdRef = useRef<number | null>(null);
  const prevPlayerCountRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const setTransientFeedback = (next: { kind: 'accepted' | 'rejected'; text: string }) => {
    setBidFeedback(next);
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => {
      setBidFeedback((cur) => (cur?.text === next.text ? null : cur));
    }, 2600);
  };

  useEffect(() => {
    serverOffsetRef.current = state.serverNow - Date.now();
  }, [state.serverNow]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 120);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (room.sharedDeviceMode && activePlayers.length > 0 && selectedSharedBidderId === null) {
      setSelectedSharedBidderId(activePlayers[0].id);
    } else if (
      selectedSharedBidderId !== null &&
      !activePlayers.some((p) => p.id === selectedSharedBidderId)
    ) {
      setSelectedSharedBidderId(activePlayers[0]?.id ?? null);
    }
  }, [room.sharedDeviceMode, activePlayers, selectedSharedBidderId]);

  const activeBidderId =
    room.sharedDeviceMode && isModerator ? selectedSharedBidderId ?? mePlayerId : mePlayerId;
  const activeBidder = activePlayers.find((p) => p.id === activeBidderId) ?? null;

  const openTradeCentre = (tab: 'compose' | 'inbox' | 'history' = 'compose', charId?: string) => {
    setTradeInitialTab(tab);
    setTradeInitialCharId(charId ?? null);
    setTradeOpen(true);
  };

  // Close open secondary panels cleanly when the user presses Android/browser Back button
  const hasAnyOverlay =
    tradeOpen ||
    teamPanelPlayerId !== null ||
    controlOpen ||
    intelOpen ||
    mobileSheetTab !== null;
  const overlayPushRef = useRef(false);
  useEffect(() => {
    if (hasAnyOverlay && !overlayPushRef.current) {
      window.history.pushState({ ...(window.history.state ?? {}), cpOverlay: true }, '');
      overlayPushRef.current = true;
    } else if (!hasAnyOverlay && overlayPushRef.current) {
      overlayPushRef.current = false;
    }
  }, [hasAnyOverlay]);

  useEffect(() => {
    const onPop = () => {
      if (overlayPushRef.current) {
        overlayPushRef.current = false;
        setTradeOpen(false);
        setTeamPanelPlayerId(null);
        setControlOpen(false);
        setIntelOpen(false);
        setMobileSheetTab(null);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Escape key closes mobile info sheet cleanly
  useEffect(() => {
    if (!mobileSheetTab) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileSheetTab(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileSheetTab]);

  // Player joined / left audio cues (deduped)
  useEffect(() => {
    const count = activePlayers.length;
    if (prevPlayerCountRef.current === null) {
      prevPlayerCountRef.current = count;
      return;
    }
    if (count > prevPlayerCountRef.current) {
      if (soundEngine.canTriggerEvent('player_joined', `${room.id}-${count}`, 1000)) {
        soundEngine.playPlayerJoined();
      }
    } else if (count < prevPlayerCountRef.current) {
      if (soundEngine.canTriggerEvent('player_left', `${room.id}-${count}`, 1000)) {
        soundEngine.playPlayerLeft();
      }
    }
    prevPlayerCountRef.current = count;
  }, [activePlayers.length, room.id]);

  // Reveal suspense + tier audio when new character arrives
  useEffect(() => {
    if (!currentRound) return;
    if (prevRoundIdRef.current !== currentRound.id) {
      const isVeryFirstRound = prevRoundIdRef.current === null && currentRound.roundNumber <= 1;
      prevRoundIdRef.current = currentRound.id;
      warnedRoundIdRef.current = null;
      lastTickSecRef.current = null;
      setRevealKey(`${currentRound.id}-${currentRound.characterId}`);
      setShowStamp(null);
      setBidFeedback(null);
      setPendingConfirmBid(null);
      setOutbidNotice(null);
      setCustomBid('');
      setIntelOpen(false);
      if (isVeryFirstRound && soundEngine.canTriggerEvent('auction_start', `${room.id}-${currentRound.id}`, 3000)) {
        soundEngine.playAuctionStart();
      } else if (soundEngine.canTriggerEvent('countdown_start', currentRound.id, 1000)) {
        soundEngine.playCountdownStart();
      }
      if (!reduceMotion) {
        setShowSuspense(true);
        const timer = window.setTimeout(() => setShowSuspense(false), 820);
        if (currentRound.character?.tier === 'S') {
          soundEngine.playSTierReveal();
        } else {
          soundEngine.playReveal();
        }
        return () => window.clearTimeout(timer);
      } else if (currentRound.character?.tier === 'S') {
        soundEngine.playSTierReveal();
      }
    }
  }, [currentRound, reduceMotion, room.id]);

  // Bid accepted / outbid audio + inline outbid notice
  useEffect(() => {
    if (!currentRound) return;
    const prev = prevHighestRef.current;
    if (prev.roundId === currentRound.id && currentRound.currentBid > prev.bid) {
      if (prev.bidderId === activeBidderId && currentRound.highestBidderPlayerId !== activeBidderId) {
        soundEngine.playOutbid();
        const leader = currentRound.highestBidderName ?? 'Another player';
        const formatted = formatAmount(currentRound.currentBid, room.currencySymbol, room.displayUnit);
        setOutbidNotice(`${leader} outbid you at ${formatted}`);
        window.setTimeout(() => {
          setOutbidNotice((cur) => (cur?.includes(formatted) ? null : cur));
        }, 4000);
      } else {
        const secsLeft = currentRound.endsAt
          ? Math.ceil((new Date(currentRound.endsAt).getTime() - (Date.now() + serverOffsetRef.current)) / 1000)
          : 99;
        if (secsLeft <= Math.max(2, room.warningSeconds || 5) && secsLeft > 0) {
          soundEngine.playFinalBid();
        } else {
          soundEngine.playBidAccepted();
        }
        if (currentRound.highestBidderPlayerId === activeBidderId) {
          setOutbidNotice(null);
        }
      }
    }
    prevHighestRef.current = {
      roundId: currentRound.id,
      bidderId: currentRound.highestBidderPlayerId,
      bid: currentRound.currentBid,
    };
  }, [currentRound, activeBidderId, room.currencySymbol, room.displayUnit]);

  // Tier-based SOLD / UNSOLD celebration
  useEffect(() => {
    if (!lastCompletedRound) return;
    if (prevCompletedIdRef.current === lastCompletedRound.id) return;
    if (prevCompletedIdRef.current === null && currentRound?.status === 'ACTIVE') {
      prevCompletedIdRef.current = lastCompletedRound.id;
      return;
    }
    prevCompletedIdRef.current = lastCompletedRound.id;
    const charName = lastCompletedRound.character?.name ?? 'Character';
    const tier = lastCompletedRound.character?.tier ?? 'A';
    if (lastCompletedRound.status === 'SOLD') {
      soundEngine.playSold(tier);
      setShowStamp({
        status: 'SOLD',
        characterName: charName,
        winnerName: lastCompletedRound.winnerName,
        soldPrice: lastCompletedRound.soldPrice,
        tier,
      });
    } else if (lastCompletedRound.status === 'UNSOLD') {
      soundEngine.playUnsold();
      setShowStamp({
        status: 'UNSOLD',
        characterName: charName,
        winnerName: null,
        soldPrice: null,
        tier,
      });
    }
  }, [lastCompletedRound, currentRound]);

  // Compute remaining countdown from server clock
  const remainingMs = useMemo(() => {
    if (room.status === 'PAUSED') return room.pausedRemainingMs ?? room.countdownSeconds * 1000;
    if (!currentRound?.endsAt) return 0;
    const serverNowEstimate = nowMs + serverOffsetRef.current;
    return Math.max(0, new Date(currentRound.endsAt).getTime() - serverNowEstimate);
  }, [room.status, room.pausedRemainingMs, room.countdownSeconds, currentRound?.endsAt, nowMs]);

  const remainingSeconds = Math.ceil(remainingMs / 1000);
  const progressPct = Math.min(100, Math.max(0, (remainingMs / (room.countdownSeconds * 1000)) * 100));
  const warningThreshold = Math.max(2, room.warningSeconds || 5);

  useEffect(() => {
    if (room.status !== 'LIVE' || !currentRound || currentRound.status !== 'ACTIVE') return;
    const cautionAt = Math.min(room.countdownSeconds - 1, Math.max(warningThreshold + 3, 8));
    if (remainingSeconds === cautionAt && warnedRoundIdRef.current !== currentRound.id) {
      warnedRoundIdRef.current = currentRound.id;
      if (soundEngine.canTriggerEvent('countdown_warning', currentRound.id, 1500)) {
        soundEngine.playCountdownWarning();
      }
    }
    if (remainingSeconds <= Math.max(5, warningThreshold) && remainingSeconds > 0 && lastTickSecRef.current !== remainingSeconds) {
      lastTickSecRef.current = remainingSeconds;
      soundEngine.playFinalFiveSeconds(remainingSeconds);
    }
  }, [remainingSeconds, warningThreshold, room.status, room.countdownSeconds, currentRound]);

  const displayChar = currentRound?.character ?? lastCompletedRound?.character ?? null;
  const stageAccent = displayChar?.accentColor || '#E8BD64';
  const stageSecondary = displayChar?.secondaryColor || '#32D5F5';
  const isWatched = Boolean(displayChar && watchlist.includes(displayChar.id));

  const increments = useMemo(
    () => (room.bidIncrements && room.bidIncrements.length > 0 ? room.bidIncrements.slice(0, 4) : [1, 2, 5, 10]),
    [room.bidIncrements],
  );

  const hasFirstBid = currentRound?.highestBidderPlayerId !== null;
  const minStep = increments[0] >= 1 ? 0.5 : increments[0];
  const minValidBid = currentRound
    ? roundMoney(hasFirstBid ? currentRound.currentBid + minStep : currentRound.startingPrice)
    : room.startingBid;

  const isHighestBidder = Boolean(
    activeBidder && currentRound && currentRound.highestBidderPlayerId === activeBidder.id,
  );
  const hasPassed = Boolean(
    activeBidder && currentRound && currentRound.passedPlayerIds.includes(activeBidder.id),
  );

  const budgetBlockedReason = isSpectator
    ? 'Spectating live auction'
    : !activeBidder
      ? 'Sign in to bid'
      : activeBidder.slotsRemaining <= 0 || activeBidder.budgetStatus === 'slots_full'
        ? 'Team slots full'
        : activeBidder.budgetStatus === 'inactive'
          ? 'Bidding ended'
          : activeBidder.purseRemaining < Math.max(room.startingBid, room.minPurseThreshold)
            ? 'Insufficient purse'
            : null;

  const canBid =
    room.status === 'LIVE' &&
    currentRound?.status === 'ACTIVE' &&
    Boolean(activeBidder) &&
    !budgetBlockedReason &&
    !isHighestBidder &&
    remainingMs > 0;

  const submitBid = async (target: number, skipConfirm = false) => {
    if (busy) return;
    if (confirmBeforeBid && !skipConfirm) {
      setPendingConfirmBid(target);
      return;
    }
    setPendingConfirmBid(null);
    setBusy(true);
    setBidFeedback({ kind: 'pending', text: 'Submitting bid...' });
    try {
      await onPlaceBid(
        target,
        room.sharedDeviceMode && isModerator ? activeBidder?.id : undefined,
      );
      setCustomBid('');
      setTransientFeedback({
        kind: 'accepted',
        text: `Bid accepted: ${formatAmount(target, room.currencySymbol, room.displayUnit)}`,
      });
    } catch (err) {
      setTransientFeedback({
        kind: 'rejected',
        text: err instanceof Error ? err.message : 'Bid rejected.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleIncrementBid = (inc: number) => {
    if (!currentRound) return;
    const base = hasFirstBid ? currentRound.currentBid : currentRound.startingPrice;
    const target = roundMoney(hasFirstBid ? base + inc : base + (inc > increments[0] ? inc : 0));
    void submitBid(target);
  };

  const handleCustomBidSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = customBid.trim();
    const val = raw ? Number(raw) : minValidBid;
    if (!Number.isFinite(val) || val <= 0) {
      setTransientFeedback({ kind: 'rejected', text: 'Enter a valid bid amount.' });
      return;
    }
    void submitBid(val);
  };

  const handlePass = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onPassRound(room.sharedDeviceMode && isModerator ? activeBidder?.id : undefined);
      setTransientFeedback({ kind: 'accepted', text: 'You passed this round.' });
    } catch (err) {
      setTransientFeedback({
        kind: 'rejected',
        text: err instanceof Error ? err.message : 'Could not pass.',
      });
    } finally {
      setBusy(false);
    }
  };

  const timerColor =
    room.status === 'PAUSED'
      ? '#FFAA52'
      : remainingSeconds <= warningThreshold
        ? '#FF526A'
        : remainingSeconds <= warningThreshold + 4
          ? '#FFAA52'
          : '#32D5F5';

  const roundIndexDisplay = Math.min(room.currentPoolIndex || 1, Math.max(1, room.totalPoolCount));
  const tierColor = displayChar ? TIER_COLORS[displayChar.tier] ?? '#A0A9BC' : '#A0A9BC';

  const renderTabBody = (tab: InfoTab | MobileSheetTab) => {
    if (tab === 'teams') {
      return (
        <div className="space-y-2">
          {players.map((p) => {
            const leading = currentRound?.highestBidderPlayerId === p.id;
            const passed = currentRound?.passedPlayerIds.includes(p.id);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setTeamPanelPlayerId(p.id)}
                className={`w-full text-left rounded-xl border px-3 py-2.5 transition-colors cursor-pointer ${
                  p.isRemoved
                    ? 'bg-[#0A0F1D]/60 border-[#FF526A]/25 opacity-65'
                    : leading
                      ? 'bg-[#36D399]/12 border-[#36D399]/45'
                      : p.id === mePlayerId
                        ? 'bg-[#9B6DFF]/10 border-[#9B6DFF]/30'
                        : 'bg-[#141D32]/75 border-white/8 hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold text-[#070914] shrink-0"
                      style={{ backgroundColor: p.avatarColor }}
                    >
                      {getInitials(p.displayName)}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 text-xs font-semibold text-[#F5F6FA] truncate">
                        <span className="truncate">{p.displayName}</span>
                        {p.isHost && !p.isRemoved && <Crown className="w-3 h-3 text-[#E8BD64] shrink-0" />}
                        {!p.isHost && p.role === 'co_host' && !p.isRemoved && (
                          <Shield className="w-3 h-3 text-[#32D5F5] shrink-0" />
                        )}
                      </div>
                      <div className="text-[10px] text-[#A0A9BC] flex items-center gap-1.5">
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            p.isRemoved
                              ? 'bg-[#FF526A]'
                              : p.connectionStatus === 'online'
                                ? 'bg-[#36D399]'
                                : 'bg-[#6F7B95]'
                          }`}
                        />
                        <span>{p.purchases.length}/{room.characterSlots} signed</span>
                        {p.isRemoved ? (
                          <span className="text-[#FF8A9B] font-semibold">· Removed</span>
                        ) : leading ? (
                          <span className="text-[#36D399] font-semibold">· Leading</span>
                        ) : passed ? (
                          <span className="text-[#FFAA52]">· Passed</span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono tabular-nums text-xs font-bold text-[#E8BD64]">
                      {formatAmount(p.purseRemaining, room.currencySymbol, room.displayUnit)}
                    </div>
                    <div className="text-[10px] text-[#A0A9BC]">{p.slotsRemaining} left</div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      );
    }

    if (tab === 'bids') {
      return (
        <div className="space-y-1.5">
          {bidHistory.length === 0 ? (
            <p className="text-xs text-[#A0A9BC] py-6 text-center">No bids placed on this fighter yet.</p>
          ) : (
            bidHistory.map((b, idx) => (
              <div
                key={b.id}
                className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs ${
                  idx === 0 ? 'bg-[#36D399]/12 border border-[#36D399]/30' : 'bg-[#141D32]/65 border border-white/6'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: b.avatarColor }}
                  />
                  <span className="font-medium text-[#F5F6FA] truncate">{b.playerName}</span>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono tabular-nums font-bold text-[#E8BD64]">
                    {formatAmount(b.bidAmount, room.currencySymbol, room.displayUnit)}
                  </div>
                  <div className="text-[10px] text-[#6F7B95]">{formatRelativeTime(b.acceptedAt)}</div>
                </div>
              </div>
            ))
          )}
        </div>
      );
    }

    if (tab === 'recent') {
      const watchedChars = watchlist
        .map((id) => charactersMap.get(id))
        .filter((c): c is CharacterRecord => Boolean(c));
      return (
        <div className="space-y-4">
          {watchedChars.length > 0 && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#E8BD64] font-semibold mb-1.5 flex items-center gap-1">
                <Star className="w-3 h-3 fill-[#E8BD64]" /> Watchlist ({watchedChars.length})
              </div>
              <div className="space-y-1">
                {watchedChars.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-[#E8BD64]/10 border border-[#E8BD64]/25 px-2.5 py-1.5 text-xs"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-semibold text-[#F5F6FA]">{c.name}</span>
                      <span className="text-[10px] text-[#A0A9BC] ml-1.5">{c.tier}-Tier</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleWatchlist(c.id)}
                      className="text-[#E8BD64] cursor-pointer"
                      aria-label={`Remove ${c.name} from watchlist`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#A0A9BC] font-semibold mb-1.5">
              Recently Auctioned ({recentlyAuctioned.length})
            </div>
            {recentlyAuctioned.length === 0 ? (
              <p className="text-xs text-[#A0A9BC] py-3">Completed rounds will appear here.</p>
            ) : (
              <div className="space-y-1.5">
                {recentlyAuctioned.map((rd) => (
                  <div
                    key={rd.roundId}
                    className="flex items-center justify-between gap-2 rounded-lg bg-[#141D32]/70 border border-white/8 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#F5F6FA] truncate">{rd.characterName}</div>
                      <div className="text-[10px] text-[#A0A9BC]">
                        {rd.status === 'SOLD' ? `To ${rd.winnerName ?? 'Team'}` : 'Unsold'}
                      </div>
                    </div>
                    <span
                      className={`font-mono tabular-nums font-bold shrink-0 ${
                        rd.status === 'SOLD' ? 'text-[#36D399]' : 'text-[#FFAA52]'
                      }`}
                    >
                      {rd.status === 'SOLD' && rd.soldPrice !== null
                        ? formatAmount(rd.soldPrice, room.currencySymbol, room.displayUnit)
                        : 'UNSOLD'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {unsoldCharacters.length > 0 && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#FFAA52] font-semibold mb-1.5">
                Unsold / Skipped ({unsoldCharacters.length})
              </div>
              <div className="space-y-1.5">
                {unsoldCharacters.map((c) => (
                  <div
                    key={c.characterId}
                    className="flex items-center justify-between gap-2 rounded-lg bg-[#141D32]/70 border border-white/8 px-3 py-2 text-xs"
                  >
                    <span className="font-medium text-[#F5F6FA] truncate">{c.characterName}</span>
                    {isModerator ? (
                      <button
                        type="button"
                        disabled={c.queued}
                        onClick={() => void onRequeueUnsold(c.characterId)}
                        className={`px-2 py-1 rounded-md text-[10px] font-semibold cursor-pointer ${
                          c.queued
                            ? 'bg-[#36D399]/15 text-[#36D399]'
                            : 'bg-[#FFAA52]/20 text-[#FFAA52]'
                        }`}
                      >
                        {c.queued ? 'Queued' : 'Re-auction'}
                      </button>
                    ) : (
                      <span className="text-[10px] text-[#A0A9BC]">
                        {c.queued ? 'Queued' : c.tier + '-Tier'}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="space-y-1.5">
        {recentEvents.length === 0 ? (
          <p className="text-xs text-[#A0A9BC] py-6 text-center">Auction events will appear here.</p>
        ) : (
          recentEvents.map((ev) => (
            <div key={ev.id} className="rounded-lg bg-[#141D32]/60 border border-white/6 px-3 py-2 text-xs">
              <div className="text-[#F5F6FA]/92 leading-snug">{ev.summary}</div>
              <div className="text-[10px] text-[#6F7B95] mt-0.5">{formatRelativeTime(ev.createdAt)}</div>
            </div>
          ))
        )}
      </div>
    );
  };

  return (
    <div
      className="relative min-h-[100dvh] lg:min-h-[calc(100vh-4rem)] pb-[166px] lg:pb-8 transition-colors duration-700"
      style={{
        background: `radial-gradient(ellipse at 35% 15%, ${stageAccent}24 0%, ${stageSecondary}0D 36%, #070914 74%)`,
      }}
    >
      {/* ==================== A. COMPACT TOP HEADER ==================== */}
      <div className="sticky top-0 lg:top-16 z-30 border-b border-white/8 bg-[#070914]/92 backdrop-blur-md pt-safe lg:pt-0">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-5 h-12 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onExitRoom}
              aria-label="Back to rooms"
              title="Back to rooms"
              className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg bg-[#141D32] border border-white/10 text-[#A0A9BC] hover:text-white hover:border-[#32D5F5]/40 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-display text-base sm:text-lg font-bold text-[#F5F6FA] truncate leading-none">
                  {room.roomName}
                </span>
                <span className="font-mono text-[10px] text-[#E8BD64] shrink-0">{room.roomCode}</span>
              </div>
              <div className="flex items-center gap-1.5 text-[10px] mt-0.5 leading-none">
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    room.status === 'LIVE' ? 'text-[#36D399]' : 'text-[#FFAA52]'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      room.status === 'LIVE' ? 'bg-[#36D399] animate-pulse' : 'bg-[#FFAA52]'
                    }`}
                  />
                  {room.status}
                </span>
                <span className="text-white/20">·</span>
                <span
                  className={
                    connectionState === 'connected'
                      ? 'text-[#32D5F5]'
                      : connectionState === 'reconnected'
                        ? 'text-[#36D399]'
                        : connectionState === 'reconnecting'
                          ? 'text-[#FFAA52]'
                          : 'text-[#FF526A]'
                  }
                >
                  {connectionState === 'connected'
                    ? 'Connected'
                    : connectionState === 'reconnected'
                      ? 'Reconnected'
                      : connectionState === 'reconnecting'
                        ? 'Reconnecting…'
                        : 'Offline'}
                </span>
                {isSpectator && (
                  <>
                    <span className="text-white/20">·</span>
                    <span className="inline-flex items-center gap-0.5 text-[#A0A9BC]">
                      <Eye className="w-2.5 h-2.5" /> Watching
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {activeBidder && (
              <button
                type="button"
                onClick={() => setTeamPanelPlayerId(activeBidder.id)}
                aria-label="Open full team collection"
                className="hidden lg:inline-flex min-h-[34px] px-2.5 items-center gap-1.5 rounded-lg bg-[#141D32] border border-white/10 hover:border-[#32D5F5]/45 text-xs font-semibold text-[#32D5F5] cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
                <span>My Team</span>
              </button>
            )}
            {showTradeButton && (
              <button
                type="button"
                onClick={() => openTradeCentre(incomingTradeCount > 0 ? 'inbox' : 'compose')}
                aria-label="Open trade centre"
                className="relative hidden lg:inline-flex min-h-[34px] px-2.5 items-center gap-1.5 rounded-lg bg-[#141D32] border border-[#9B6DFF]/35 hover:border-[#9B6DFF]/70 text-xs font-semibold text-[#E5D8FF] cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 text-[#32D5F5]" />
                <span>Trades</span>
                {incomingTradeCount > 0 && (
                  <span className="min-w-[16px] h-4 px-1 rounded-full bg-[#FF526A] text-[10px] font-bold text-white flex items-center justify-center leading-none">
                    {incomingTradeCount}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setControlOpen(true)}
              aria-label="Open settings and control centre"
              className={`min-h-[34px] px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                isModerator
                  ? 'bg-[#9B6DFF]/18 border-[#9B6DFF]/45 text-[#E4D7FF]'
                  : 'bg-[#141D32] border-white/10 text-[#C8D0E0]'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isModerator ? 'Controls' : 'Options'}</span>
            </button>
            <button
              type="button"
              onClick={onViewResults}
              aria-label="View results"
              className="min-h-[34px] min-w-[34px] sm:px-2.5 inline-flex items-center justify-center gap-1 rounded-lg bg-[#141D32] border border-white/10 text-xs font-semibold text-[#E8BD64] cursor-pointer"
            >
              <Trophy className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Results</span>
            </button>
          </div>
        </div>
      </div>

      {/* Host continuity & Outbid banners */}
      <div className="max-w-[1440px] mx-auto px-3 sm:px-5 pt-2 space-y-1.5">
        {canClaimHost && (
          <div className="rounded-xl bg-[#FFAA52]/15 border border-[#FFAA52]/40 px-3 py-2 flex items-center justify-between gap-2 text-xs">
            <span className="text-[#FFAA52] font-medium truncate">
              Host offline — you can take over controls.
            </span>
            <PremiumButton size="sm" variant="gold" loading={busy} onClick={() => void onClaimHost()}>
              Take Over
            </PremiumButton>
          </div>
        )}
        {isOriginalHost && !isHost && room.allowOriginalHostReturn && (
          <div className="rounded-xl bg-[#32D5F5]/12 border border-[#32D5F5]/35 px-3 py-2 flex items-center justify-between gap-2 text-xs">
            <span className="text-[#32D5F5] font-medium truncate">
              Reclaim primary host controls?
            </span>
            <PremiumButton size="sm" variant="secondary" loading={busy} onClick={() => void onReclaimHost()}>
              Reclaim
            </PremiumButton>
          </div>
        )}
        {outbidNotice && (
          <div className="rounded-xl bg-[#FF526A]/18 border border-[#FF526A]/45 px-3 py-2 flex items-center justify-between gap-2 text-xs text-[#FFABB7] animate-page-in">
            <span className="inline-flex items-center gap-1.5 font-semibold truncate">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              {outbidNotice}
            </span>
            <button type="button" onClick={() => setOutbidNotice(null)} className="cursor-pointer shrink-0">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* ==================== MOBILE SINGLE-SCREEN ARENA (< lg) ==================== */}
      <div className="lg:hidden px-3 pt-2 space-y-2.5">
        {/* B. Compact Auction Info Strip */}
        <div className="flex items-center justify-between gap-2 text-[11px] text-[#A0A9BC] px-1">
          <div className="flex items-center gap-1.5 min-w-0 truncate">
            <span className="font-mono tabular-nums font-bold text-[#F5F6FA]">
              Round {roundIndexDisplay}/{room.totalPoolCount}
            </span>
            <span className="text-white/25">·</span>
            <span>{currentRound?.isReauction ? 'Re-Auction' : 'Random Pick'}</span>
          </div>
          {displayChar && (
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="font-bold" style={{ color: tierColor }}>
                {displayChar.tier}-Tier
              </span>
              <span className="text-white/25">·</span>
              <span>{displayChar.category}</span>
            </div>
          )}
        </div>

        {/* C. Compact Horizontal Hero Card (Tap for Full 3D Intelligence Sheet) */}
        <div className="relative">
          {displayChar ? (
            <div
              key={revealKey}
              role="button"
              tabIndex={0}
              onClick={() => setIntelOpen(true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setIntelOpen(true);
                }
              }}
              className="animate-reveal rounded-2xl border overflow-hidden flex min-h-[168px] cursor-pointer active:scale-[0.99] transition-transform"
              style={{
                borderColor: `${stageAccent}80`,
                background: `linear-gradient(135deg, ${displayChar.themeColor}CC 0%, #101729 55%, #0B1020 100%)`,
                boxShadow: `0 12px 30px -16px ${stageAccent}66`,
              }}
            >
              {/* Cropped portrait */}
              <div className="relative w-[100px] min-[375px]:w-[124px] sm:w-[144px] shrink-0 overflow-hidden">
                <CharacterArtwork character={displayChar} compact eager />
                <button
                  type="button"
                  aria-label={isWatched ? 'Remove from watchlist' : 'Watch character'}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleWatchlist(displayChar.id);
                  }}
                  className={`absolute top-2 left-2 w-8 h-8 rounded-lg flex items-center justify-center backdrop-blur-sm border cursor-pointer ${
                    isWatched
                      ? 'bg-[#E8BD64]/25 border-[#E8BD64]/60 text-[#E8BD64]'
                      : 'bg-[#070914]/70 border-white/15 text-white/80'
                  }`}
                >
                  <Star className={`w-3.5 h-3.5 ${isWatched ? 'fill-[#E8BD64]' : ''}`} />
                </button>
              </div>

              {/* Compact intel column */}
              <div className="flex-1 min-w-0 p-3 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-1">
                    <h2 className="font-display text-2xl font-extrabold text-[#F5F6FA] leading-[1.02] truncate">
                      {displayChar.name}
                    </h2>
                    <span className="inline-flex items-center gap-0.5 text-[10px] text-[#32D5F5] shrink-0 pt-0.5">
                      <Info className="w-3 h-3" />
                      3D
                    </span>
                  </div>
                  <div className="text-[11px] text-[#C8D0E0] truncate mt-0.5">
                    {displayChar.realName} · #{displayChar.globalRank}
                  </div>
                  <div className="text-[10px] text-[#A0A9BC] truncate mt-0.5">
                    {displayChar.movieTitle} ({displayChar.movieYear})
                  </div>
                  <div className="text-[10px] text-[#7E8AA3] truncate">
                    {displayChar.actor}
                  </div>
                </div>

                {/* 2x3 Compact Attribute Grid (no overall %) */}
                <div className="grid grid-cols-3 gap-x-2 gap-y-1.5 mt-2">
                  {COMPACT_ATTRS.map((attr) => {
                    const val = displayChar[attr.key];
                    return (
                      <div key={attr.key} className="space-y-0.5">
                        <div className="flex items-center justify-between text-[9px] font-mono leading-none">
                          <span className="text-[#8E9BB4]">{attr.short}</span>
                          <span className="text-[#F5F6FA] font-bold">{val}</span>
                        </div>
                        <div className="h-1 rounded-full bg-black/50 overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${val}%`,
                              background: `linear-gradient(90deg, ${stageAccent}, ${stageSecondary})`,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="h-[168px] rounded-2xl bg-[#0D1324] border border-white/10 flex items-center justify-center text-xs text-[#A0A9BC]">
              Preparing next fighter...
            </div>
          )}

          {/* Non-obscuring reveal shimmer & crisp edge SOLD / UNSOLD banner (portrait stays fully visible) */}
          {showSuspense && displayChar && (
            <div className="pointer-events-none absolute top-2 left-2 right-2 rounded-xl flex items-center justify-center gap-1.5 py-1.5 px-3 bg-[#070914]/90 border border-white/15 z-20 animate-page-in">
              <Sparkles className="w-3.5 h-3.5" style={{ color: stageAccent }} />
              <span className="font-display text-xs tracking-[0.2em] uppercase text-[#F5F6FA]">
                {displayChar.tier === 'S' ? 'S-Tier Incoming' : 'Next Fighter'}
              </span>
            </div>
          )}
          {showStamp && (
            <div className="pointer-events-none absolute left-2 right-2 bottom-2 z-30 flex items-center justify-between gap-2 rounded-xl px-3 py-2 border-2 shadow-xl animate-sold-slam"
              style={{
                background: showStamp.status === 'SOLD' ? 'linear-gradient(90deg, rgba(16,24,42,0.96), rgba(32,26,12,0.96))' : 'linear-gradient(90deg, rgba(36,12,18,0.96), rgba(16,18,32,0.96))',
                borderColor: showStamp.status === 'SOLD' ? (showStamp.tier === 'S' ? '#E8BD64' : '#36D399') : '#FF526A',
              }}
            >
              <div className="min-w-0">
                <div className={`font-display text-lg font-extrabold tracking-widest uppercase leading-none ${
                  showStamp.status === 'SOLD'
                    ? (showStamp.tier === 'S' ? 'text-[#E8BD64]' : 'text-[#36D399]')
                    : 'text-[#FF526A]'
                }`}>
                  {showStamp.status}
                </div>
                <div className="text-[11px] font-semibold text-[#F5F6FA] truncate mt-0.5">
                  {showStamp.status === 'SOLD' ? `To ${showStamp.winnerName}` : `${showStamp.characterName}`}
                </div>
              </div>
              {showStamp.status === 'SOLD' && showStamp.soldPrice !== null && (
                <div className="font-mono text-base font-extrabold text-[#E8BD64] shrink-0">
                  {formatAmount(showStamp.soldPrice, room.currencySymbol, room.displayUnit)}
                </div>
              )}
            </div>
          )}
        </div>

        {/* D. Compact Live Bidding Panel */}
        <div
          className="rounded-2xl bg-[#0D1324]/95 border p-3.5 space-y-2.5"
          style={{ borderColor: `${stageAccent}45` }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-[#A0A9BC] font-semibold">
                {hasFirstBid ? 'Highest Bid' : 'Opening Price'} · Base{' '}
                {formatAmount(currentRound?.startingPrice ?? room.startingBid, room.currencySymbol, room.displayUnit)}
              </div>
              <div
                key={currentRound?.currentBid ?? 0}
                className="font-mono text-3xl font-extrabold tabular-nums leading-tight text-[#E8BD64] animate-bid-pulse"
              >
                {formatAmount(
                  currentRound?.currentBid ?? room.startingBid,
                  room.currencySymbol,
                  room.displayUnit,
                )}
              </div>
              <div className="text-[11px] truncate">
                {currentRound?.highestBidderName ? (
                  <span className="text-[#36D399] font-semibold">
                    {currentRound.highestBidderName}
                    {isHighestBidder ? ' (You lead)' : ''}
                  </span>
                ) : (
                  <span className="text-[#8E9BB4]">Awaiting opening bid</span>
                )}
              </div>
            </div>

            <div className="text-right shrink-0">
              <div className="text-[10px] uppercase tracking-wider text-[#A0A9BC] flex items-center justify-end gap-1">
                <Clock className="w-3 h-3" /> Timer
              </div>
              <div
                className={`font-mono text-4xl font-extrabold tabular-nums leading-none mt-0.5 ${
                  remainingSeconds <= warningThreshold && room.status === 'LIVE' ? 'animate-pulse' : ''
                }`}
                style={{ color: timerColor }}
              >
                {remainingSeconds}s
              </div>
              {room.antiSnipeSeconds > 0 && (
                <div className="text-[9px] text-[#7E8AA3] mt-0.5">
                  +{room.antiSnipeSeconds}s anti-snipe
                </div>
              )}
            </div>
          </div>

          <div className="h-1.5 rounded-full bg-[#070914] overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-150"
              style={{ width: `${progressPct}%`, backgroundColor: timerColor }}
            />
          </div>

          {bidFeedback && (
            <div
              className={`flex items-center gap-1.5 text-[11px] font-semibold ${
                bidFeedback.kind === 'pending'
                  ? 'text-[#32D5F5]'
                  : bidFeedback.kind === 'accepted'
                    ? 'text-[#36D399]'
                    : 'text-[#FF8A9B]'
              }`}
            >
              {bidFeedback.kind === 'pending' && <Loader2 className="w-3 h-3 animate-spin" />}
              {bidFeedback.kind === 'accepted' && <CheckCircle2 className="w-3 h-3" />}
              {bidFeedback.kind === 'rejected' && <AlertTriangle className="w-3 h-3" />}
              <span className="truncate">{bidFeedback.text}</span>
            </div>
          )}
        </div>

        {/* Shared-device selector on mobile */}
        {room.sharedDeviceMode && isModerator && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
            {activePlayers.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedSharedBidderId(p.id)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold shrink-0 cursor-pointer ${
                  activeBidder?.id === p.id
                    ? 'bg-[#E8BD64] text-[#070914]'
                    : 'bg-[#141D32] text-[#A0A9BC]'
                }`}
              >
                {p.displayName}
              </button>
            ))}
          </div>
        )}

        {/* E. Compact Personal Status Strip */}
        {activeBidder && (
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-[#0D1324]/90 border border-white/10 px-2.5 py-2">
              <div className="text-[9px] uppercase tracking-wider text-[#8E9BB4]">My Purse</div>
              <div className="font-mono tabular-nums text-xs font-bold text-[#E8BD64] truncate">
                {formatAmount(activeBidder.purseRemaining, room.currencySymbol, room.displayUnit)}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1324]/90 border border-white/10 px-2.5 py-2">
              <div className="text-[9px] uppercase tracking-wider text-[#8E9BB4]">Slots Left</div>
              <div className="font-mono tabular-nums text-xs font-bold text-[#F5F6FA]">
                {activeBidder.slotsRemaining} / {room.characterSlots}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1324]/90 border border-white/10 px-2.5 py-2">
              <div className="text-[9px] uppercase tracking-wider text-[#8E9BB4]">Signed</div>
              <div className="font-mono tabular-nums text-xs font-bold text-[#36D399]">
                {activeBidder.purchases.length} fighters
              </div>
            </div>
          </div>
        )}

        {/* G. Single Clear Navigation Row on Mobile (No duplicate Host quick bar) */}
        <div className={`grid gap-1 min-[375px]:gap-1.5 ${showTradeButton ? 'grid-cols-5' : 'grid-cols-4'}`}>
          <button
            type="button"
            onClick={() => setMobileSheetTab('teams')}
            className="min-w-0 min-h-[46px] px-0.5 rounded-xl bg-[#0D1324]/90 border border-white/10 hover:border-[#9B6DFF]/45 flex flex-col items-center justify-center gap-0.5 text-[9.5px] min-[375px]:text-[10px] font-semibold text-[#C8D0E0] active:scale-[0.97] cursor-pointer"
          >
            <Users className="w-3.5 h-3.5 text-[#32D5F5]" />
            <span className="max-w-full truncate">Teams {activePlayers.length}</span>
          </button>
          <button
            type="button"
            onClick={() => activeBidder && setTeamPanelPlayerId(activeBidder.id)}
            disabled={!activeBidder}
            className="min-w-0 min-h-[46px] px-0.5 rounded-xl bg-[#0D1324]/90 border border-white/10 hover:border-[#9B6DFF]/45 disabled:opacity-40 flex flex-col items-center justify-center gap-0.5 text-[9.5px] min-[375px]:text-[10px] font-semibold text-[#C8D0E0] active:scale-[0.97] cursor-pointer"
          >
            <List className="w-3.5 h-3.5 text-[#36D399]" />
            <span className="max-w-full truncate">Team{activeBidder ? ` ${activeBidder.purchases.length}` : ''}</span>
          </button>
          {showTradeButton && (
            <button
              type="button"
              onClick={() => openTradeCentre(incomingTradeCount > 0 ? 'inbox' : 'compose')}
              className="relative min-w-0 min-h-[46px] px-0.5 rounded-xl bg-[#0D1324]/90 border border-[#9B6DFF]/30 hover:border-[#9B6DFF]/60 flex flex-col items-center justify-center gap-0.5 text-[9.5px] min-[375px]:text-[10px] font-semibold text-[#E5D8FF] active:scale-[0.97] cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-[#9B6DFF]" />
              <span className="max-w-full truncate">Trade</span>
              {incomingTradeCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#FF526A] text-[9px] font-bold text-white flex items-center justify-center leading-none">
                  {incomingTradeCount}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setMobileSheetTab('recent')}
            className="min-w-0 min-h-[46px] px-0.5 rounded-xl bg-[#0D1324]/90 border border-white/10 hover:border-[#9B6DFF]/45 flex flex-col items-center justify-center gap-0.5 text-[9.5px] min-[375px]:text-[10px] font-semibold text-[#C8D0E0] active:scale-[0.97] cursor-pointer"
          >
            <History className="w-3.5 h-3.5 text-[#E8BD64]" />
            <span className="max-w-full truncate">History{watchlist.length > 0 ? ` ★${watchlist.length}` : ''}</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileSheetTab('log')}
            className="min-w-0 min-h-[46px] px-0.5 rounded-xl bg-[#0D1324]/90 border border-white/10 hover:border-[#9B6DFF]/45 flex flex-col items-center justify-center gap-0.5 text-[9.5px] min-[375px]:text-[10px] font-semibold text-[#C8D0E0] active:scale-[0.97] cursor-pointer"
          >
            <ScrollText className="w-3.5 h-3.5 text-[#32D5F5]" />
            <span className="max-w-full truncate">Log</span>
          </button>
        </div>
      </div>

      {/* ==================== DESKTOP 3-COLUMN ARENA (>= lg) ==================== */}
      <div className="hidden lg:grid max-w-[1440px] 2xl:max-w-[1560px] mx-auto px-4 xl:px-5 pt-5 grid-cols-[225px_minmax(280px,1fr)_315px] xl:grid-cols-[290px_1fr_390px] gap-4 xl:gap-5 items-start">
        {/* LEFT COLUMN: Standings & Purses (natural flow, no mouse-wheel trap) */}
        <aside className="rounded-2xl bg-[#0D1324]/92 border border-white/10 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-bold tracking-wide text-[#F5F6FA] flex items-center gap-1.5">
              <Users className="w-4 h-4 text-[#32D5F5]" />
              Teams ({activePlayers.length}/{room.maxPlayers})
            </h3>
            <span className="text-[10px] font-mono text-[#A0A9BC]">
              {room.soldCount} sold
            </span>
          </div>
          {renderTabBody('teams')}
        </aside>

        {/* CENTRE COLUMN: Full 3D Character Card Stage */}
        <div className="flex flex-col items-center space-y-3">
          <div className="w-full max-w-[410px] flex items-center justify-between text-xs text-[#A0A9BC]">
            <span className="font-mono font-semibold text-[#F5F6FA]">
              Round {roundIndexDisplay} of {room.totalPoolCount}
              {room.reauctionQueueCount > 0 ? ` · +${room.reauctionQueueCount} queue` : ''}
            </span>
            <div className="flex items-center gap-2">
              <span className="capitalize text-[11px]">{room.auctionSpeed} pace</span>
              {displayChar && (
                <button
                  type="button"
                  onClick={() => onToggleWatchlist(displayChar.id)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                    isWatched
                      ? 'bg-[#E8BD64]/20 border-[#E8BD64]/50 text-[#E8BD64]'
                      : 'bg-[#141D32] border-white/10 text-[#A0A9BC] hover:text-white'
                  }`}
                >
                  <Star className={`w-3 h-3 ${isWatched ? 'fill-[#E8BD64]' : ''}`} />
                  {isWatched ? 'Watching' : 'Watch'}
                </button>
              )}
            </div>
          </div>

          <div className="relative w-full max-w-[400px]">
            {displayChar ? (
              <div key={revealKey} className="animate-reveal">
                <CharacterCard3D
                  character={displayChar}
                  size="stage"
                  currencySymbol={room.currencySymbol}
                  displayUnit={room.displayUnit}
                  eager
                />
              </div>
            ) : (
              <div className="h-[550px] rounded-2xl bg-[#0D1324] border border-white/10 flex items-center justify-center text-sm text-[#A0A9BC]">
                Preparing next fighter...
              </div>
            )}

            {showSuspense && displayChar && (
              <div
                className="pointer-events-none absolute top-3 left-3 right-3 rounded-xl py-2 px-4 flex items-center justify-center gap-2 bg-[#070914]/90 border border-white/15 z-20 animate-page-in"
                style={{ boxShadow: `0 8px 24px -10px ${stageAccent}80` }}
              >
                <Sparkles className="w-4 h-4" style={{ color: stageAccent }} />
                <span className="font-display text-sm tracking-[0.24em] uppercase text-[#F5F6FA]">
                  {displayChar.tier === 'S' ? 'S-Tier Incoming' : 'Next Fighter'}
                </span>
              </div>
            )}

            {showStamp && (
              <div
                className="pointer-events-none absolute left-3 right-3 bottom-3 rounded-xl border-2 px-4 py-3 flex items-center justify-between gap-3 z-30 shadow-2xl animate-sold-slam"
                style={{
                  background:
                    showStamp.status === 'SOLD'
                      ? 'linear-gradient(100deg, rgba(9,14,26,0.96), rgba(32,26,12,0.96))'
                      : 'linear-gradient(100deg, rgba(36,12,18,0.96), rgba(14,16,28,0.96))',
                  borderColor:
                    showStamp.status === 'SOLD'
                      ? showStamp.tier === 'S'
                        ? '#E8BD64'
                        : '#36D399'
                      : '#FF526A',
                }}
              >
                <div className="min-w-0">
                  <div
                    className={`font-display text-2xl font-extrabold tracking-widest uppercase leading-none ${
                      showStamp.status === 'SOLD'
                        ? showStamp.tier === 'S'
                          ? 'text-[#E8BD64]'
                          : 'text-[#36D399]'
                        : 'text-[#FF526A]'
                    }`}
                  >
                    {showStamp.status}
                  </div>
                  <div className="text-xs font-semibold text-[#F5F6FA] truncate mt-0.5">
                    {showStamp.status === 'SOLD'
                      ? `Sold to ${showStamp.winnerName}`
                      : `${showStamp.characterName} went unsold`}
                  </div>
                </div>
                {showStamp.status === 'SOLD' && showStamp.soldPrice !== null && (
                  <div className="font-mono text-xl font-extrabold text-[#E8BD64] shrink-0">
                    {formatAmount(showStamp.soldPrice, room.currencySymbol, room.displayUnit)}
                  </div>
                )}
              </div>
            )}
          </div>
          <p className="text-xs text-[#7E8AA3]">Click the card to flip for full movie dossier.</p>
        </div>

        {/* RIGHT COLUMN: Bid Command, Timer & Tabs (natural page flow) */}
        <div className="space-y-4">
          {/* Countdown & Highest Bid Panel */}
          <div
            className="rounded-2xl bg-[#0D1324]/95 border p-5 space-y-4"
            style={{ borderColor: `${stageAccent}45` }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A0A9BC]">
                  {hasFirstBid ? 'Current Highest Bid' : 'Opening Price'}
                </div>
                <div
                  key={currentRound?.currentBid ?? 0}
                  className="font-mono text-4xl font-extrabold tabular-nums mt-1 text-[#E8BD64] animate-bid-pulse"
                >
                  {formatAmount(
                    currentRound?.currentBid ?? room.startingBid,
                    room.currencySymbol,
                    room.displayUnit,
                  )}
                </div>
                <div className="text-xs mt-1">
                  {currentRound?.highestBidderName ? (
                    <span className="text-[#36D399] font-semibold">
                      Leading: {currentRound.highestBidderName}
                      {isHighestBidder ? ' (You)' : ''}
                    </span>
                  ) : (
                    <span className="text-[#A0A9BC]">Waiting for opening bid...</span>
                  )}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[11px] uppercase tracking-wider text-[#A0A9BC]">Timer</div>
                <div
                  className={`font-mono text-4xl font-extrabold tabular-nums leading-none mt-1 ${
                    remainingSeconds <= warningThreshold && room.status === 'LIVE' ? 'animate-pulse' : ''
                  }`}
                  style={{ color: timerColor }}
                >
                  {remainingSeconds}s
                </div>
                <div className="text-[10px] text-[#7E8AA3] mt-1">
                  {room.antiSnipeSeconds > 0 ? `+${room.antiSnipeSeconds}s snipe guard` : 'No snipe guard'}
                </div>
              </div>
            </div>

            <div className="h-2 rounded-full bg-[#070914] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-150"
                style={{ width: `${progressPct}%`, backgroundColor: timerColor }}
              />
            </div>

            {activeBidder && (
              <div className="flex items-center justify-between pt-2.5 border-t border-white/8 text-xs">
                <span className="text-[#A0A9BC]">
                  Purse:{' '}
                  <strong className="font-mono text-[#E8BD64]">
                    {formatAmount(activeBidder.purseRemaining, room.currencySymbol, room.displayUnit)}
                  </strong>
                </span>
                <span className="text-[#A0A9BC]">
                  Slots:{' '}
                  <strong className="font-mono text-[#F5F6FA]">
                    {activeBidder.slotsRemaining}/{room.characterSlots}
                  </strong>
                </span>
              </div>
            )}

            {/* Shared device selector */}
            {room.sharedDeviceMode && isModerator && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/8 text-xs">
                <span className="text-[#A0A9BC] mr-1">Bid as:</span>
                {activePlayers.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedSharedBidderId(p.id)}
                    className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                      activeBidder?.id === p.id ? 'bg-[#E8BD64] text-[#070914]' : 'bg-[#141D32] text-[#A0A9BC]'
                    }`}
                  >
                    {p.displayName}
                  </button>
                ))}
              </div>
            )}

            {/* Bid Controls */}
            {budgetBlockedReason ? (
              <div className="py-2 text-center text-xs font-semibold text-[#FFAA52]">
                {budgetBlockedReason}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="grid grid-cols-4 gap-2">
                  {increments.map((inc) => {
                    const base = hasFirstBid
                      ? currentRound?.currentBid ?? room.startingBid
                      : currentRound?.startingPrice ?? room.startingBid;
                    const target = roundMoney(hasFirstBid ? base + inc : base + (inc > increments[0] ? inc : 0));
                    const affordable = activeBidder ? activeBidder.purseRemaining >= target : false;
                    return (
                      <button
                        key={inc}
                        type="button"
                        disabled={!canBid || busy || !affordable}
                        onClick={() => handleIncrementBid(inc)}
                        className="min-h-[48px] rounded-xl bg-[#19243B] border border-[#32D5F5]/30 hover:bg-[#32D5F5] hover:text-[#070914] disabled:opacity-35 disabled:cursor-not-allowed active:scale-[0.96] transition-all cursor-pointer"
                      >
                        <div className="font-mono text-xs font-extrabold">+{inc}</div>
                        <div className="font-mono text-[9px] opacity-80">
                          {formatAmount(target, room.currencySymbol, room.displayUnit)}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <form onSubmit={handleCustomBidSubmit} className="flex gap-2">
                  <input
                    type="number"
                    step="0.5"
                    min={minValidBid}
                    value={customBid}
                    onChange={(e) => setCustomBid(e.target.value)}
                    placeholder={`≥ ${minValidBid}`}
                    className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-[#141D32] border border-white/12 text-sm font-mono text-[#F5F6FA] focus:border-[#E8BD64] focus:outline-none"
                  />
                  <PremiumButton type="submit" variant="gold" loading={busy} disabled={!canBid}>
                    <Send className="w-3.5 h-3.5" />
                    Bid
                  </PremiumButton>
                  <PremiumButton
                    variant="secondary"
                    disabled={room.status !== 'LIVE' || !activeBidder || isHighestBidder || hasPassed || busy}
                    onClick={() => void handlePass()}
                  >
                    {hasPassed ? 'Out' : 'Pass'}
                  </PremiumButton>
                </form>
              </div>
            )}

            {pendingConfirmBid !== null && (
              <div className="rounded-xl bg-[#E8BD64]/14 border border-[#E8BD64]/45 p-2.5 flex items-center justify-between gap-2 text-xs">
                <span className="text-[#F5F6FA] font-semibold">
                  Bid{' '}
                  <strong className="font-mono text-[#E8BD64]">
                    {formatAmount(pendingConfirmBid, room.currencySymbol, room.displayUnit)}
                  </strong>
                  ?
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPendingConfirmBid(null)}
                    className="px-2.5 py-1 rounded-lg bg-[#141D32] text-[#A0A9BC] font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void submitBid(pendingConfirmBid, true)}
                    className="px-3 py-1 rounded-lg bg-[#E8BD64] text-[#070914] font-bold cursor-pointer"
                  >
                    Confirm
                  </button>
                </div>
              </div>
            )}

            {bidFeedback && (
              <div
                className={`flex items-center gap-1.5 text-xs font-semibold ${
                  bidFeedback.kind === 'pending'
                    ? 'text-[#32D5F5]'
                    : bidFeedback.kind === 'accepted'
                      ? 'text-[#36D399]'
                      : 'text-[#FF8A9B]'
                }`}
              >
                {bidFeedback.kind === 'pending' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {bidFeedback.kind === 'accepted' && <CheckCircle2 className="w-3.5 h-3.5" />}
                {bidFeedback.kind === 'rejected' && <AlertTriangle className="w-3.5 h-3.5" />}
                <span>{bidFeedback.text}</span>
              </div>
            )}
          </div>

          {/* Right Tabbed History (My Team, Trade, Host Controls & Audit live at single dedicated entry points) */}
          <div className="rounded-2xl bg-[#0D1324]/92 border border-white/10 p-3.5 space-y-3">
            <div className="flex items-center gap-1 border-b border-white/10 pb-2 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'bids', label: 'Bids' },
                  { id: 'recent', label: 'Recent' },
                  { id: 'log', label: 'Log' },
                ] as Array<{ id: InfoTab; label: string }>
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDesktopTab(t.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    desktopTab === t.id
                      ? 'bg-[#9B6DFF]/22 text-[#F5F6FA]'
                      : 'text-[#A0A9BC] hover:text-[#F5F6FA]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div>
              {renderTabBody(desktopTab)}
            </div>
          </div>
        </div>
      </div>

      {/* ==================== F. MOBILE FIXED BOTTOM BID DOCK ==================== */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#080C1A]/97 backdrop-blur-xl border-t border-white/14 px-3 pt-2 pb-safe space-y-1.5 shadow-[0_-10px_30px_rgba(0,0,0,0.65)]">
        {pendingConfirmBid !== null && (
          <div className="rounded-xl bg-[#E8BD64]/16 border border-[#E8BD64]/50 px-3 py-1.5 flex items-center justify-between gap-2 text-xs">
            <span className="text-[#F5F6FA] font-semibold truncate">
              Confirm{' '}
              <strong className="font-mono text-[#E8BD64]">
                {formatAmount(pendingConfirmBid, room.currencySymbol, room.displayUnit)}
              </strong>
              ?
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setPendingConfirmBid(null)}
                className="px-2 py-1 rounded-lg bg-[#141D32] text-[#A0A9BC] font-semibold cursor-pointer"
              >
                No
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void submitBid(pendingConfirmBid, true)}
                className="px-3 py-1 rounded-lg bg-[#E8BD64] text-[#070914] font-extrabold cursor-pointer"
              >
                Yes
              </button>
            </div>
          </div>
        )}
        {budgetBlockedReason ? (
          <div className="py-3 text-center text-xs font-semibold text-[#FFAA52]">
            {budgetBlockedReason}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-4 gap-1.5">
              {increments.map((inc) => {
                const base = hasFirstBid
                  ? currentRound?.currentBid ?? room.startingBid
                  : currentRound?.startingPrice ?? room.startingBid;
                const target = roundMoney(hasFirstBid ? base + inc : base + (inc > increments[0] ? inc : 0));
                const affordable = activeBidder ? activeBidder.purseRemaining >= target : false;
                return (
                  <button
                    key={inc}
                    type="button"
                    disabled={!canBid || busy || !affordable}
                    onClick={() => handleIncrementBid(inc)}
                    className="min-h-[42px] rounded-xl bg-[#19243B] border border-[#32D5F5]/35 text-[#F5F6FA] active:scale-[0.95] disabled:opacity-35 transition-transform cursor-pointer"
                  >
                    <div className="font-mono text-xs font-extrabold leading-none">+{inc}</div>
                    <div className="font-mono text-[9px] text-[#32D5F5] leading-none mt-0.5">
                      {formatAmount(target, room.currencySymbol, room.displayUnit)}
                    </div>
                  </button>
                );
              })}
            </div>
            <form onSubmit={handleCustomBidSubmit} className="flex gap-1.5">
              <input
                type="number"
                inputMode="decimal"
                step="0.5"
                min={minValidBid}
                value={customBid}
                onChange={(e) => setCustomBid(e.target.value)}
                placeholder={`Min ${minValidBid}`}
                className="flex-1 min-w-0 min-h-[46px] px-3 rounded-xl bg-[#141D32] border border-white/14 text-sm font-mono text-[#F5F6FA] focus:border-[#E8BD64] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!canBid || busy}
                className="min-h-[46px] px-5 rounded-xl bg-gradient-to-r from-[#E8BD64] to-[#D4A23F] text-[#070914] text-sm font-extrabold inline-flex items-center justify-center gap-1.5 active:scale-[0.96] disabled:opacity-40 cursor-pointer shrink-0 shadow-[0_6px_18px_-6px_rgba(232,189,100,0.6)]"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                BID
              </button>
              <button
                type="button"
                disabled={room.status !== 'LIVE' || !activeBidder || isHighestBidder || hasPassed || busy}
                onClick={() => void handlePass()}
                className="min-h-[46px] px-3.5 rounded-xl bg-[#141D32] border border-white/12 text-xs font-semibold text-[#C8D0E0] active:scale-[0.96] disabled:opacity-35 cursor-pointer shrink-0"
              >
                {hasPassed ? 'Out' : 'Pass'}
              </button>
            </form>
          </>
        )}
      </div>

      {/* ==================== MOBILE SECONDARY INFO BOTTOM SHEET ==================== */}
      {mobileSheetTab && (
        <div className="lg:hidden fixed inset-0 z-[65] flex flex-col justify-end">
          <button
            type="button"
            aria-label="Close panel"
            onClick={() => setMobileSheetTab(null)}
            className="absolute inset-0 bg-black/70 backdrop-blur-[2px] cursor-pointer"
          />
          <div className="relative z-10 w-full max-h-[78vh] flex flex-col rounded-t-2xl bg-[#0B1020] border-t border-white/15 animate-sheet-up pb-safe">
            <div className="flex justify-center pt-2.5 pb-1 shrink-0">
              <div className="w-10 h-1 rounded-full bg-white/20" />
            </div>
            <div className="flex items-center justify-between gap-2 px-3 pb-2.5 border-b border-white/10 shrink-0">
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'teams', label: 'Teams' },
                    { id: 'recent', label: 'History' },
                    { id: 'log', label: 'Log' },
                  ] as Array<{ id: MobileSheetTab; label: string }>
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setMobileSheetTab(t.id)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                      mobileSheetTab === t.id
                        ? 'bg-[#9B6DFF]/25 text-[#F5F6FA]'
                        : 'text-[#A0A9BC]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setMobileSheetTab(null)}
                aria-label="Back to auction"
                className="min-h-[34px] inline-flex items-center gap-1 px-2.5 rounded-lg bg-[#141D32] border border-white/10 text-xs font-semibold text-[#F5F6FA] cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-[#32D5F5]" />
                <span>Back</span>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto clean-scroll p-3">
              {renderTabBody(mobileSheetTab)}
            </div>
          </div>
        </div>
      )}

      {/* ==================== FULL-SCREEN 3D INTELLIGENCE SHEET ==================== */}
      <CharacterIntelligenceSheet
        open={intelOpen}
        onClose={() => setIntelOpen(false)}
        character={displayChar}
        currencySymbol={room.currencySymbol}
        displayUnit={room.displayUnit}
        currentBid={currentRound?.currentBid ?? room.startingBid}
        remainingSeconds={remainingSeconds}
        highestBidderName={currentRound?.highestBidderName ?? null}
        watched={isWatched}
        onToggleWatch={onToggleWatchlist}
      />

      {/* ==================== HOST CONTROL CENTRE ==================== */}
      <HostControlCentre
        open={controlOpen}
        onClose={() => setControlOpen(false)}
        snapshot={state}
        isModerator={isModerator}
        isHost={isHost}
        audioPrefs={audioPrefs}
        reduceMotion={reduceMotion}
        confirmBeforeBid={confirmBeforeBid}
        lastBidRttMs={lastBidRttMs}
        lastServerProcessMs={lastServerProcessMs}
        onUpdateAudioPrefs={onUpdateAudioPrefs}
        onToggleReduceMotion={onToggleReduceMotion}
        onToggleConfirmBeforeBid={onToggleConfirmBeforeBid}
        onUpdateSettings={onUpdateSettings}
        onAdjustTimer={onAdjustTimer}
        onPause={onPause}
        onResume={onResume}
        onSkip={onSkip}
        onEndAuction={onEndAuction}
        onRequeueUnsold={onRequeueUnsold}
        onAppointCoHost={onAppointCoHost}
        onTransferHost={onTransferHost}
        onRemovePlayer={onRemovePlayer}
      />

      {/* ==================== MY TEAM / PLAYER COLLECTION PANEL ==================== */}
      <MyTeamPanel
        open={teamPanelPlayerId !== null}
        onClose={() => setTeamPanelPlayerId(null)}
        snapshot={state}
        characterMap={charactersMap}
        targetPlayerId={teamPanelPlayerId}
        onProposeTrade={
          room.tradingEnabled
            ? (charId) => {
                setTeamPanelPlayerId(null);
                openTradeCentre('compose', charId);
              }
            : undefined
        }
      />

      {/* ==================== PLAYER-TO-PLAYER TRADE CENTRE ==================== */}
      <TradeCenterModal
        open={tradeOpen}
        onClose={() => setTradeOpen(false)}
        snapshot={state}
        characterMap={charactersMap}
        initialTab={tradeInitialTab}
        initialOfferedCharId={tradeInitialCharId}
        onProposeTrade={onProposeTrade}
        onRespondTrade={onRespondTrade}
      />
    </div>
  );
}
