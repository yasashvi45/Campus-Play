import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { onAuthStateChanged } from 'firebase/auth';
import { ArrowLeft, Menu, SlidersHorizontal, X } from 'lucide-react';
import type {
  AuctionSpeed,
  AuthUserSummary,
  BidAcceptedDelta,
  BudgetExhaustedPolicy,
  ChampionshipResultsPayload,
  CharacterRecord,
  CurrencyCode,
  DisplayUnit,
  HostHandoverPolicy,
  RemovedPlayerPolicy,
  RoomStateSnapshot,
  RoomSummary,
  UnsoldRule,
} from './shared/types.ts';
import {
  apiRequest,
  clearGuestSessionCookie,
  getActiveBearerToken,
  setMemoryGuestToken,
} from './lib/api.ts';
import { auth, logOutFirebase, signInWithGoogle } from './lib/firebase.ts';
import { soundEngine, type AudioPreferences } from './lib/sound.ts';
import { extractRoomCodeFromInput, extractRoomCodeFromLocation } from './lib/invite.ts';
import { getSocketUrl } from './lib/config.ts';
import { AuthModal } from './components/AuthModal.tsx';
import { AccountMenu } from './components/AccountMenu.tsx';
import { HowToPlayModal } from './components/HowToPlayModal.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import type { HostSettingsPatch } from './components/HostControlCentre.tsx';
import { HomeView } from './views/HomeView.tsx';
import { CharacterLibraryView } from './views/CharacterLibraryView.tsx';
import { CreateRoomView } from './views/CreateRoomView.tsx';
import { RoomsHubView } from './views/RoomsHubView.tsx';
import { LobbyView } from './views/LobbyView.tsx';
import { LiveAuctionView } from './views/LiveAuctionView.tsx';
import { ResultsView } from './views/ResultsView.tsx';

type ViewMode = 'home' | 'create' | 'rooms' | 'characters' | 'room' | 'results';
type ConnectionState = 'connected' | 'reconnecting' | 'offline' | 'reconnected';

function applyBidDeltaToSnapshot(
  prev: RoomStateSnapshot | null,
  delta: BidAcceptedDelta,
): RoomStateSnapshot | null {
  if (!prev || prev.room.id !== delta.roomId) return prev;
  if (!prev.currentRound || prev.currentRound.id !== delta.roundId) return prev;
  const alreadyHasBid = prev.bidHistory.some((b) => b.id === delta.bidEntry.id);
  const alreadyHasEvent = prev.recentEvents.some((e) => e.id === delta.eventEntry.id);
  const isMyBid = prev.mePlayerId !== null && delta.bidEntry.playerId === prev.mePlayerId;
  const charName = prev.currentRound.character?.name ?? prev.currentRound.characterId;
  const myBidEntry = {
    id: delta.bidEntry.id,
    characterName: charName,
    bidAmount: delta.bidEntry.bidAmount,
    acceptedAt: delta.bidEntry.acceptedAt,
  };
  return {
    ...prev,
    serverNow: Math.max(prev.serverNow, delta.serverNow),
    currentRound: {
      ...prev.currentRound,
      currentBid: Math.max(prev.currentRound.currentBid, delta.currentBid),
      highestBidderPlayerId: delta.highestBidderPlayerId,
      highestBidderName: delta.highestBidderName,
      passedPlayerIds: delta.passedPlayerIds,
      endsAt: delta.endsAt,
    },
    bidHistory: alreadyHasBid ? prev.bidHistory : [delta.bidEntry, ...prev.bidHistory].slice(0, 60),
    myBids:
      isMyBid && !prev.myBids.some((b) => b.id === delta.bidEntry.id)
        ? [myBidEntry, ...prev.myBids].slice(0, 60)
        : prev.myBids,
    recentEvents: alreadyHasEvent
      ? prev.recentEvents
      : [delta.eventEntry, ...prev.recentEvents].slice(0, 80),
    players: alreadyHasBid
      ? prev.players
      : prev.players.map((p) =>
          p.id === delta.bidEntry.playerId ? { ...p, bidCount: p.bidCount + 1 } : p,
        ),
  };
}

