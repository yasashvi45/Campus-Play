import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeftRight,
  ArrowRight,
  Copy,
  Eye,
  EyeOff,
  Globe,
  Info,
  Lock,
  MoreVertical,
  Pause,
  Play,
  PlayCircle,
  Plus,
  RefreshCw,
  Share2,
  ShieldAlert,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import type { BudgetExhaustedPolicy, RoomStatus, RoomSummary } from '../shared/types.ts';
import { formatAmount, formatRelativeTime } from '../shared/format.ts';
import { buildShareableInviteUrl, extractRoomCodeFromInput } from '../lib/invite.ts';

interface RoomsHubViewProps {
  rooms: RoomSummary[];
  activeRooms?: RoomSummary[];
  loading: boolean;
  isSignedIn: boolean;
  isAdmin?: boolean;
  includeHidden: boolean;
  onToggleIncludeHidden: (next: boolean) => void;
  onRefresh: () => void;
  onCreateNew: () => void;
  onJoinByCode: (code: string) => Promise<void>;
  onOpenRoomById?: (roomId: string) => void;
  onOpenRoom: (room: RoomSummary) => void;
  onPauseRoom: (roomId: string) => Promise<void>;
  onResumeRoom: (roomId: string) => Promise<void>;
  onArchiveRoom: (roomId: string) => Promise<void>;
  onHideRoom: (roomId: string) => Promise<void>;
  onUnhideRoom: (roomId: string) => Promise<void>;
  onDeleteRoom: (roomId: string) => Promise<void>;
  onNotify?: (text: string, tone?: 'error' | 'info') => void;
}

const STATUS_STYLE: Record<RoomStatus, string> = {
  WAITING: 'text-[#32D5F5]',
  LIVE: 'text-[#36D399]',
  PAUSED: 'text-[#FFAA52]',
  COMPLETED: 'text-[#E8BD64]',
  ARCHIVED: 'text-[#A0A9BC]',
};

const STATUS_LABEL: Record<RoomStatus, string> = {
  WAITING: 'WAITING',
  LIVE: 'PLAYING',
  PAUSED: 'PAUSED',
  COMPLETED: 'COMPLETED',
  ARCHIVED: 'ARCHIVED',
};

const FILTER_LABEL: Record<'ALL' | RoomStatus, string> = {
  ALL: 'All Rooms',
  WAITING: 'Waiting',
  LIVE: 'Playing',
  PAUSED: 'Paused',
  COMPLETED: 'Completed',
  ARCHIVED: 'Archived',
};

const POLICY_LABEL: Record<BudgetExhaustedPolicy, string> = {
  disable_keep_slots: 'Keep slots',
  auto_allocate_unsold: 'Auto-fill unsold',
  leave_empty: 'Leave empty',
  end_participation: 'End bidding',
  final_allocation_round: 'Final round',
};

type DialogState =
  | { kind: 'details'; room: RoomSummary }
  | { kind: 'hide'; room: RoomSummary }
  | { kind: 'archive'; room: RoomSummary }
  | { kind: 'delete'; room: RoomSummary }
  | null;

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      document.body.removeChild(ta);
    }
  }
}

