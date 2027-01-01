import { useState } from 'react';
import {
  ArrowLeft,
  Copy,
  Check,
  Share2,
  Lock,
  Unlock,
  Trash2,
  Play,
  UserPlus,
  CheckCircle2,
  Circle,
  Shield,
} from 'lucide-react';
import type { BudgetExhaustedPolicy, HostHandoverPolicy, RoomStateSnapshot } from '../shared/types.ts';
import { formatAmount, getInitials } from '../shared/format.ts';
import { buildShareableInviteUrl } from '../lib/invite.ts';

interface LobbyViewProps {
  state: RoomStateSnapshot;
  onJoinCurrent: () => Promise<void>;
  onToggleReady: () => Promise<void>;
  onRemovePlayer: (playerId: number) => Promise<void>;
  onAppointCoHost: (playerId: number | null) => Promise<void>;
  onClaimHost: () => Promise<void>;
  onToggleLock: () => Promise<void>;
  onAddSharedPlayer: (name: string) => Promise<void>;
  onStartAuction: () => Promise<void>;
  onBack?: () => void;
}

const BUDGET_POLICY_LABEL: Record<BudgetExhaustedPolicy, string> = {
  disable_keep_slots: 'Disable bidding · keep slots',
  auto_allocate_unsold: 'Auto-allocate unsold fighters',
  leave_empty: 'Leave empty slots',
  end_participation: 'End active participation',
  final_allocation_round: 'Final allocation round',
};

const HANDOVER_LABEL: Record<HostHandoverPolicy, string> = {
  cohost_then_earliest: 'Co-host → earliest online',
  cohost_only: 'Co-host only',
  allow_return: 'Handover + original return',
};