export default function App() {
  const [view, setView] = useState<ViewMode>('home');
  const [user, setUser] = useState<AuthUserSummary | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<null | (() => void)>(null);

  const [characters, setCharacters] = useState<CharacterRecord[]>([]);
  const [charsLoading, setCharsLoading] = useState(true);

  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(false);
  const [includeHiddenRooms, setIncludeHiddenRooms] = useState(false);

  const [roomState, setRoomState] = useState<RoomStateSnapshot | null>(null);
  const [activeRooms, setActiveRooms] = useState<RoomSummary[]>([]);
  const [sessionReady, setSessionReady] = useState(false);
  const [results, setResults] = useState<ChampionshipResultsPayload | null>(null);
  const [roomAccessError, setRoomAccessError] = useState<{
    code: string;
    message: string;
    isNotFound: boolean;
  } | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'error' | 'info' } | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connected',
  );
  const [watchlist, setWatchlist] = useState<string[]>([]);

  const [audioPrefs, setAudioPrefs] = useState<AudioPreferences>(() => soundEngine.getPrefs());
  const [reduceMotion, setReduceMotion] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('campus_play_reduce_motion') === '1';
    } catch {
      return false;
    }
  });
  const [confirmBeforeBid, setConfirmBeforeBid] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('campus_play_confirm_bid') === '1';
    } catch {
      return false;
    }
  });
  const [lastBidRttMs, setLastBidRttMs] = useState<number | null>(null);
  const [lastServerProcessMs, setLastServerProcessMs] = useState<number | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const activeRoomIdRef = useRef<string | null>(null);
  const currentUserIdRef = useRef<number | null>(null);
  const hadDisconnectRef = useRef(false);
  const reconnectedTimerRef = useRef<number | null>(null);
  const didBootUrlRef = useRef(false);
  const pendingInviteCodeRef = useRef<string | null>(null);

  useEffect(() => {
    currentUserIdRef.current = user?.id ?? null;
  }, [user]);

  useEffect(() => {
    return soundEngine.subscribe((next) => setAudioPrefs(next));
  }, []);

  const toggleReduceMotion = () => {
    setReduceMotion((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('campus_play_reduce_motion', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleConfirmBeforeBid = () => {
    setConfirmBeforeBid((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('campus_play_confirm_bid', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleUpdateAudioPrefs = (partial: Partial<AudioPreferences>) => {
    soundEngine.updatePrefs(partial);
  };

  const charactersMap = useMemo(
    () => new Map(characters.map((c) => [c.id, c])),
    [characters],
  );

  const showToast = useCallback((text: string, tone: 'error' | 'info' = 'info') => {
    setToast({ text, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  }, []);

  // Per-room watchlist persisted in localStorage
  useEffect(() => {
    const roomId = roomState?.room.id;
    if (!roomId) {
      setWatchlist([]);
      return;
    }
    try {
      const raw = window.localStorage.getItem(`campus_play_watchlist_${roomId}`);
      const parsed = raw ? JSON.parse(raw) : [];
      setWatchlist(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
    } catch {
      setWatchlist([]);
    }
  }, [roomState?.room.id]);

  const handleToggleWatchlist = useCallback(
    (characterId: string) => {
      const roomId = activeRoomIdRef.current;
      setWatchlist((prev) => {
        const next = prev.includes(characterId)
          ? prev.filter((id) => id !== characterId)
          : [...prev, characterId];
        if (roomId) {
          try {
            window.localStorage.setItem(`campus_play_watchlist_${roomId}`, JSON.stringify(next));
          } catch {
            // ignore storage quota errors
          }
        }
        return next;
      });
    },
    [],
  );

  // Load combat-only Marvel movie character catalog
  const refreshCharacters = useCallback(async () => {
    setCharsLoading(true);
    try {
      const res = await apiRequest<{ characters: CharacterRecord[] }>('/api/characters');
      setCharacters(res.characters);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load characters.', 'error');
    } finally {
      setCharsLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void refreshCharacters();
  }, [refreshCharacters]);

  const refreshActiveRooms = useCallback(async () => {
    try {
      const res = await apiRequest<{ user: AuthUserSummary | null; activeRooms: RoomSummary[] }>(
        '/api/auth/restore',
      );
      setActiveRooms(res.activeRooms ?? []);
      return res;
    } catch {
      return { user: null, activeRooms: [] as RoomSummary[] };
    }
  }, []);

  // Boot session restoration BEFORE processing ?room=CODE so guests never drop to spectator
  useEffect(() => {
    let cancelled = false;
    const boot = async () => {
      try {
        await auth.authStateReady();
        if (auth.currentUser) {
          setMemoryGuestToken(null);
          const res = await apiRequest<{ user: AuthUserSummary }>(
            '/api/auth/google',
            { method: 'POST' },
            true,
          );
          if (!cancelled) {
            currentUserIdRef.current = res.user.id;
            setUser(res.user);
            const restored = await apiRequest<{
              user: AuthUserSummary | null;
              activeRooms: RoomSummary[];
            }>('/api/auth/restore').catch(() => ({ user: null, activeRooms: [] as RoomSummary[] }));
            if (!cancelled) setActiveRooms(restored.activeRooms ?? []);
          }
        } else {
          const res = await apiRequest<{
            user: AuthUserSummary | null;
            activeRooms: RoomSummary[];
          }>('/api/auth/restore');
          if (!cancelled) {
            if (res.user) {
              currentUserIdRef.current = res.user.id;
              setUser(res.user);
            }
            setActiveRooms(res.activeRooms ?? []);
          }
        }
      } catch {
        // continue signed out
      } finally {
        if (!cancelled) setSessionReady(true);
      }
    };
    void boot();
    return () => {
      cancelled = true;
    };
  }, []);

  // Listen to subsequent Firebase Auth state changes (e.g. token refresh / Google sign-in)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        try {
          setMemoryGuestToken(null);
          const res = await apiRequest<{ user: AuthUserSummary }>(
            '/api/auth/google',
            { method: 'POST' },
            true,
          );
          currentUserIdRef.current = res.user.id;
          setUser(res.user);
          void refreshActiveRooms();
        } catch {
          // ignore transient sync errors
        }
      }
    });
    return () => unsub();
  }, [refreshActiveRooms]);

  // Initialize Socket.IO real-time client
  useEffect(() => {
    const socketUrl = getSocketUrl();
    const socketOptions = {
      transports: ['websocket', 'polling'] as ('websocket' | 'polling')[],
      autoConnect: true,
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 600,
    };
    const socket = socketUrl ? io(socketUrl, socketOptions) : io(socketOptions);
    socketRef.current = socket;

    const syncSnapshot = (incoming: RoomStateSnapshot) => {
      setRoomState((prev) => {
        if (!incoming?.room) return prev;
        if (activeRoomIdRef.current && incoming.room.id !== activeRoomIdRef.current) {
          return prev;
        }
        const viewerId = currentUserIdRef.current;
        const meRow =
          viewerId !== null
            ? incoming.players.find((p) => p.userId === viewerId) ?? null
            : prev && prev.room.id === incoming.room.id
              ? incoming.players.find((p) => p.id === prev.mePlayerId) ?? null
              : null;
        const meRemoved = Boolean(meRow?.isRemoved);
        const mePlayer = meRemoved ? null : meRow;

        const isHost =
          meRemoved
            ? false
            : viewerId !== null
              ? incoming.room.hostUserId === viewerId
              : prev && prev.room.id === incoming.room.id
                ? prev.isHost
                : incoming.isHost;
        const isCoHost =
          meRemoved
            ? false
            : viewerId !== null
              ? incoming.room.coHostUserId === viewerId
              : prev && prev.room.id === incoming.room.id
                ? prev.isCoHost
                : incoming.isCoHost;
        const isOriginalHost =
          meRemoved
            ? false
            : viewerId !== null
              ? incoming.room.originalHostUserId === viewerId
              : prev && prev.room.id === incoming.room.id
                ? prev.isOriginalHost
                : incoming.isOriginalHost;

        let canClaimHost = meRemoved ? false : incoming.canClaimHost;
        if (!meRemoved && viewerId !== null && !isHost && mePlayer && incoming.room.status !== 'COMPLETED' && incoming.room.status !== 'ARCHIVED') {
          const primaryHostRow = incoming.players.find((p) => p.userId === incoming.room.hostUserId);
          const hostOffline = primaryHostRow ? primaryHostRow.connectionStatus === 'offline' : true;
          if (hostOffline) {
            const coHostOnline =
              incoming.room.coHostUserId !== null &&
              incoming.players.some(
                (p) =>
                  !p.isRemoved &&
                  p.userId === incoming.room.coHostUserId &&
                  p.connectionStatus === 'online',
              );
            if (isCoHost) {
              canClaimHost = true;
            } else if (incoming.room.hostHandoverPolicy !== 'cohost_only' && !coHostOnline) {
              const earliestOnline = incoming.players.find(
                (p) =>
                  !p.isRemoved &&
                  p.userId !== incoming.room.hostUserId &&
                  p.connectionStatus === 'online',
              );
              canClaimHost = earliestOnline?.userId === viewerId;
            } else {
              canClaimHost = false;
            }
          } else {
            canClaimHost = false;
          }
        }

        // Preserve moderator audit eventData if incoming broadcast was sanitized
        const mergedEvents =
          (isHost || isCoHost) && prev && prev.room.id === incoming.room.id
            ? incoming.recentEvents.map((ev) => {
                if (ev.eventData) return ev;
                const old = prev.recentEvents.find((o) => o.id === ev.id);
                return old?.eventData ? { ...ev, eventData: old.eventData } : ev;
              })
            : incoming.recentEvents;

        const isSpectator =
          meRemoved
            ? true
            : viewerId !== null
              ? !mePlayer
              : prev && prev.room.id === incoming.room.id
                ? prev.isSpectator
                : incoming.isSpectator;

        const mergedMyBids =
          incoming.myBids && incoming.myBids.length > 0
            ? incoming.myBids
            : prev && prev.room.id === incoming.room.id
              ? prev.myBids
              : incoming.myBids ?? [];

        return {
          ...incoming,
          recentEvents: mergedEvents,
          myBids: mergedMyBids,
          mePlayerId: mePlayer?.id ?? null,
          isHost,
          isCoHost,
          isOriginalHost,
          isSpectator,
          canClaimHost,
        };
      });
    };

    const applyBidDelta = (delta: BidAcceptedDelta) => {
      if (!delta || delta.roomId !== activeRoomIdRef.current) return;
      if (typeof delta.serverProcessMs === 'number') {
        setLastServerProcessMs(delta.serverProcessMs);
      }
      setRoomState((prev) => applyBidDeltaToSnapshot(prev, delta));
    };

    socket.on('room:state', syncSnapshot);
    socket.on('room:settings_updated', syncSnapshot);
    socket.on('host:changed', syncSnapshot);
    socket.on('auction:round_started', syncSnapshot);
    socket.on('auction:bid_accepted', (payload: BidAcceptedDelta | RoomStateSnapshot) => {
      if (payload && 'bidEntry' in payload && 'roundId' in payload) {
        applyBidDelta(payload);
      } else if (payload && 'room' in payload) {
        syncSnapshot(payload);
      }
    });
    socket.on('auction:timer_adjusted', syncSnapshot);
    socket.on('auction:round_ended', syncSnapshot);
    socket.on('auction:paused', (snapshot: RoomStateSnapshot) => {
      syncSnapshot(snapshot);
      if (soundEngine.canTriggerEvent('paused', `${snapshot.room.id}-${snapshot.room.pausedRemainingMs ?? 'p'}`, 1000)) {
        soundEngine.playPause();
      }
    });
    socket.on('auction:resumed', (snapshot: RoomStateSnapshot) => {
      syncSnapshot(snapshot);
      if (soundEngine.canTriggerEvent('resumed', `${snapshot.room.id}-${snapshot.currentRound?.id ?? 'r'}`, 1000)) {
        soundEngine.playResume();
      }
    });
    socket.on('trade:updated', (payload: {
      kind?: string;
      tradeId?: string;
      proposerName?: string;
      recipientName?: string;
    }) => {
      const eventId = payload?.tradeId ?? `${payload?.kind ?? 'u'}-${payload?.proposerName ?? ''}-${payload?.recipientName ?? ''}`;
      if (payload?.kind === 'proposed') {
        showToast(`New trade offer: ${payload.proposerName ?? 'Player'} → ${payload.recipientName ?? 'Player'}`);
      } else if (payload?.kind === 'countered') {
        showToast(`Counter-offer sent: ${payload.proposerName ?? 'Player'} → ${payload.recipientName ?? 'Player'}`);
      } else if (payload?.kind === 'rejected') {
        if (soundEngine.canTriggerEvent('trade_rejected', eventId, 1200)) {
          soundEngine.playTradeRejected();
        }
        showToast(`Trade offer declined by ${payload.recipientName ?? 'player'}.`);
      } else if (payload?.kind === 'cancelled') {
        showToast(`Trade offer cancelled by ${payload.proposerName ?? 'player'}.`);
      }
    });

    socket.on('trade:completed', (payload: {
      tradeId?: string;
      proposerName?: string;
      recipientName?: string;
    }) => {
      const eventId = payload?.tradeId ?? `${payload?.proposerName ?? ''}-${payload?.recipientName ?? ''}`;
      if (soundEngine.canTriggerEvent('trade_accepted', eventId, 1200)) {
        soundEngine.playTradeAccepted();
      }
      showToast(
        `Trade completed between ${payload.proposerName ?? 'Player'} and ${payload.recipientName ?? 'Player'}!`,
      );
    });

    socket.on('player:removed', (payload: {
      displayName?: string;
      removedUserId?: number;
      reason?: string | null;
      releasedCount?: number;
    }) => {
      if (payload?.removedUserId && payload.removedUserId === currentUserIdRef.current) {
        const roomId = activeRoomIdRef.current;
        if (roomId) socket.emit('room:leave', { roomId });
        activeRoomIdRef.current = null;
        setRoomState(null);
        window.history.replaceState(null, '', '/');
        setView('rooms');
        showToast(
          payload.reason
            ? `You were removed from the room: ${payload.reason}`
            : 'You were removed from the room by the host.',
          'error',
        );
      } else if (payload?.displayName) {
        showToast(
          payload.releasedCount
            ? `${payload.displayName} was removed (${payload.releasedCount} fighter(s) returned to pool).`
            : `${payload.displayName} was removed from the room.`,
        );
      }
    });

    socket.on('room:deleted', (payload: { roomId?: string; roomName?: string }) => {
      if (payload?.roomId && activeRoomIdRef.current === payload.roomId) {
        activeRoomIdRef.current = null;
        setRoomState(null);
        setResults(null);
        window.history.replaceState({ cpView: 'rooms' }, '', '/');
        setView('rooms');
        showToast(
          payload.roomName
            ? `Waiting room "${payload.roomName}" was deleted by the host.`
            : 'This waiting room was deleted by the host.',
          'info',
        );
      }
    });

    socket.on('auction:completed', async (snapshot: RoomStateSnapshot) => {
      syncSnapshot(snapshot);
      if (activeRoomIdRef.current === snapshot.room.id) {
        if (soundEngine.canTriggerEvent('auction_completed', snapshot.room.id, 3000)) {
          soundEngine.playAuctionCompleted();
        }
        try {
          const res = await apiRequest<ChampionshipResultsPayload>(`/api/rooms/${snapshot.room.id}/results`);
          setResults(res);
          setView('results');
        } catch {
          // stay on room view
        }
      }
    });

    const markDisconnected = () => {
      hadDisconnectRef.current = true;
      if (reconnectedTimerRef.current) {
        window.clearTimeout(reconnectedTimerRef.current);
        reconnectedTimerRef.current = null;
      }
      setConnectionState(
        typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'reconnecting',
      );
    };

    const handleOnline = () => {
      if (socket.connected) {
        setConnectionState('reconnected');
        if (reconnectedTimerRef.current) window.clearTimeout(reconnectedTimerRef.current);
        reconnectedTimerRef.current = window.setTimeout(() => {
          setConnectionState('connected');
          reconnectedTimerRef.current = null;
        }, 3000);
      } else {
        setConnectionState('reconnecting');
        socket.connect();
      }
    };

    const handleOffline = () => {
      hadDisconnectRef.current = true;
      if (reconnectedTimerRef.current) {
        window.clearTimeout(reconnectedTimerRef.current);
        reconnectedTimerRef.current = null;
      }
      setConnectionState('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    socket.on('connect', async () => {
      if (hadDisconnectRef.current) {
        hadDisconnectRef.current = false;
        setConnectionState('reconnected');
        if (reconnectedTimerRef.current) window.clearTimeout(reconnectedTimerRef.current);
        reconnectedTimerRef.current = window.setTimeout(() => {
          setConnectionState('connected');
          reconnectedTimerRef.current = null;
        }, 3000);
      } else {
        setConnectionState(
          typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connected',
        );
      }
      const roomId = activeRoomIdRef.current;
      if (roomId) {
        const token = await getActiveBearerToken();
        socket.emit(
          'room:subscribe',
          { roomId, token: token ?? undefined },
          (ack?: { ok?: boolean; error?: string }) => {
            if (ack && ack.ok === false && activeRoomIdRef.current === roomId) {
              showToast(ack.error || 'Lost access to this room.', 'error');
            }
          },
        );
        try {
          const fresh = await apiRequest<RoomStateSnapshot>(
            `/api/rooms/${encodeURIComponent(roomId)}`,
          );
          if (activeRoomIdRef.current === fresh.room.id) {
            syncSnapshot(fresh);
          }
        } catch {
          // keep current view if transient fetch fails
        }
      }
    });

    socket.on('disconnect', markDisconnected);
    socket.on('connect_error', markDisconnected);
    socket.io.on('reconnect_attempt', markDisconnected);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (reconnectedTimerRef.current) {
        window.clearTimeout(reconnectedTimerRef.current);
        reconnectedTimerRef.current = null;
      }
      socket.disconnect();
      socketRef.current = null;
    };
  }, [showToast]);

  const refreshRooms = useCallback(async (withHidden?: boolean) => {
    setRoomsLoading(true);
    const useHidden = withHidden ?? includeHiddenRooms;
    try {
      const qs = useHidden ? '?includeHidden=true' : '';
      const res = await apiRequest<{ rooms: RoomSummary[] }>(`/api/rooms${qs}`);
      setRooms(res.rooms);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not load rooms.', 'error');
    } finally {
      setRoomsLoading(false);
    }
  }, [showToast, includeHiddenRooms]);

  const subscribeToRoom = useCallback(async (roomId: string) => {
    activeRoomIdRef.current = roomId;
    const token = await getActiveBearerToken();
    socketRef.current?.emit(
      'room:subscribe',
      { roomId, token: token ?? undefined },
      (ack?: { ok?: boolean; error?: string }) => {
        if (ack && ack.ok === false && activeRoomIdRef.current === roomId) {
          showToast(ack.error || 'Could not connect to live room channel.', 'error');
        }
      },
    );
  }, [showToast]);

  const loadResultsForRoom = useCallback(async (roomId: string, push = true) => {
    const res = await apiRequest<ChampionshipResultsPayload>(`/api/rooms/${roomId}/results`);
    setResults(res);
    setView('results');
    if (push) {
      window.history.pushState(
        { cpView: 'results', roomId: res.room.id, roomCode: res.room.roomCode },
        '',
        `/?room=${res.room.roomCode}`,
      );
    }
  }, []);

  const openRoomByIdOrCode = useCallback(
    async (idOrCode: string, historyMode: 'push' | 'replace' | 'none' = 'push') => {
      const normalized = extractRoomCodeFromInput(idOrCode);
      if (!normalized) return;
      try {
        const snapshot = await apiRequest<RoomStateSnapshot>(`/api/rooms/${encodeURIComponent(normalized)}`);
        setRoomAccessError(null);
        pendingInviteCodeRef.current = null;
        setRoomState(snapshot);
        await subscribeToRoom(snapshot.room.id);
        const url = `/?room=${snapshot.room.roomCode}`;
        if (snapshot.room.status === 'COMPLETED' || snapshot.room.status === 'ARCHIVED') {
          if (historyMode === 'push') {
            window.history.pushState(
              { cpView: 'results', roomId: snapshot.room.id, roomCode: snapshot.room.roomCode },
              '',
              url,
            );
          } else if (historyMode === 'replace') {
            window.history.replaceState(
              { cpView: 'results', roomId: snapshot.room.id, roomCode: snapshot.room.roomCode },
              '',
              url,
            );
          }
          await loadResultsForRoom(snapshot.room.id, false);
        } else {
          if (historyMode === 'push') {
            window.history.pushState(
              { cpView: 'room', roomId: snapshot.room.id, roomCode: snapshot.room.roomCode },
              '',
              url,
            );
          } else if (historyMode === 'replace') {
            window.history.replaceState(
              { cpView: 'room', roomId: snapshot.room.id, roomCode: snapshot.room.roomCode },
              '',
              url,
            );
          }
          setView('room');
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not open room.';
        const isNotFound = /not found/i.test(message);
        pendingInviteCodeRef.current = isNotFound ? null : normalized;
        setRoomAccessError({ code: normalized, message, isNotFound });
        if (historyMode === 'replace' || historyMode === 'push') {
          window.history.replaceState({ cpView: 'rooms' }, '', `/?room=${encodeURIComponent(normalized)}`);
        }
        setView('rooms');
        showToast(message, 'error');
      }
    },
    [subscribeToRoom, loadResultsForRoom, showToast],
  );

  // Process ?room=CODE or /room/CODE strictly AFTER session restore completes
  useEffect(() => {
    if (!sessionReady || didBootUrlRef.current) return;
    didBootUrlRef.current = true;
    const roomParam = extractRoomCodeFromLocation(window.location);
    if (roomParam) {
      pendingInviteCodeRef.current = roomParam;
      void openRoomByIdOrCode(roomParam, 'replace');
    } else if (!window.history.state?.cpView) {
      window.history.replaceState({ cpView: 'home' }, '', '/');
    }
  }, [sessionReady, openRoomByIdOrCode]);

  // Browser / Android hardware Back button support
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const state = event.state as
        | { cpView?: ViewMode; roomId?: string; roomCode?: string; cpOverlay?: boolean }
        | null;
      if (!state?.cpView) {
        const roomParam = extractRoomCodeFromLocation(window.location);
        if (roomParam) {
          if (roomState?.room.roomCode.toUpperCase() === roomParam.toUpperCase()) {
            setRoomAccessError(null);
            setView('room');
          } else {
            void openRoomByIdOrCode(roomParam, 'none');
          }
        } else {
          activeRoomIdRef.current = null;
          setRoomAccessError(null);
          setView('home');
        }
        return;
      }
      if (state.cpView === 'room') {
        if (state.roomId && activeRoomIdRef.current === state.roomId) {
          setRoomAccessError(null);
          setView('room');
        } else if (state.roomCode || state.roomId) {
          void openRoomByIdOrCode((state.roomCode || state.roomId)!, 'none');
        } else {
          setView('rooms');
        }
        return;
      }
      if (state.cpView === 'results') {
        if (state.roomId && results?.room.id === state.roomId) {
          setRoomAccessError(null);
          setView('results');
        } else if (state.roomId) {
          void loadResultsForRoom(state.roomId, false);
        } else {
          setView('rooms');
        }
        return;
      }
      activeRoomIdRef.current = null;
      setRoomAccessError(null);
      setView(state.cpView);
      if (state.cpView === 'home' || state.cpView === 'rooms') {
        void refreshActiveRooms();
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [openRoomByIdOrCode, loadResultsForRoom, refreshActiveRooms, roomState?.room.roomCode, results?.room.id]);

  useEffect(() => {
    if (view === 'rooms') {
      void refreshRooms();
    }
  }, [view, refreshRooms]);

  const requireAuthThen = (action: () => void) => {
    if (user) {
      action();
    } else {
      setPendingAction(() => action);
      setAuthModalOpen(true);
    }
  };

  const resumeInvitedRoomAfterAuth = async () => {
    const inviteCode = pendingInviteCodeRef.current || extractRoomCodeFromLocation(window.location);
    if (inviteCode) {
      await openRoomByIdOrCode(inviteCode, 'replace');
    }
  };

  const handleGuestSubmit = async (displayName: string) => {
    const res = await apiRequest<{ user: AuthUserSummary; token: string; recoveryCode: string }>(
      '/api/auth/guest',
      {
        method: 'POST',
        body: JSON.stringify({ displayName }),
      },
    );
    setMemoryGuestToken(res.token);
    currentUserIdRef.current = res.user.id;
    setUser(res.user);
    void refreshActiveRooms();
    if (pendingAction) {
      const fn = pendingAction;
      setPendingAction(null);
      setTimeout(fn, 50);
    } else {
      void resumeInvitedRoomAfterAuth();
    }
    return { user: res.user, recoveryCode: res.recoveryCode };
  };

  const handleRecoverGuest = async (uid: string, recoveryCode: string) => {
    const res = await apiRequest<{ user: AuthUserSummary; token: string }>(
      '/api/auth/recover',
      {
        method: 'POST',
        body: JSON.stringify({ uid, recoveryCode }),
      },
    );
    setMemoryGuestToken(res.token);
    currentUserIdRef.current = res.user.id;
    setUser(res.user);
    void refreshActiveRooms();
    showToast(`Recovered identity: ${res.user.displayName}`);
    if (activeRoomIdRef.current) {
      await openRoomByIdOrCode(activeRoomIdRef.current, 'replace');
    } else if (!pendingAction) {
      await resumeInvitedRoomAfterAuth();
    }
    if (pendingAction) {
      const fn = pendingAction;
      setPendingAction(null);
      setTimeout(fn, 50);
    }
  };

  const handleGoogleSignIn = async () => {
    await signInWithGoogle();
    setMemoryGuestToken(null);
    const res = await apiRequest<{ user: AuthUserSummary }>('/api/auth/google', { method: 'POST' }, true);
    currentUserIdRef.current = res.user.id;
    setUser(res.user);
    void refreshActiveRooms();
    if (pendingAction) {
      const fn = pendingAction;
      setPendingAction(null);
      setTimeout(fn, 50);
    } else {
      await resumeInvitedRoomAfterAuth();
    }
  };

  const handleCreateRoom = async (payload: {
    roomName: string;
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
    autoAllocateTiers: Array<'S' | 'A' | 'B' | 'C'>;
    allowAutoAllocateCombatants: boolean;
    minPurseThreshold: number;
    hostHandoverPolicy: HostHandoverPolicy;
    allowOriginalHostReturn: boolean;
    isPrivate: boolean;
    sharedDeviceMode: boolean;
    tradingEnabled: boolean;
    tradeExpirySeconds: number;
    removedPlayerPolicy: RemovedPlayerPolicy;
    selectedCategories: string[];
    selectedUniverses: string[];
    excludedCharacterIds: string[];
  }) => {
    const snapshot = await apiRequest<RoomStateSnapshot>(
      '/api/rooms',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      true,
    );
    setRoomState(snapshot);
    await subscribeToRoom(snapshot.room.id);
    window.history.pushState(
      { cpView: 'room', roomId: snapshot.room.id, roomCode: snapshot.room.roomCode },
      '',
      `/?room=${snapshot.room.roomCode}`,
    );
    setView('room');
    void refreshActiveRooms();
    showToast(`Room ${snapshot.room.roomCode} created!`);
  };

  const handleJoinByCode = async (code: string) => {
    if (!user) {
      setPendingAction(() => () => void handleJoinByCode(code));
      setAuthModalOpen(true);
      return;
    }
    const snapshot = await apiRequest<RoomStateSnapshot>(
      `/api/rooms/${encodeURIComponent(code)}/join`,
      {
        method: 'POST',
        body: JSON.stringify({ displayName: user.displayName }),
      },
      true,
    );
    setRoomState(snapshot);
    await subscribeToRoom(snapshot.room.id);
    if (snapshot.room.status === 'COMPLETED' || snapshot.room.status === 'ARCHIVED') {
      await loadResultsForRoom(snapshot.room.id);
    } else {
      window.history.pushState(
        { cpView: 'room', roomId: snapshot.room.id, roomCode: snapshot.room.roomCode },
        '',
        `/?room=${snapshot.room.roomCode}`,
      );
      setView('room');
    }
    void refreshActiveRooms();
  };

  const roomAction = async (path: string, method = 'POST', body?: unknown) => {
    const snapshot = await apiRequest<RoomStateSnapshot>(
      path,
      {
        method,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      },
      true,
    );
    setRoomState(snapshot);
    return snapshot;
  };

  const handlePlaceBid = async (amount: number, onBehalfOfPlayerId?: number) => {
    if (!roomState) return;
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    const token = await getActiveBearerToken();
    const clientRequestId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const t0 = performance.now();
    await new Promise<void>((resolve, reject) => {
      if (socketRef.current?.connected) {
        socketRef.current.emit(
          'auction:bid',
          {
            roomId: roomState.room.id,
            token: token ?? undefined,
            amount,
            clientRequestId,
            onBehalfOfPlayerId,
          },
          (res: {
            ok?: boolean;
            error?: string;
            duplicate?: boolean;
            delta?: BidAcceptedDelta | null;
            serverProcessMs?: number;
            state?: RoomStateSnapshot;
          }) => {
            const rtt = Math.round((performance.now() - t0) * 10) / 10;
            setLastBidRttMs(rtt);
            if (typeof res?.serverProcessMs === 'number') {
              setLastServerProcessMs(res.serverProcessMs);
            }
            if (res?.ok) {
              if (res.delta) {
                setRoomState((prev) => applyBidDeltaToSnapshot(prev, res.delta!));
              } else if (res.state) {
                setRoomState(res.state);
              }
              resolve();
            } else {
              reject(new Error(res?.error || 'Bid rejected.'));
            }
          },
        );
      } else {
        void apiRequest<{
          ok: boolean;
          duplicate?: boolean;
          delta?: BidAcceptedDelta | null;
          serverProcessMs?: number;
        }>(`/api/rooms/${roomState.room.id}/bid`, {
          method: 'POST',
          body: JSON.stringify({ amount, clientRequestId, onBehalfOfPlayerId }),
        })
          .then((res) => {
            const rtt = Math.round((performance.now() - t0) * 10) / 10;
            setLastBidRttMs(rtt);
            if (typeof res?.serverProcessMs === 'number') {
              setLastServerProcessMs(res.serverProcessMs);
            }
            if (res?.delta) {
              setRoomState((prev) => applyBidDeltaToSnapshot(prev, res.delta!));
            }
            resolve();
          })
          .catch(reject);
      }
    });
  };

  const featuredCharacters = useMemo(() => {
    const pickIds = [
      'mcu-iron-man-mk85',
      'mcu-thor-stormbreaker',
      'mcu-scarlet-witch-mom',
      'mcu-doctor-strange',
      'mcu-thanos-endgame',
      'mcu-black-panther',
      'xmen-wolverine-logan',
      'mcu-spider-man-holland',
    ];
    const picked = pickIds
      .map((id) => charactersMap.get(id))
      .filter((c): c is CharacterRecord => Boolean(c));
    return picked.length >= 4 ? picked : characters.slice(0, 8);
  }, [charactersMap, characters]);

  const navigate = (next: ViewMode) => {
    setMobileMenuOpen(false);
    setSettingsOpen(false);
    setRulesOpen(false);
    setRoomAccessError(null);
    if (next === 'create') {
      requireAuthThen(() => {
        window.history.pushState({ cpView: 'create' }, '', '/');
        setView('create');
      });
      return;
    }
    if (next !== 'room' && next !== 'results') {
      activeRoomIdRef.current = null;
      pendingInviteCodeRef.current = null;
      window.history.pushState({ cpView: next }, '', '/');
      void refreshActiveRooms();
    }
    setView(next);
  };

  const navigateBack = () => {
    if (view === 'room' || view === 'results') {
      navigate('rooms');
    } else {
      navigate('home');
    }
  };

  const isLiveAuctionView = view === 'room' && roomState !== null && roomState.room.status !== 'WAITING';

  return (
    <div className={`min-h-dvh bg-[#070914] text-[#F5F6FA] flex flex-col ${reduceMotion ? 'reduce-motion' : ''}`}>
      {/* Clean 3-Zone Top Bar (hidden on mobile during live auction so arena fits 1 screen) */}
      <header className={`${isLiveAuctionView ? 'hidden lg:block' : ''} sticky top-0 z-40 h-16 bg-[#070914]/90 backdrop-blur-md border-b border-white/8`}>
        <div className="max-w-[1440px] h-full mx-auto px-3 min-[375px]:px-5 sm:px-8 flex items-center justify-between gap-2 min-[375px]:gap-4 sm:gap-8">
          <div className="flex items-center gap-2 min-[375px]:gap-2.5 shrink-0">
            {view !== 'home' && !isLiveAuctionView && (
              <button
                type="button"
                onClick={navigateBack}
                aria-label="Go back"
                title="Back"
                className="w-9 h-9 rounded-lg border border-white/10 bg-[#0D1324] flex items-center justify-center text-[#A0A9BC] hover:text-[#F5F6FA] hover:border-white/25 transition-colors shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('home')}
              className="font-display text-xl min-[375px]:text-2xl font-extrabold tracking-tight text-[#F5F6FA] hover:text-[#E8BD64] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Campus Play
            </button>
          </div>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#A0A9BC]">
            <button
              type="button"
              onClick={() => navigate('home')}
              className={`hover:text-[#F5F6FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'home' ? 'text-[#F5F6FA]' : ''
              }`}
            >
              Marvel Auction
            </button>
            <button
              type="button"
              onClick={() => navigate('rooms')}
              className={`hover:text-[#F5F6FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'rooms' ? 'text-[#F5F6FA]' : ''
              }`}
            >
              Join Room
            </button>
            <button
              type="button"
              onClick={() => navigate('characters')}
              className={`hover:text-[#F5F6FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'characters' ? 'text-[#F5F6FA]' : ''
              }`}
            >
              Characters
            </button>
            <button
              type="button"
              onClick={() => setRulesOpen(true)}
              className="hover:text-[#F5F6FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              How to Play
            </button>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              aria-label="Audio and preferences"
              title="Audio & Preferences"
              onClick={() => setSettingsOpen(true)}
              className="p-2 rounded-lg bg-[#141D32] border border-white/10 text-[#A0A9BC] hover:text-[#F5F6FA] hover:border-white/25 transition-colors cursor-pointer shrink-0"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
            {user ? (
              <AccountMenu
                user={user}
                roomState={roomState}
                audioPrefs={audioPrefs}
                onUpdateAudioPrefs={handleUpdateAudioPrefs}
                onOpenSettings={() => setSettingsOpen(true)}
                onConfirmSignOut={async () => {
                  const activeRoomId = activeRoomIdRef.current;
                  if (activeRoomId && socketRef.current?.connected) {
                    socketRef.current.emit('room:leave', { roomId: activeRoomId });
                  }
                  if (user.authProvider === 'google') {
                    await logOutFirebase();
                  }
                  await clearGuestSessionCookie();
                  setUser(null);
                  currentUserIdRef.current = null;
                  setActiveRooms([]);
                  activeRoomIdRef.current = null;
                  setRoomState(null);
                  setResults(null);
                  window.history.replaceState({ cpView: 'home' }, '', '/');
                  setView('home');
                  showToast('Signed out safely. Your auction history is preserved.');
                }}
              />
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-3 min-[375px]:px-4 py-2 rounded-lg bg-[#9B6DFF] text-white text-xs font-semibold hover:brightness-110 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign In
              </button>
            )}

            <button
              type="button"
              aria-label="Toggle navigation menu"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden p-2 rounded-lg text-[#A0A9BC] hover:text-[#F5F6FA] cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden bg-[#0D1324] border-b border-white/10 px-4 py-2.5 flex flex-col gap-1 text-sm font-medium">
            <button type="button" onClick={() => navigate('home')} className="min-h-[42px] py-2 text-left text-[#F5F6FA] cursor-pointer">
              Marvel Auction
            </button>
            <button type="button" onClick={() => navigate('create')} className="min-h-[42px] py-2 text-left text-[#A0A9BC] cursor-pointer">
              Create Auction
            </button>
            <button type="button" onClick={() => navigate('rooms')} className="min-h-[42px] py-2 text-left text-[#A0A9BC] cursor-pointer">
              Join Room
            </button>
            <button type="button" onClick={() => navigate('characters')} className="min-h-[42px] py-2 text-left text-[#A0A9BC] cursor-pointer">
              Characters
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setRulesOpen(true);
              }}
              className="min-h-[42px] py-2 text-left text-[#A0A9BC] cursor-pointer"
            >
              How to Play
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setSettingsOpen(true);
              }}
              className="min-h-[42px] py-2 text-left text-[#32D5F5] cursor-pointer"
            >
              Audio & Preferences
            </button>
          </div>
        )}
      </header>

      {roomAccessError && view !== 'room' && view !== 'results' && (
        <div className="max-w-[1280px] mx-auto w-full px-5 sm:px-8 pt-6">
          <div className="rounded-2xl bg-[#1A1320] border border-[#FF526A]/40 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-mono font-bold uppercase tracking-widest text-[#FF526A]">
                {roomAccessError.isNotFound ? 'Room Not Found' : `Room Access Restricted · ${roomAccessError.code}`}
              </p>
              <p className="text-sm font-medium text-[#F5F6FA]">
                {roomAccessError.message}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!user && !roomAccessError.isNotFound && (
                <button
                  type="button"
                  onClick={() => {
                    pendingInviteCodeRef.current = roomAccessError.code;
                    setPendingAction(null);
                    setAuthModalOpen(true);
                  }}
                  className="px-4 py-2 rounded-lg bg-[#9B6DFF] text-white text-xs font-semibold hover:brightness-110 cursor-pointer"
                >
                  Sign In to Continue
                </button>
              )}
              <button
                type="button"
                onClick={() => void openRoomByIdOrCode(roomAccessError.code, 'replace')}
                className="px-4 py-2 rounded-lg bg-[#19243B] border border-white/15 text-xs font-semibold text-[#F5F6FA] hover:bg-[#233252] cursor-pointer"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => {
                  setRoomAccessError(null);
                  pendingInviteCodeRef.current = null;
                  window.history.replaceState({ cpView: 'rooms' }, '', '/');
                }}
                className="px-3 py-2 rounded-lg text-xs font-medium text-[#A0A9BC] hover:text-[#F5F6FA] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1 min-w-0 w-full">
        {view === 'home' && (
          <HomeView
            featuredCharacters={featuredCharacters}
            totalCharacterCount={characters.length}
            onCreateAuction={() => navigate('create')}
            onJoinAuction={() => navigate('rooms')}
            onExploreCharacters={() => navigate('characters')}
            onOpenRules={() => setRulesOpen(true)}
          />
        )}

        {view === 'characters' && (
          <CharacterLibraryView
            characters={characters}
            loading={charsLoading}
            isAdmin={Boolean(user?.isAdmin)}
            onCatalogUpdated={refreshCharacters}
          />
        )}

        {view === 'create' && (
          <CreateRoomView
            characters={characters}
            onCreate={handleCreateRoom}
            onCancel={() => navigate('home')}
          />
        )}

        {view === 'rooms' && (
          <RoomsHubView
            rooms={rooms}
            activeRooms={activeRooms}
            loading={roomsLoading}
            isSignedIn={Boolean(user)}
            isAdmin={Boolean(user?.isAdmin)}
            includeHidden={includeHiddenRooms}
            onToggleIncludeHidden={(next) => {
              setIncludeHiddenRooms(next);
              void refreshRooms(next);
            }}
            onRefresh={() => void refreshRooms()}
            onCreateNew={() => navigate('create')}
            onJoinByCode={handleJoinByCode}
            onOpenRoomById={(roomId) => void openRoomByIdOrCode(roomId)}
            onOpenRoom={(room) => {
              if (room.isMember || room.isHost || room.isCoHost || room.status === 'COMPLETED' || room.status === 'ARCHIVED') {
                void openRoomByIdOrCode(room.id);
              } else {
                void handleJoinByCode(room.roomCode);
              }
            }}
            onPauseRoom={async (id) => {
              await roomAction(`/api/rooms/${id}/pause`);
              await refreshRooms();
            }}
            onResumeRoom={async (id) => {
              await roomAction(`/api/rooms/${id}/resume`);
              await refreshRooms();
            }}
            onArchiveRoom={async (id) => {
              await roomAction(`/api/rooms/${id}/archive`);
              await refreshRooms();
            }}
            onHideRoom={async (id) => {
              await apiRequest(`/api/rooms/${id}/hide`, { method: 'POST' });
              await refreshRooms();
              void refreshActiveRooms();
            }}
            onUnhideRoom={async (id) => {
              await apiRequest(`/api/rooms/${id}/hide`, { method: 'DELETE' });
              await refreshRooms();
              void refreshActiveRooms();
            }}
            onDeleteRoom={async (id) => {
              await apiRequest(`/api/rooms/${id}`, { method: 'DELETE' });
              await refreshRooms();
              void refreshActiveRooms();
            }}
            onNotify={showToast}
          />
        )}

        {view === 'room' && roomState && roomState.room.status === 'WAITING' && (
          <LobbyView
            state={roomState}
            onBack={() => navigate('rooms')}
            onJoinCurrent={() => handleJoinByCode(roomState.room.roomCode)}
            onToggleReady={async () => {
              await roomAction(`/api/rooms/${roomState.room.id}/ready`);
            }}
            onRemovePlayer={async (playerId) => {
              await roomAction(`/api/rooms/${roomState.room.id}/players/${playerId}`, 'DELETE');
            }}
            onAppointCoHost={async (playerId) => {
              await roomAction(`/api/rooms/${roomState.room.id}/co-host`, 'POST', { playerId });
            }}
            onClaimHost={async () => {
              await roomAction(`/api/rooms/${roomState.room.id}/claim-host`);
              showToast('You are now the primary host.');
            }}
            onToggleLock={async () => {
              await roomAction(`/api/rooms/${roomState.room.id}/lock-lobby`, 'POST', {
                locked: !roomState.room.isLobbyLocked,
              });
            }}
            onAddSharedPlayer={async (displayName) => {
              await roomAction(`/api/rooms/${roomState.room.id}/shared-players`, 'POST', { displayName });
            }}
            onStartAuction={async () => {
              await roomAction(`/api/rooms/${roomState.room.id}/start`);
            }}
          />
        )}

        {view === 'room' && roomState && roomState.room.status !== 'WAITING' && (
          <LiveAuctionView
            state={roomState}
            charactersMap={charactersMap}
            audioPrefs={audioPrefs}
            onUpdateAudioPrefs={handleUpdateAudioPrefs}
            reduceMotion={reduceMotion}
            onToggleReduceMotion={toggleReduceMotion}
            confirmBeforeBid={confirmBeforeBid}
            onToggleConfirmBeforeBid={toggleConfirmBeforeBid}
            lastBidRttMs={lastBidRttMs}
            lastServerProcessMs={lastServerProcessMs}
            connectionState={connectionState}
            watchlist={watchlist}
            onToggleWatchlist={handleToggleWatchlist}
            onPlaceBid={handlePlaceBid}
            onPassRound={async (onBehalfOfPlayerId) => {
              await roomAction(`/api/rooms/${roomState.room.id}/pass`, 'POST', { onBehalfOfPlayerId });
            }}
            onPause={async () => {
              await roomAction(`/api/rooms/${roomState.room.id}/pause`);
            }}
            onResume={async () => {
              await roomAction(`/api/rooms/${roomState.room.id}/resume`);
            }}
            onSkip={async () => {
              await roomAction(`/api/rooms/${roomState.room.id}/skip`);
            }}
            onEndAuction={async () => {
              await roomAction(`/api/rooms/${roomState.room.id}/end`);
              await loadResultsForRoom(roomState.room.id);
            }}
            onUpdateSettings={async (patch: HostSettingsPatch) => {
              await roomAction(`/api/rooms/${roomState.room.id}/settings`, 'PATCH', patch);
            }}
            onAdjustTimer={async (input) => {
              await roomAction(`/api/rooms/${roomState.room.id}/timer`, 'POST', input);
            }}
            onRequeueUnsold={async (characterId) => {
              await roomAction(`/api/rooms/${roomState.room.id}/reauction`, 'POST', { characterId });
              showToast('Fighter queued for re-auction.');
            }}
            onAppointCoHost={async (playerId) => {
              await roomAction(`/api/rooms/${roomState.room.id}/co-host`, 'POST', { playerId });
            }}
            onTransferHost={async (playerId) => {
              await roomAction(`/api/rooms/${roomState.room.id}/transfer-host`, 'POST', { playerId });
              showToast('Host controls transferred.');
            }}
            onRemovePlayer={async (playerId, reason) => {
              await roomAction(`/api/rooms/${roomState.room.id}/players/${playerId}`, 'DELETE', {
                reason,
              });
              showToast('Player removed from room.');
            }}
            onProposeTrade={async (payload) => {
              await roomAction(`/api/rooms/${roomState.room.id}/trades`, 'POST', payload);
              showToast('Trade offer sent.');
            }}
            onRespondTrade={async (tradeId, action, counterOffer) => {
              await roomAction(
                `/api/rooms/${roomState.room.id}/trades/${encodeURIComponent(tradeId)}/respond`,
                'POST',
                { action, counterOffer },
              );
            }}
            onClaimHost={async () => {
              await roomAction(`/api/rooms/${roomState.room.id}/claim-host`);
              showToast('You took over primary host controls.');
            }}
            onReclaimHost={async () => {
              await roomAction(`/api/rooms/${roomState.room.id}/reclaim-host`);
              showToast('Primary host controls reclaimed.');
            }}
            onViewResults={() => void loadResultsForRoom(roomState.room.id)}
            onExitRoom={() => navigate('rooms')}
          />
        )}

        {view === 'results' && results && (
          <ResultsView
            results={results}
            isHost={Boolean(user && results.room.hostUserId === user.id)}
            onBackToRooms={() => navigate('rooms')}
            onArchiveRoom={async () => {
              await roomAction(`/api/rooms/${results.room.id}/archive`);
              await loadResultsForRoom(results.room.id);
              showToast('Room archived.');
            }}
          />
        )}
      </main>

      <AuthModal
        open={authModalOpen}
        onClose={() => {
          setAuthModalOpen(false);
          setPendingAction(null);
        }}
        onGuestSubmit={handleGuestSubmit}
        onGoogleSignIn={handleGoogleSignIn}
        onRecoverGuest={handleRecoverGuest}
      />

      <HowToPlayModal open={rulesOpen} onClose={() => setRulesOpen(false)} />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        audioPrefs={audioPrefs}
        reduceMotion={reduceMotion}
        confirmBeforeBid={confirmBeforeBid}
        onUpdateAudioPrefs={handleUpdateAudioPrefs}
        onToggleReduceMotion={toggleReduceMotion}
        onToggleConfirmBeforeBid={toggleConfirmBeforeBid}
      />

      {toast && (
        <div
          className="fixed bottom-5 right-5 z-[70] max-w-sm rounded-xl px-4 py-3 text-xs font-semibold shadow-2xl border backdrop-blur-md animate-page-in"
          style={{
            backgroundColor: toast.tone === 'error' ? 'rgba(40, 14, 22, 0.95)' : 'rgba(13, 19, 36, 0.95)',
            borderColor: toast.tone === 'error' ? 'rgba(255, 82, 106, 0.5)' : 'rgba(50, 213, 245, 0.4)',
            color: toast.tone === 'error' ? '#FF526A' : '#F5F6FA',
          }}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