export function RoomsHubView({
  rooms,
  activeRooms = [],
  loading,
  isSignedIn,
  isAdmin = false,
  includeHidden,
  onToggleIncludeHidden,
  onRefresh,
  onCreateNew,
  onJoinByCode,
  onOpenRoomById,
  onOpenRoom,
  onPauseRoom,
  onResumeRoom,
  onArchiveRoom,
  onHideRoom,
  onUnhideRoom,
  onDeleteRoom,
  onNotify,
}: RoomsHubViewProps) {
  const [codeInput, setCodeInput] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | RoomStatus>('ALL');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [menuRoomId, setMenuRoomId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const menuContainerRef = useRef<HTMLDivElement>(null);

  const activeRoomsKey = activeRooms.map((r) => r.id).sort().join(',');
  const [dismissedRoomsKey, setDismissedRoomsKey] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem('campus_play_dismissed_active_rooms') || '';
    } catch {
      return '';
    }
  });
  const activeRoomsDismissed = activeRooms.length > 0 && dismissedRoomsKey === activeRoomsKey;

  useEffect(() => {
    if (!menuRoomId) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (menuContainerRef.current && !menuContainerRef.current.contains(target)) {
        setMenuRoomId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuRoomId(null);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuRoomId]);

  useEffect(() => {
    if (!dialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !actionBusy) {
        setDialog(null);
        setActionError('');
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [dialog, actionBusy]);

  const dismissActiveRooms = () => {
    setDismissedRoomsKey(activeRoomsKey);
    try {
      window.sessionStorage.setItem('campus_play_dismissed_active_rooms', activeRoomsKey);
    } catch {
      // ignore
    }
  };

  const restoreActiveRooms = () => {
    setDismissedRoomsKey('');
    try {
      window.sessionStorage.removeItem('campus_play_dismissed_active_rooms');
    } catch {
      // ignore
    }
  };

  const notify = (text: string, tone: 'error' | 'info' = 'info') => {
    onNotify?.(text, tone);
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = extractRoomCodeFromInput(codeInput);
    if (!target) {
      setError('Enter a room code or paste an invitation URL.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onJoinByCode(target);
      setCodeInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join room.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyInvite = async (room: RoomSummary) => {
    setMenuRoomId(null);
    const url = buildShareableInviteUrl(room.roomCode);
    const ok = await copyTextSafe(url);
    notify(
      ok ? `Invite link copied for ${room.roomCode}.` : `Invite code: ${room.roomCode}`,
      ok ? 'info' : 'error',
    );
  };

  const handleShareRoom = async (room: RoomSummary) => {
    setMenuRoomId(null);
    const url = buildShareableInviteUrl(room.roomCode);
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `Join ${room.roomName} — Campus Play`,
          text: `Join my Marvel Auction room (${room.roomCode}) on Campus Play!`,
          url,
        });
        return;
      } catch {
        // User cancelled or share unsupported — fall back to copy
      }
    }
    await handleCopyInvite(room);
  };

  const handleConfirmDialog = async () => {
    if (!dialog) return;
    setActionBusy(true);
    setActionError('');
    try {
      if (dialog.kind === 'hide') {
        await onHideRoom(dialog.room.id);
        notify(`"${dialog.room.roomName}" removed from your room list.`);
        setDialog(null);
      } else if (dialog.kind === 'archive') {
        await onArchiveRoom(dialog.room.id);
        notify(`"${dialog.room.roomName}" archived safely.`);
        setDialog(null);
      } else if (dialog.kind === 'delete') {
        await onDeleteRoom(dialog.room.id);
        notify(`Empty waiting room "${dialog.room.roomName}" permanently deleted.`);
        setDialog(null);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Action could not be completed.');
    } finally {
      setActionBusy(false);
    }
  };

  const visibleRooms =
    statusFilter === 'ALL' ? rooms : rooms.filter((r) => r.status === statusFilter);

  const myPrivateRooms = visibleRooms.filter(
    (r) => r.isPrivate && (r.isMember || r.isHost || r.isCoHost || isAdmin),
  );
  const publicRooms = visibleRooms.filter((r) => !r.isPrivate);

  const renderThreeDotMenu = (room: RoomSummary) => {
    const isMenuOpen = menuRoomId === room.id;
    const isOwnerOrAdmin = room.isHost || isAdmin;
    const canArchive = room.isHost && room.status !== 'LIVE' && room.status !== 'PAUSED' && room.status !== 'ARCHIVED';
    const isFinished = room.status === 'COMPLETED' || room.status === 'ARCHIVED';

    return (
      <div className="relative" ref={isMenuOpen ? menuContainerRef : undefined}>
        <button
          type="button"
          aria-label={`Manage ${room.roomName}`}
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          onClick={(e) => {
            e.stopPropagation();
            setMenuRoomId(isMenuOpen ? null : room.id);
          }}
          className="p-2 rounded-lg bg-[#141D32] border border-white/10 text-[#A0A9BC] hover:text-[#F5F6FA] hover:border-white/25 transition-colors cursor-pointer"
        >
          <MoreVertical className="w-4 h-4" />
        </button>

        {isMenuOpen && (
          <div
            role="menu"
            className="absolute right-0 mt-1.5 w-56 rounded-xl bg-[#0D1324] border border-white/15 shadow-2xl shadow-black/80 py-1.5 z-50 animate-page-in text-xs"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuRoomId(null);
                onOpenRoom(room);
              }}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left text-[#F5F6FA] hover:bg-white/8 cursor-pointer"
            >
              {isFinished ? (
                <Trophy className="w-3.5 h-3.5 text-[#E8BD64]" />
              ) : (
                <Play className="w-3.5 h-3.5 text-[#36D399]" />
              )}
              {isFinished ? 'View Results' : 'Resume / Open Room'}
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => void handleCopyInvite(room)}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left text-[#CBD5E1] hover:bg-white/8 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 text-[#32D5F5]" />
              Copy Invitation Link
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => void handleShareRoom(room)}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left text-[#CBD5E1] hover:bg-white/8 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 text-[#9B6DFF]" />
              Share Room
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuRoomId(null);
                setActionError('');
                setDialog({ kind: 'details', room });
              }}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left text-[#CBD5E1] hover:bg-white/8 cursor-pointer"
            >
              <Info className="w-3.5 h-3.5 text-[#A0A9BC]" />
              View Room Details
            </button>

            {isSignedIn && (
              <>
                <div className="my-1 border-t border-white/8" />
                {room.isHidden ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={async () => {
                      setMenuRoomId(null);
                      try {
                        await onUnhideRoom(room.id);
                        notify(`"${room.roomName}" restored to your room list.`);
                      } catch (err) {
                        notify(err instanceof Error ? err.message : 'Could not restore room.', 'error');
                      }
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left text-[#36D399] hover:bg-[#36D399]/10 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Restore to My Rooms
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuRoomId(null);
                      setActionError('');
                      setDialog({ kind: 'hide', room });
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left text-[#CBD5E1] hover:bg-white/8 cursor-pointer"
                  >
                    <EyeOff className="w-3.5 h-3.5 text-[#FFAA52]" />
                    Remove from My Rooms
                  </button>
                )}

                {canArchive && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuRoomId(null);
                      setActionError('');
                      setDialog({ kind: 'archive', room });
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left text-[#CBD5E1] hover:bg-white/8 cursor-pointer"
                  >
                    <Archive className="w-3.5 h-3.5 text-[#A0A9BC]" />
                    Archive Room
                  </button>
                )}

                {isOwnerOrAdmin && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuRoomId(null);
                      setActionError('');
                      setDialog({ kind: 'delete', room });
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left text-[#FF6B7A] hover:bg-[#FF526A]/12 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {room.canDelete ? 'Delete Room' : 'Delete / Retention Policy'}
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderRoomsGrid = (list: RoomSummary[]) => (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
      {list.map((room) => {
        const canMod = room.isHost || room.isCoHost;
        const isMemberOrMod = room.isMember || canMod;
        const isFinished = room.status === 'COMPLETED' || room.status === 'ARCHIVED';
        const isLockedOut = !isFinished && !isMemberOrMod && !room.canJoin;

        return (
          <div
            key={room.id}
            className={`rounded-2xl bg-[#0D1324] border p-4 flex flex-col gap-3 transition-colors hover:border-white/20 ${
              room.isHidden ? 'border-white/8 opacity-75' : 'border-white/10'
            }`}
          >
            {/* Card Header */}
            <div className="flex items-start justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3 className="font-semibold text-[#F5F6FA] text-base leading-snug truncate">
                    {room.roomName}
                  </h3>
                  {room.isHidden && (
                    <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-mono text-[#A0A9BC]">
                      Hidden
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-[#A0A9BC] font-mono flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-1">
                  <span>{room.roomCode}</span>
                  <span>·</span>
                  <span className={`font-sans font-semibold ${STATUS_STYLE[room.status]}`}>
                    {STATUS_LABEL[room.status]}
                  </span>
                  {room.isPrivate && (
                    <span className="inline-flex items-center gap-0.5 text-[#FFAA52] font-sans">
                      · <Lock className="w-2.5 h-2.5" /> Private
                    </span>
                  )}
                </div>
              </div>

              {renderThreeDotMenu(room)}
            </div>

            {/* Metadata Strip */}
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#141D32]/75 border border-white/6 p-2.5 text-[11px]">
              <div>
                <div className="text-[9px] font-mono uppercase tracking-wider text-[#8E9BB4]">
                  Players
                </div>
                <div className="font-mono font-bold text-[#F5F6FA] mt-0.5">
                  {room.playerCount}/{room.maxPlayers}
                </div>
              </div>
              <div>
                <div className="text-[9px] font-mono uppercase tracking-wider text-[#8E9BB4]">
                  Purse · Slots
                </div>
                <div className="font-mono font-bold text-[#E8BD64] mt-0.5 truncate">
                  {formatAmount(room.startingPurse, room.currencySymbol, room.displayUnit)} · {room.characterSlots}
                </div>
              </div>
              <div>
                <div className="text-[9px] font-mono uppercase tracking-wider text-[#8E9BB4]">
                  Round
                </div>
                <div className="font-mono font-bold text-[#CBD5E1] mt-0.5">
                  {room.currentPoolIndex}/{room.totalPoolCount}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between gap-2 pt-0.5 mt-auto">
              <div className="text-[11px] text-[#A0A9BC] min-w-0 truncate">
                Host: <span className="text-[#CBD5E1]">{room.hostName}</span> ·{' '}
                {formatRelativeTime(room.lastActivityAt)}
                {room.tradingEnabled && (
                  <span className="ml-1.5 inline-flex items-center gap-0.5 text-[#CBB2FF]">
                    <ArrowLeftRight className="w-2.5 h-2.5" />
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {canMod && room.status === 'LIVE' && (
                  <button
                    type="button"
                    onClick={() => void onPauseRoom(room.id)}
                    aria-label={`Pause ${room.roomName}`}
                    className="p-1.5 rounded-lg bg-[#FFAA52]/15 text-[#FFAA52] hover:bg-[#FFAA52]/25 cursor-pointer"
                  >
                    <Pause className="w-3.5 h-3.5" />
                  </button>
                )}
                {canMod && room.status === 'PAUSED' && (
                  <button
                    type="button"
                    onClick={() => void onResumeRoom(room.id)}
                    aria-label={`Resume ${room.roomName}`}
                    className="p-1.5 rounded-lg bg-[#36D399]/15 text-[#36D399] hover:bg-[#36D399]/25 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  disabled={isLockedOut}
                  onClick={() => onOpenRoom(room)}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    isLockedOut
                      ? 'bg-[#141D32] text-[#6F7B95] cursor-not-allowed'
                      : 'bg-[#19243B] text-[#F5F6FA] hover:bg-[#9B6DFF] cursor-pointer'
                  }`}
                >
                  {isFinished ? (
                    <>
                      <Trophy className="w-3.5 h-3.5" />
                      Results
                    </>
                  ) : isMemberOrMod ? (
                    'Open'
                  ) : room.canJoin ? (
                    'Join'
                  ) : room.status === 'LIVE' || room.status === 'PAUSED' ? (
                    'Playing'
                  ) : (
                    'Closed'
                  )}
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-8 py-8 sm:py-10 animate-page-in space-y-7">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-white/10">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#32D5F5] mb-1">
            Persistent Multi-Room Manager
          </p>
          <h1 className="font-display text-4xl sm:text-5xl font-bold text-[#F5F6FA] leading-none">
            Auction Rooms
          </h1>
          <p className="text-sm text-[#A0A9BC] mt-2">
            Use the menu on any room card to copy links, inspect details, remove rooms from your list, archive, or safely delete unused waiting rooms.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isSignedIn && (
            <button
              type="button"
              onClick={() => onToggleIncludeHidden(!includeHidden)}
              className={`inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                includeHidden
                  ? 'bg-[#FFAA52]/15 border-[#FFAA52]/40 text-[#FFAA52]'
                  : 'bg-[#141D32] border-white/10 text-[#A0A9BC] hover:text-[#F5F6FA]'
              }`}
            >
              {includeHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              {includeHidden ? 'Showing Hidden' : 'Hidden Rooms'}
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[#141D32] border border-white/10 text-xs font-medium text-[#A0A9BC] hover:text-[#F5F6FA] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#9B6DFF] text-white text-xs font-semibold hover:brightness-110 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create New Room
          </button>
        </div>
      </div>

      {/* Join by Code Form */}
      <form
        onSubmit={(e) => void handleJoin(e)}
        className="rounded-2xl bg-[#0D1324] border border-white/10 p-4 sm:p-5 flex flex-col sm:flex-row gap-3 items-stretch sm:items-end"
      >
        <div className="flex-1">
          <label className="block text-xs font-medium text-[#A0A9BC] mb-1.5">
            Join Private or Public Room by Code / Invite Link
          </label>
          <input
            type="text"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="e.g. A7K9P2 or paste full invite link"
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#141D32] border border-white/12 text-sm font-mono tracking-wider text-[#F5F6FA] placeholder-[#A0A9BC]/55 focus:border-[#32D5F5] focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-[#32D5F5] text-[#070914] text-sm font-bold hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer whitespace-nowrap"
        >
          {busy ? 'Joining...' : 'Join Room'}
          <ArrowRight className="w-4 h-4" />
        </button>
      </form>
      {error && <p className="text-xs text-[#FF526A] -mt-4">{error}</p>}

      {/* Active Room Recovery (dismissible per session) */}
      {activeRooms.length > 0 && !activeRoomsDismissed && (
        <section className="rounded-2xl bg-[#0D1324] border border-[#36D399]/30 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl font-bold text-[#F5F6FA] flex items-center gap-2">
              <PlayCircle className="w-4.5 h-4.5 text-[#36D399] shrink-0" />
              My Active Rooms ({activeRooms.length})
            </h2>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[#A0A9BC]">Resume where you left off</span>
              <button
                type="button"
                onClick={dismissActiveRooms}
                aria-label="Dismiss active rooms panel"
                className="p-1.5 rounded-lg bg-[#141D32] border border-white/10 text-[#A0A9BC] hover:text-[#F5F6FA] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {activeRooms.map((r) => (
              <div
                key={r.id}
                className="rounded-xl bg-[#141D32] border border-white/10 p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#F5F6FA] truncate">{r.roomName}</div>
                  <div className="text-[11px] font-mono text-[#A0A9BC] mt-0.5">
                    {r.roomCode} ·{' '}
                    <span className={STATUS_STYLE[r.status]}>{STATUS_LABEL[r.status]}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => (onOpenRoomById ? onOpenRoomById(r.id) : onOpenRoom(r))}
                  className="px-3.5 py-2 rounded-lg bg-[#36D399]/15 border border-[#36D399]/40 text-[#36D399] text-xs font-bold hover:bg-[#36D399]/25 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Resume
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
      {activeRooms.length > 0 && activeRoomsDismissed && (
        <div className="flex justify-end -mt-3">
          <button
            type="button"
            onClick={restoreActiveRooms}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D1324] border border-[#36D399]/30 text-[11px] font-semibold text-[#36D399] hover:bg-[#141D32] cursor-pointer"
          >
            <PlayCircle className="w-3.5 h-3.5" />
            Show active rooms ({activeRooms.length})
          </button>
        </div>
      )}

      {/* Status Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {(['ALL', 'WAITING', 'LIVE', 'PAUSED', 'COMPLETED', 'ARCHIVED'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              statusFilter === st
                ? 'bg-[#19243B] text-[#F5F6FA] border border-white/15'
                : 'text-[#A0A9BC] hover:text-[#F5F6FA]'
            }`}
          >
            {FILTER_LABEL[st]}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-44 rounded-2xl bg-[#0D1324] animate-pulse border border-white/6" />
          ))}
        </div>
      ) : (
        <div className="space-y-8">
          {myPrivateRooms.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-2xl font-bold text-[#F5F6FA] flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#FFAA52]" />
                  My Private Rooms ({myPrivateRooms.length})
                </h2>
                <span className="text-[11px] text-[#A0A9BC]">Visible only to members</span>
              </div>
              {renderRoomsGrid(myPrivateRooms)}
            </section>
          )}

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-bold text-[#F5F6FA] flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#32D5F5]" />
                Public Rooms ({publicRooms.length})
              </h2>
              <span className="text-[11px] text-[#A0A9BC]">Open rooms & completed history</span>
            </div>

            {publicRooms.length === 0 ? (
              <div className="py-14 text-center rounded-2xl bg-[#0D1324] border border-white/8">
                <h3 className="font-display text-2xl font-bold text-[#F5F6FA]">No rooms match this filter</h3>
                <p className="text-sm text-[#A0A9BC] mt-1">
                  Create a fresh auction room, toggle hidden rooms, or enter a friend’s private room code above.
                </p>
                <button
                  type="button"
                  onClick={onCreateNew}
                  className="mt-4 px-5 py-2.5 rounded-lg bg-[#9B6DFF] text-white text-sm font-semibold hover:brightness-110 cursor-pointer"
                >
                  Create Room
                </button>
              </div>
            ) : (
              renderRoomsGrid(publicRooms)
            )}
          </section>
        </div>
      )}

      {/* Room Management Dialogs */}
      {dialog && (
        <div
          className="fixed inset-0 z-[85] bg-black/78 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!actionBusy) {
              setDialog(null);
              setActionError('');
            }
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#0D1324] border border-white/15 p-5 shadow-2xl space-y-4 animate-page-in"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-display text-2xl font-bold text-[#F5F6FA] leading-tight">
                  {dialog.kind === 'details'
                    ? dialog.room.roomName
                    : dialog.kind === 'hide'
                      ? 'Remove from My Rooms?'
                      : dialog.kind === 'archive'
                        ? 'Archive Room?'
                        : dialog.room.canDelete
                          ? 'Delete Empty Waiting Room?'
                          : 'Room Protected by Retention Policy'}
                </h3>
                <p className="text-xs font-mono text-[#A0A9BC] mt-0.5">
                  {dialog.room.roomCode} · {STATUS_LABEL[dialog.room.status]}
                </p>
              </div>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => {
                  setDialog(null);
                  setActionError('');
                }}
                aria-label="Close dialog"
                className="p-1.5 rounded-lg text-[#A0A9BC] hover:text-[#F5F6FA] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {dialog.kind === 'details' && (
              <div className="space-y-2.5 text-xs text-[#CBD5E1]">
                <div className="grid grid-cols-2 gap-2.5 rounded-xl bg-[#141D32] border border-white/8 p-3.5">
                  <div>
                    <span className="text-[#8E9BB4] block">Host</span>
                    <strong className="text-[#F5F6FA]">{dialog.room.hostName}</strong>
                  </div>
                  <div>
                    <span className="text-[#8E9BB4] block">Visibility</span>
                    <strong className="text-[#F5F6FA]">{dialog.room.isPrivate ? 'Private' : 'Public'}</strong>
                  </div>
                  <div>
                    <span className="text-[#8E9BB4] block">Starting Purse</span>
                    <strong className="font-mono text-[#E8BD64]">
                      {formatAmount(dialog.room.startingPurse, dialog.room.currencySymbol, dialog.room.displayUnit)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[#8E9BB4] block">Squad Slots</span>
                    <strong className="font-mono text-[#F5F6FA]">{dialog.room.characterSlots}</strong>
                  </div>
                  <div>
                    <span className="text-[#8E9BB4] block">Budget Policy</span>
                    <strong className="text-[#F5F6FA]">
                      {POLICY_LABEL[dialog.room.budgetExhaustedPolicy] ?? 'Keep slots'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[#8E9BB4] block">Character Pool</span>
                    <strong className="font-mono text-[#F5F6FA]">{dialog.room.totalPoolCount}</strong>
                  </div>
                  <div>
                    <span className="text-[#8E9BB4] block">Trading</span>
                    <strong className="text-[#F5F6FA]">{dialog.room.tradingEnabled ? 'Enabled' : 'Disabled'}</strong>
                  </div>
                  <div>
                    <span className="text-[#8E9BB4] block">History Status</span>
                    <strong className={dialog.room.hasHistory ? 'text-[#E8BD64]' : 'text-[#36D399]'}>
                      {dialog.room.hasHistory ? 'Protected history' : 'No auction history'}
                    </strong>
                  </div>
                </div>
                <p className="text-[11px] text-[#8E9BB4]">
                  Last activity: {formatRelativeTime(dialog.room.lastActivityAt)} · Created{' '}
                  {new Date(dialog.room.createdAt).toLocaleDateString()}
                </p>
              </div>
            )}

            {dialog.kind === 'hide' && (
              <p className="text-xs text-[#CBD5E1] leading-relaxed">
                This hides <strong>{dialog.room.roomName}</strong> from <strong>your personal room list only</strong>. It does not delete the room, does not remove other participants, does not affect auction history, and invitation links continue to work. You can restore it anytime using the <strong>Hidden Rooms</strong> button.
              </p>
            )}

            {dialog.kind === 'archive' && (
              <p className="text-xs text-[#CBD5E1] leading-relaxed">
                Archiving hides <strong>{dialog.room.roomName}</strong> from the public directory while preserving all completed results, purchases, bids, and history permanently.
              </p>
            )}

            {dialog.kind === 'delete' && dialog.room.canDelete && (
              <div className="rounded-xl bg-[#2A1219] border border-[#FF526A]/40 p-3.5 text-xs text-[#FFD1D7] leading-relaxed flex gap-2.5">
                <ShieldAlert className="w-4 h-4 text-[#FF6B7A] shrink-0 mt-0.5" />
                <span>
                  This permanently deletes the empty waiting room <strong>{dialog.room.roomName}</strong> ({dialog.room.roomCode}). No auction rounds, bids, purchases, or trades exist in this room. This cannot be undone.
                </span>
              </div>
            )}

            {dialog.kind === 'delete' && !dialog.room.canDelete && (
              <div className="space-y-3 text-xs text-[#CBD5E1] leading-relaxed">
                <div className="rounded-xl bg-[#1F1A12] border border-[#E8BD64]/35 p-3.5 text-[#F6E2B3] flex gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-[#E8BD64] shrink-0 mt-0.5" />
                  <span>
                    {dialog.room.status === 'LIVE' || dialog.room.status === 'PAUSED'
                      ? 'This auction is currently active or paused and cannot be deleted. End the auction first, or remove it from your personal list.'
                      : 'This room has recorded auction history (rounds, bids, purchases, or trades) and cannot be permanently deleted. Historical records are preserved safely.'}
                  </span>
                </div>
                <p className="text-[11px] text-[#A0A9BC]">
                  Choose <strong>Remove from My Rooms</strong> to hide it from your view without losing records, or <strong>Archive Room</strong> (if owner) to move it out of the public list.
                </p>
              </div>
            )}

            {actionError && <p className="text-xs text-[#FF6B7A]">{actionError}</p>}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => {
                  setDialog(null);
                  setActionError('');
                }}
                className="px-4 py-2 rounded-lg bg-[#141D32] border border-white/12 text-xs font-semibold text-[#F5F6FA] hover:bg-[#19243B] cursor-pointer"
              >
                {dialog.kind === 'details' ? 'Close' : 'Cancel'}
              </button>

              {dialog.kind === 'hide' && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleConfirmDialog()}
                  className="px-4 py-2 rounded-lg bg-[#FFAA52] text-[#070914] text-xs font-bold hover:brightness-110 disabled:opacity-60 cursor-pointer"
                >
                  {actionBusy ? 'Removing...' : 'Remove from My Rooms'}
                </button>
              )}

              {dialog.kind === 'archive' && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleConfirmDialog()}
                  className="px-4 py-2 rounded-lg bg-[#E8BD64] text-[#070914] text-xs font-bold hover:brightness-110 disabled:opacity-60 cursor-pointer"
                >
                  {actionBusy ? 'Archiving...' : 'Confirm Archive'}
                </button>
              )}

              {dialog.kind === 'delete' && dialog.room.canDelete && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleConfirmDialog()}
                  className="px-4 py-2 rounded-lg bg-[#FF526A] text-white text-xs font-bold hover:brightness-110 disabled:opacity-60 cursor-pointer"
                >
                  {actionBusy ? 'Deleting...' : 'Delete Permanently'}
                </button>
              )}

              {dialog.kind === 'delete' && !dialog.room.canDelete && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => {
                    setActionError('');
                    setDialog({ kind: 'hide', room: dialog.room });
                  }}
                  className="px-4 py-2 rounded-lg bg-[#FFAA52] text-[#070914] text-xs font-bold hover:brightness-110 cursor-pointer"
                >
                  Remove from My Rooms
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