export function LobbyView({
  state,
  onJoinCurrent,
  onToggleReady,
  onRemovePlayer,
  onAppointCoHost,
  onClaimHost,
  onToggleLock,
  onAddSharedPlayer,
  onStartAuction,
  onBack,
}: LobbyViewProps) {
  const { room, players, mePlayerId, isHost, isCoHost, canClaimHost } = state;
  const isModerator = isHost || isCoHost;
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [sharedName, setSharedName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const me = players.find((p) => p.id === mePlayerId) ?? null;
  const inviteUrl = buildShareableInviteUrl(room.roomCode);
  const hostPlayer = players.find((p) => p.isHost);
  const nonHostUnready = players.filter((p) => !p.isHost && !p.readyStatus);
  const canStart =
    isModerator &&
    players.length >= room.minPlayers &&
    (room.sharedDeviceMode || nonHostUnready.length === 0);

  const copyText = async (text: string, which: 'link' | 'code') => {
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }
    if (!copied) {
      setError(`Could not copy automatically. Please copy manually: ${text}`);
      return;
    }
    setError('');
    if (which === 'link') {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } else {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(
    `Join my Marvel Movie Auction room "${room.roomName}" on Campus Play!\nRoom Code: ${room.roomCode}\nInvite Link: ${inviteUrl}`,
  )}`;

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-8 sm:py-10 animate-page-in space-y-8">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-[#141D32] border border-white/12 text-xs font-semibold text-[#F5F6FA] hover:bg-[#1C2844] hover:border-[#32D5F5]/40 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-[#32D5F5]" />
          Back to Rooms
        </button>
      )}
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pb-6 border-b border-white/10">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#32D5F5] font-medium mb-1">
            <span>Auction Lobby</span>
            <span aria-hidden="true">·</span>
            <span>{room.isLobbyLocked ? 'Locked' : 'Open for Joining'}</span>
            {room.isPrivate && (
              <>
                <span aria-hidden="true">·</span>
                <span>Private</span>
              </>
            )}
          </div>
          <h1 className="font-display text-4xl sm:text-5xl font-bold text-[#F5F6FA] leading-none">
            {room.roomName}
          </h1>
          <p className="text-xs text-[#A0A9BC] mt-2">
            Hosted by <span className="text-[#F5F6FA] font-semibold">{hostPlayer?.displayName ?? 'Host'}</span>
            {' · '}
            {players.length}/{room.maxPlayers} players joined
          </p>
        </div>

        {/* Invite Actions */}
        <div className="flex flex-col lg:items-end gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void copyText(room.roomCode, 'code')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#141D32] border border-white/12 text-xs font-mono font-bold tracking-widest text-[#E8BD64] hover:bg-[#19243B] cursor-pointer"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5 text-[#36D399]" /> : <Copy className="w-3.5 h-3.5" />}
              {room.roomCode}
            </button>
            <button
              type="button"
              onClick={() => void copyText(inviteUrl, 'link')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#19243B] text-xs font-semibold text-[#F5F6FA] hover:bg-[#233252] cursor-pointer"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-[#36D399]" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedLink ? 'Invite Copied' : 'Copy Invite Link'}
            </button>
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#36D399]/18 border border-[#36D399]/40 text-xs font-semibold text-[#36D399] hover:bg-[#36D399]/28"
            >
              <Share2 className="w-3.5 h-3.5" />
              WhatsApp
            </a>
          </div>
        </div>
      </div>

      {canClaimHost && (
        <div className="rounded-xl bg-[#FFAA52]/12 border border-[#FFAA52]/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-[#FFAA52] font-medium">
            The primary host appears offline. You are eligible to take over host controls.
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction(onClaimHost)}
            className="px-3.5 py-1.5 rounded-lg bg-[#FFAA52] text-[#070914] font-bold cursor-pointer"
          >
            Take Over Host
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-[#FF526A]/12 border border-[#FF526A]/35 px-4 py-3 text-xs text-[#FF526A]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_350px] gap-8 items-start">
        {/* Players Roster */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl font-bold text-[#F5F6FA]">
              Players ({players.length}/{room.maxPlayers})
            </h2>
            {!me && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void runAction(onJoinCurrent)}
                className="px-4 py-2 rounded-lg bg-[#9B6DFF] text-white text-xs font-semibold hover:brightness-110 cursor-pointer"
              >
                Join This Room
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {players.map((p) => {
              const isPlayerCoHost = p.role === 'co_host';
              return (
                <div
                  key={p.id}
                  className={`rounded-xl bg-[#0D1324] border p-4 flex items-center justify-between gap-3 ${
                    p.id === mePlayerId ? 'border-[#9B6DFF]/65' : 'border-white/10'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-10 h-10 rounded-lg flex items-center justify-center font-display text-lg font-bold text-[#070914] shrink-0"
                      style={{ backgroundColor: p.avatarColor }}
                    >
                      {getInitials(p.displayName)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-sm text-[#F5F6FA] truncate">
                          {p.displayName}
                        </span>
                        {p.isHost && (
                          <span className="text-[11px] text-[#E8BD64] font-semibold">Host</span>
                        )}
                        {!p.isHost && isPlayerCoHost && (
                          <span className="text-[11px] text-[#32D5F5] font-semibold">Co-Host</span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#A0A9BC]">
                        {p.connectionStatus === 'online' ? 'Connected' : 'Offline'}
                        {' · '}
                        <span className={p.readyStatus ? 'text-[#36D399]' : 'text-[#FFAA52]'}>
                          {p.readyStatus ? 'Ready' : 'Not Ready'}
                        </span>
                        {p.disconnectCount > 0 && (
                          <span className="text-[#8E9AB2]"> · {p.disconnectCount} dc</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isHost && !p.isHost && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void runAction(() => onAppointCoHost(isPlayerCoHost ? null : p.id))}
                        aria-label={isPlayerCoHost ? `Remove co-host from ${p.displayName}` : `Appoint ${p.displayName} as co-host`}
                        title={isPlayerCoHost ? 'Remove co-host' : 'Appoint co-host'}
                        className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                          isPlayerCoHost
                            ? 'text-[#32D5F5] bg-[#32D5F5]/15'
                            : 'text-[#A0A9BC] hover:text-[#32D5F5] hover:bg-white/5'
                        }`}
                      >
                        <Shield className="w-4 h-4" />
                      </button>
                    )}
                    {p.readyStatus ? (
                      <CheckCircle2 className="w-4 h-4 text-[#36D399]" />
                    ) : (
                      <Circle className="w-4 h-4 text-[#A0A9BC]/50" />
                    )}
                    {isModerator && !p.isHost && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void runAction(() => onRemovePlayer(p.id))}
                        aria-label={`Remove ${p.displayName}`}
                        className="p-1.5 rounded-md text-[#A0A9BC] hover:text-[#FF526A] hover:bg-[#FF526A]/10 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {isHost && players.length > 1 && (
            <p className="text-[11px] text-[#A0A9BC]">
              Tip: Click the shield icon beside a player to appoint a backup co-host before starting.
            </p>
          )}

          {/* Add Shared Device Player */}
          {isHost && room.sharedDeviceMode && players.length < room.maxPlayers && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!sharedName.trim()) return;
                void runAction(async () => {
                  await onAddSharedPlayer(sharedName.trim());
                  setSharedName('');
                });
              }}
              className="rounded-xl bg-[#141D32] border border-white/10 p-4 flex flex-col sm:flex-row gap-2.5"
            >
              <input
                type="text"
                value={sharedName}
                onChange={(e) => setSharedName(e.target.value)}
                placeholder="Add local friend for pass-around play"
                maxLength={36}
                className="flex-1 px-3 py-2 rounded-lg bg-[#070914] border border-white/10 text-xs text-[#F5F6FA] focus:border-[#E8BD64] focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8BD64] text-[#070914] text-xs font-bold hover:brightness-105 cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Add Player
              </button>
            </form>
          )}
        </section>

        {/* Rules & Controls Panel */}
        <aside className="rounded-2xl bg-[#0D1324] border border-white/10 p-6 space-y-5">
          <h2 className="font-display text-2xl font-bold text-[#F5F6FA]">Auction Rules</h2>

          <dl className="space-y-2.5 text-sm border-t border-b border-white/8 py-4">
            <div className="flex justify-between gap-2">
              <dt className="text-[#A0A9BC]">Equal Purse</dt>
              <dd className="font-mono tabular-nums font-bold text-[#E8BD64]">
                {formatAmount(room.startingPurse, room.currencySymbol, room.displayUnit)}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#A0A9BC]">Team Slots</dt>
              <dd className="font-mono tabular-nums text-[#F5F6FA]">{room.characterSlots} each</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#A0A9BC]">Opening Bid</dt>
              <dd className="font-mono tabular-nums text-[#32D5F5]">
                {formatAmount(room.startingBid, room.currencySymbol, room.displayUnit)}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#A0A9BC]">Countdown</dt>
              <dd className="font-mono tabular-nums text-[#F5F6FA]">{room.countdownSeconds}s</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#A0A9BC]">Fighter Pool</dt>
              <dd className="font-mono tabular-nums text-[#36D399]">{room.totalPoolCount} fighters</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#A0A9BC]">Unsold Rule</dt>
              <dd className="text-[#F5F6FA] text-xs">{room.unsoldRule === 'reauction' ? 'Re-auction' : 'Skip'}</dd>
            </div>
            <div className="flex justify-between gap-2 pt-1.5 border-t border-white/6">
              <dt className="text-[#A0A9BC]">Budget Exhausted</dt>
              <dd className="text-[#FFAA52] text-xs text-right">
                {BUDGET_POLICY_LABEL[room.budgetExhaustedPolicy] ?? 'Keep slots'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#A0A9BC]">Host Handover</dt>
              <dd className="text-[#36D399] text-xs text-right">
                {HANDOVER_LABEL[room.hostHandoverPolicy] ?? 'Co-host first'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#A0A9BC]">Pacing & Snipe</dt>
              <dd className="text-[#F5F6FA] text-xs text-right capitalize">
                {room.auctionSpeed} · {room.antiSnipeSeconds > 0 ? `+${room.antiSnipeSeconds}s guard` : 'no guard'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#A0A9BC]">Spectators & Grace</dt>
              <dd className="text-[#A0A9BC] text-xs text-right">
                {room.allowSpectators ? 'Allowed' : 'Blocked'} · {room.hostGraceSeconds}s grace
              </dd>
            </div>
            <div className="flex justify-between gap-2 pt-1.5 border-t border-white/6">
              <dt className="text-[#A0A9BC]">Visibility</dt>
              <dd className={`text-xs font-semibold text-right ${room.isPrivate ? 'text-[#FFAA52]' : 'text-[#32D5F5]'}`}>
                {room.isPrivate ? 'Private (Code Only)' : 'Public Directory'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#A0A9BC]">Player Trading</dt>
              <dd className={`text-xs text-right ${room.tradingEnabled ? 'text-[#36D399]' : 'text-[#A0A9BC]'}`}>
                {room.tradingEnabled ? `Enabled · ${room.tradeExpirySeconds}s expiry` : 'Disabled'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#A0A9BC]">Removal Policy</dt>
              <dd className="text-[#F5F6FA] text-xs text-right">
                {room.removedPlayerPolicy === 'release_to_pool' ? 'Release to pool' : 'Freeze roster'}
              </dd>
            </div>
          </dl>

          {me && !isHost && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction(onToggleReady)}
              className={`w-full py-3 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                me.readyStatus
                  ? 'bg-[#19243B] text-[#F5F6FA] hover:bg-[#233252]'
                  : 'bg-[#36D399] text-[#070914] hover:brightness-105'
              }`}
            >
              {me.readyStatus ? 'Set Not Ready' : 'Mark Ready'}
            </button>
          )}

          {isModerator && (
            <div className="space-y-2.5">
              <button
                type="button"
                disabled={busy || !canStart}
                onClick={() => void runAction(onStartAuction)}
                className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-lg bg-[#9B6DFF] text-white text-sm font-semibold hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed transition-all cursor-pointer"
              >
                <Play className="w-4 h-4" />
                Start Live Auction
              </button>
              {!canStart && (
                <p className="text-[11px] text-[#FFAA52] text-center">
                  {players.length < room.minPlayers
                    ? `Need at least ${room.minPlayers} players to start.`
                    : `Waiting for ${nonHostUnready.length} player(s) to mark Ready.`}
                </p>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => void runAction(onToggleLock)}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#19243B] text-[#F5F6FA] text-xs font-semibold hover:bg-[#233252] cursor-pointer"
              >
                {room.isLobbyLocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                {room.isLobbyLocked ? 'Unlock Lobby' : 'Lock Lobby'}
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
