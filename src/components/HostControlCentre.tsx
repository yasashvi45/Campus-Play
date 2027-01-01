import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Crown,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Sliders,
  Sparkles,
  StopCircle,
  UserMinus,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AuctionSpeed, RoomStateSnapshot } from '../shared/types.ts';
import type { AudioPreferences } from '../lib/sound.ts';
import { formatRelativeTime } from '../shared/format.ts';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock.ts';
import { PremiumSelect } from './PremiumSelect.tsx';
import { PremiumButton } from './PremiumButton.tsx';

export interface HostSettingsPatch {
  countdownSeconds?: number;
  antiSnipeSeconds?: number;
  warningSeconds?: number;
  auctionSpeed?: AuctionSpeed;
  bidIncrements?: number[];
  allowSpectators?: boolean;
  hostGraceSeconds?: number;
  tradeExpirySeconds?: number;
}

interface HostControlCentreProps {
  open: boolean;
  onClose: () => void;
  snapshot: RoomStateSnapshot;
  isModerator: boolean;
  isHost: boolean;
  audioPrefs: AudioPreferences;
  reduceMotion: boolean;
  confirmBeforeBid: boolean;
  lastBidRttMs: number | null;
  lastServerProcessMs: number | null;
  onUpdateAudioPrefs: (partial: Partial<AudioPreferences>) => void;
  onToggleReduceMotion: () => void;
  onToggleConfirmBeforeBid: () => void;
  onUpdateSettings: (patch: HostSettingsPatch) => Promise<void>;
  onAdjustTimer: (input: { deltaSeconds?: number; setSeconds?: number }) => Promise<void>;
  onPause: () => Promise<void>;
  onResume: () => Promise<void>;
  onSkip: () => Promise<void>;
  onEndAuction: () => Promise<void>;
  onRequeueUnsold: (characterId: string) => Promise<void>;
  onAppointCoHost: (playerId: number | null) => Promise<void>;
  onTransferHost: (playerId: number) => Promise<void>;
  onRemovePlayer: (playerId: number, reason?: string) => Promise<void>;
}

const INCREMENT_PRESETS: Array<{ value: string; label: string; values: number[] }> = [
  { value: '0.5,1,2,5', label: '+0.5 / +1 / +2 / +5', values: [0.5, 1, 2, 5] },
  { value: '1,2,5,10', label: '+1 / +2 / +5 / +10', values: [1, 2, 5, 10] },
  { value: '2,5,10,20', label: '+2 / +5 / +10 / +20', values: [2, 5, 10, 20] },
  { value: '5,10,25,50', label: '+5 / +10 / +25 / +50', values: [5, 10, 25, 50] },
];

export function HostControlCentre({
  open,
  onClose,
  snapshot,
  isModerator,
  isHost,
  audioPrefs,
  reduceMotion,
  confirmBeforeBid,
  lastBidRttMs,
  lastServerProcessMs,
  onUpdateAudioPrefs,
  onToggleReduceMotion,
  onToggleConfirmBeforeBid,
  onUpdateSettings,
  onAdjustTimer,
  onPause,
  onResume,
  onSkip,
  onEndAuction,
  onRequeueUnsold,
  onAppointCoHost,
  onTransferHost,
  onRemovePlayer,
}: HostControlCentreProps) {
  useBodyScrollLock(open);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [removeTargetId, setRemoveTargetId] = useState<number | null>(null);
  const [removeReason, setRemoveReason] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (confirmEnd) {
        setConfirmEnd(false);
      } else if (removeTargetId !== null) {
        setRemoveTargetId(null);
      } else {
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, confirmEnd, removeTargetId, onClose]);

  if (!open) return null;

  const { room, players, unsoldCharacters, recentEvents } = snapshot;
  const isPaused = room.status === 'PAUSED';
  const currentPresetValue = room.bidIncrements.join(',');
  const matchingPreset = INCREMENT_PRESETS.find((p) => p.value === currentPresetValue);

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusyKey(key);
    try {
      await fn();
    } finally {
      setBusyKey(null);
    }
  };

  const eligibleCandidates = players.filter((p) => !p.isRemoved && p.userId !== room.hostUserId);
  const auditEvents = recentEvents.filter((e) => e.eventData !== undefined).slice(0, 12);

  return (
    <div className="fixed inset-0 z-[70] flex justify-end items-end md:items-stretch">
      <button
        type="button"
        aria-label="Close control centre"
        onClick={onClose}
        className="absolute inset-0 bg-black/70 backdrop-blur-[2px] cursor-pointer"
      />
      <aside className="relative z-10 w-full md:w-[440px] max-h-[88vh] md:max-h-full flex flex-col rounded-t-2xl md:rounded-none md:border-l border-t md:border-t-0 border-white/14 bg-[#0B1020] shadow-[0_-18px_50px_rgba(0,0,0,0.85)] md:shadow-[-18px_0_50px_rgba(0,0,0,0.75)] animate-sheet-up md:animate-drawer-in">
        {/* Handle bar (mobile) */}
        <div className="md:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1 rounded-full bg-white/20" />
        </div>

        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#9B6DFF]/18 border border-[#9B6DFF]/35 flex items-center justify-center shrink-0">
              <Sliders className="w-4 h-4 text-[#9B6DFF]" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-xl font-bold tracking-wide text-[#F5F6FA] leading-none">
                {isModerator ? 'Control Centre' : 'Room Preferences'}
              </h3>
              <p className="text-[11px] text-[#A0A9BC] mt-0.5 truncate">
                {room.roomName} · {room.roomCode}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to auction"
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-xl bg-[#141D32] border border-white/12 text-xs font-semibold text-[#F5F6FA] hover:bg-[#1C2844] hover:border-[#32D5F5]/40 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#32D5F5]" />
            <span>Back</span>
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto clean-scroll p-4 space-y-5 pb-safe">
          {/* Personal preferences (always available to every player) */}
          <section className="rounded-xl bg-[#141D32]/75 border border-white/10 p-3.5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#32D5F5] uppercase tracking-wider">
                <Sparkles className="w-3.5 h-3.5" />
                Player Settings
              </div>
              {(lastBidRttMs !== null || lastServerProcessMs !== null) && (
                <span className="font-mono text-[10px] text-[#36D399]">
                  {lastBidRttMs !== null ? `RTT ${lastBidRttMs}ms` : ''}
                  {lastBidRttMs !== null && lastServerProcessMs !== null ? ' · ' : ''}
                  {lastServerProcessMs !== null ? `Srv ${lastServerProcessMs}ms` : ''}
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => onUpdateAudioPrefs({ muted: !audioPrefs.muted })}
                className={`min-h-[42px] px-2 flex flex-col items-center justify-center gap-0.5 rounded-xl border text-[11px] font-semibold transition-colors cursor-pointer ${
                  !audioPrefs.muted
                    ? 'bg-[#36D399]/15 border-[#36D399]/40 text-[#36D399]'
                    : 'bg-[#0D1324] border-white/10 text-[#A0A9BC]'
                }`}
              >
                {audioPrefs.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                <span>{audioPrefs.muted ? 'Muted' : 'Audio On'}</span>
              </button>
              <button
                type="button"
                onClick={onToggleReduceMotion}
                className={`min-h-[42px] px-2 flex flex-col items-center justify-center gap-0.5 rounded-xl border text-[11px] font-semibold transition-colors cursor-pointer ${
                  reduceMotion
                    ? 'bg-[#9B6DFF]/20 border-[#9B6DFF]/45 text-[#CBB2FF]'
                    : 'bg-[#0D1324] border-white/10 text-[#A0A9BC]'
                }`}
              >
                <Gauge className="w-3.5 h-3.5" />
                <span>{reduceMotion ? 'Calm UI' : 'Full Motion'}</span>
              </button>
              <button
                type="button"
                onClick={onToggleConfirmBeforeBid}
                className={`min-h-[42px] px-2 flex flex-col items-center justify-center gap-0.5 rounded-xl border text-[11px] font-semibold transition-colors cursor-pointer ${
                  confirmBeforeBid
                    ? 'bg-[#E8BD64]/18 border-[#E8BD64]/45 text-[#E8BD64]'
                    : 'bg-[#0D1324] border-white/10 text-[#A0A9BC]'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{confirmBeforeBid ? 'Confirm Bid' : '1-Tap Bid'}</span>
              </button>
            </div>

            {/* Multi-channel Volume Controls */}
            <div className="space-y-2.5 pt-1 border-t border-white/8">
              <label className="block space-y-1">
                <div className="flex items-center justify-between text-[11px] text-[#C8D0E0]">
                  <span>Auction SFX (Bids, Timer, Sold)</span>
                  <span className="font-mono text-[#32D5F5]">{Math.round(audioPrefs.auctionVolume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(audioPrefs.auctionVolume * 100)}
                  onChange={(e) => onUpdateAudioPrefs({ auctionVolume: Number(e.target.value) / 100, muted: false })}
                  className="w-full accent-[#32D5F5] cursor-pointer"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-[11px] text-[#C8D0E0]">
                  <span>UI Effects (Flips, Clicks)</span>
                  <span className="font-mono text-[#9B6DFF]">{Math.round(audioPrefs.effectsVolume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(audioPrefs.effectsVolume * 100)}
                  onChange={(e) => onUpdateAudioPrefs({ effectsVolume: Number(e.target.value) / 100 })}
                  className="w-full accent-[#9B6DFF] cursor-pointer"
                />
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-[#C8D0E0]">
                  <span>Ambient Atmosphere</span>
                  <button
                    type="button"
                    onClick={() => onUpdateAudioPrefs({ ambientEnabled: !audioPrefs.ambientEnabled })}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border cursor-pointer ${
                      audioPrefs.ambientEnabled
                        ? 'bg-[#E8BD64]/20 border-[#E8BD64]/45 text-[#E8BD64]'
                        : 'bg-[#0D1324] border-white/10 text-[#A0A9BC]'
                    }`}
                  >
                    {audioPrefs.ambientEnabled ? 'On' : 'Off'}
                  </button>
                </div>
                {audioPrefs.ambientEnabled && (
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(audioPrefs.ambientVolume * 100)}
                    onChange={(e) => onUpdateAudioPrefs({ ambientVolume: Number(e.target.value) / 100 })}
                    className="w-full accent-[#E8BD64] cursor-pointer"
                  />
                )}
              </div>
            </div>
          </section>

          {/* Character Counters (visible to everyone) */}
          <section className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-[#141D32]/80 border border-white/10 p-2.5 text-center">
              <div className="font-mono tabular-nums text-lg font-bold text-[#36D399]">
                {room.soldCount}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-[#A0A9BC]">Sold</div>
            </div>
            <div className="rounded-xl bg-[#141D32]/80 border border-white/10 p-2.5 text-center">
              <div className="font-mono tabular-nums text-lg font-bold text-[#FFAA52]">
                {room.unsoldCount}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-[#A0A9BC]">Unsold</div>
            </div>
            <div className="rounded-xl bg-[#141D32]/80 border border-white/10 p-2.5 text-center">
              <div className="font-mono tabular-nums text-lg font-bold text-[#32D5F5]">
                {room.remainingPoolCount + room.reauctionQueueCount}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-[#A0A9BC]">Remaining</div>
            </div>
          </section>

          {!isModerator ? (
            <div className="rounded-xl bg-[#141D32]/50 border border-white/8 p-3.5 text-xs text-[#A0A9BC] leading-relaxed">
              Live timer, pacing, unsold re-auction, and host transfer controls are restricted to the
              room host and appointed co-host.
            </div>
          ) : (
            <>
              {/* Live Auction Actions */}
              <section className="rounded-xl bg-[#141D32]/75 border border-white/10 p-3.5 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#E8BD64] uppercase tracking-wider">
                  <Clock className="w-3.5 h-3.5" />
                  Live Round Control
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <PremiumButton
                    variant={isPaused ? 'gold' : 'secondary'}
                    loading={busyKey === 'pauseResume'}
                    onClick={() => runAction('pauseResume', isPaused ? onResume : onPause)}
                  >
                    {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                    {isPaused ? 'Resume' : 'Pause'}
                  </PremiumButton>
                  <PremiumButton
                    variant="secondary"
                    loading={busyKey === 'skip'}
                    onClick={() => runAction('skip', onSkip)}
                  >
                    <SkipForward className="w-4 h-4" />
                    Skip Fighter
                  </PremiumButton>
                </div>

                {/* Live Timer Adjusters */}
                <div className="space-y-1.5">
                  <div className="text-[11px] text-[#A0A9BC]">Adjust active timer</div>
                  <div className="grid grid-cols-3 gap-2">
                    <PremiumButton
                      size="sm"
                      variant="secondary"
                      loading={busyKey === 't-5'}
                      onClick={() => runAction('t-5', () => onAdjustTimer({ deltaSeconds: -5 }))}
                    >
                      −5s
                    </PremiumButton>
                    <PremiumButton
                      size="sm"
                      variant="secondary"
                      loading={busyKey === 't+5'}
                      onClick={() => runAction('t+5', () => onAdjustTimer({ deltaSeconds: 5 }))}
                    >
                      +5s
                    </PremiumButton>
                    <PremiumButton
                      size="sm"
                      variant="secondary"
                      loading={busyKey === 't+10'}
                      onClick={() => runAction('t+10', () => onAdjustTimer({ deltaSeconds: 10 }))}
                    >
                      +10s
                    </PremiumButton>
                  </div>
                </div>
              </section>

              {/* Timing, Speed & Bid Rules */}
              <section className="rounded-xl bg-[#141D32]/75 border border-white/10 p-3.5 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#9B6DFF] uppercase tracking-wider">
                  <Gauge className="w-3.5 h-3.5" />
                  Timing & Pacing
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <PremiumSelect
                    label="Default Timer"
                    compact
                    value={room.countdownSeconds}
                    options={[
                      { value: 10, label: '10 seconds' },
                      { value: 15, label: '15 seconds' },
                      { value: 20, label: '20 seconds' },
                      { value: 30, label: '30 seconds' },
                      { value: 45, label: '45 seconds' },
                      { value: 60, label: '60 seconds' },
                    ]}
                    onChange={(v) => void runAction('cd', () => onUpdateSettings({ countdownSeconds: v }))}
                  />
                  <p className="text-[10px] text-[#8E9BB4] leading-snug">
                    Every valid accepted bid resets the countdown to this full duration. Rejected and duplicate bids do not reset the timer.
                  </p>
                  <PremiumSelect
                    label="Auction Speed"
                    compact
                    value={room.auctionSpeed}
                    options={[
                      { value: 'slow', label: 'Slow', description: '5.2s between rounds' },
                      { value: 'normal', label: 'Normal', description: '4.0s between rounds' },
                      { value: 'fast', label: 'Fast', description: '2.4s between rounds' },
                    ]}
                    onChange={(v) => void runAction('spd', () => onUpdateSettings({ auctionSpeed: v }))}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <PremiumSelect
                    label="Anti-Snipe Extension"
                    compact
                    value={room.antiSnipeSeconds}
                    options={[
                      { value: 0, label: 'Off' },
                      { value: 3, label: '+3 seconds' },
                      { value: 5, label: '+5 seconds' },
                      { value: 8, label: '+8 seconds' },
                      { value: 10, label: '+10 seconds' },
                    ]}
                    onChange={(v) => void runAction('as', () => onUpdateSettings({ antiSnipeSeconds: v }))}
                  />
                  <PremiumSelect
                    label="Warning Highlight"
                    compact
                    value={room.warningSeconds}
                    options={[
                      { value: 3, label: 'Last 3s' },
                      { value: 5, label: 'Last 5s' },
                      { value: 8, label: 'Last 8s' },
                      { value: 10, label: 'Last 10s' },
                    ]}
                    onChange={(v) => void runAction('ws', () => onUpdateSettings({ warningSeconds: v }))}
                  />
                </div>

                <PremiumSelect
                  label="Quick Bid Increments"
                  compact
                  value={matchingPreset?.value ?? '1,2,5,10'}
                  options={INCREMENT_PRESETS.map((p) => ({ value: p.value, label: p.label }))}
                  onChange={(v) => {
                    const preset = INCREMENT_PRESETS.find((p) => p.value === v);
                    if (preset) {
                      void runAction('inc', () => onUpdateSettings({ bidIncrements: preset.values }));
                    }
                  }}
                />

                <div className="grid grid-cols-2 gap-3">
                  <PremiumSelect
                    label="Host Grace Timer"
                    compact
                    value={room.hostGraceSeconds}
                    options={[
                      { value: 15, label: '15 seconds' },
                      { value: 30, label: '30 seconds' },
                      { value: 60, label: '60 seconds' },
                      { value: 120, label: '2 minutes' },
                    ]}
                    onChange={(v) => void runAction('hg', () => onUpdateSettings({ hostGraceSeconds: v }))}
                  />
                  <div className="flex flex-col justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        void runAction('spec', () =>
                          onUpdateSettings({ allowSpectators: !room.allowSpectators }),
                        )
                      }
                      className={`min-h-[40px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                        room.allowSpectators
                          ? 'bg-[#32D5F5]/15 border-[#32D5F5]/40 text-[#32D5F5]'
                          : 'bg-[#0D1324] border-white/10 text-[#A0A9BC]'
                      }`}
                    >
                      {room.allowSpectators ? 'Spectators: On' : 'Spectators: Off'}
                    </button>
                  </div>
                </div>

                {room.tradingEnabled && (
                  <PremiumSelect
                    label="Trade Offer Expiry"
                    compact
                    value={room.tradeExpirySeconds}
                    options={[
                      { value: 60, label: '60 seconds' },
                      { value: 120, label: '2 minutes' },
                      { value: 180, label: '3 minutes' },
                      { value: 300, label: '5 minutes' },
                      { value: 600, label: '10 minutes' },
                    ]}
                    onChange={(v) => void runAction('te', () => onUpdateSettings({ tradeExpirySeconds: v }))}
                  />
                )}
              </section>

              {/* Unsold Queue / Re-auction */}
              {unsoldCharacters.length > 0 && (
                <section className="rounded-xl bg-[#141D32]/75 border border-white/10 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#FFAA52] uppercase tracking-wider">
                      <RotateCcw className="w-3.5 h-3.5" />
                      Unsold / Skipped ({unsoldCharacters.length})
                    </div>
                  </div>
                  <div className="space-y-1.5 max-h-44 overflow-y-auto clean-scroll pr-1">
                    {unsoldCharacters.map((c) => (
                      <div
                        key={c.characterId}
                        className="flex items-center justify-between gap-2 rounded-lg bg-[#0D1324] border border-white/8 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#F5F6FA] truncate">
                            {c.characterName}
                          </div>
                          <div className="text-[10px] text-[#A0A9BC]">{c.tier}-Tier</div>
                        </div>
                        <button
                          type="button"
                          disabled={c.queued || busyKey === `rq-${c.characterId}`}
                          onClick={() =>
                            void runAction(`rq-${c.characterId}`, () =>
                              onRequeueUnsold(c.characterId),
                            )
                          }
                          className={`min-h-[32px] px-2.5 rounded-lg font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                            c.queued
                              ? 'bg-[#36D399]/15 text-[#36D399] border border-[#36D399]/30'
                              : 'bg-[#FFAA52]/18 hover:bg-[#FFAA52]/28 text-[#FFAA52] border border-[#FFAA52]/35'
                          }`}
                        >
                          {c.queued ? 'Queued' : 'Re-auction'}
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Player Management & Activity */}
              <section className="rounded-xl bg-[#141D32]/75 border border-white/10 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#32D5F5] uppercase tracking-wider">
                    <Users className="w-3.5 h-3.5" />
                    Players ({players.filter((p) => !p.isRemoved).length})
                  </div>
                  <span className="text-[10px] text-[#A0A9BC]">
                    Policy:{' '}
                    {room.removedPlayerPolicy === 'release_to_pool'
                      ? 'Release to Pool'
                      : 'Freeze Roster'}
                  </span>
                </div>

                <div className="space-y-2">
                  {players.map((p) => {
                    const isSelfHost = p.userId === room.hostUserId;
                    const confirming = removeTargetId === p.id;
                    return (
                      <div
                        key={p.id}
                        className={`rounded-lg border p-2.5 space-y-2 ${
                          p.isRemoved
                            ? 'bg-[#0A0E1A]/70 border-[#FF526A]/25 opacity-75'
                            : 'bg-[#0D1324] border-white/8'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                p.isRemoved
                                  ? 'bg-[#FF526A]'
                                  : p.connectionStatus === 'online'
                                    ? 'bg-[#36D399]'
                                    : 'bg-[#FFAA52]'
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-semibold text-[#F5F6FA] truncate">
                                  {p.displayName}
                                </span>
                                {isSelfHost && (
                                  <Crown className="w-3 h-3 text-[#E8BD64] shrink-0" />
                                )}
                                {p.isRemoved && (
                                  <span className="text-[10px] text-[#FF8A9B] font-semibold">
                                    Removed
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-[#8E9AB2] tabular-nums">
                                Bids: {p.bidCount} · Trades: {p.tradeCount} · Disconnects:{' '}
                                {p.disconnectCount}
                                {p.lastDisconnectedAt
                                  ? ` (${formatRelativeTime(p.lastDisconnectedAt)})`
                                  : ''}
                              </div>
                            </div>
                          </div>
                          {!isSelfHost && !p.isRemoved && (
                            <button
                              type="button"
                              onClick={() => {
                                setRemoveTargetId(confirming ? null : p.id);
                                setRemoveReason('');
                              }}
                              aria-label={`Remove ${p.displayName}`}
                              className="p-1.5 rounded-lg bg-[#FF526A]/14 border border-[#FF526A]/30 text-[#FF8A9B] hover:bg-[#FF526A]/25 cursor-pointer shrink-0"
                            >
                              <UserMinus className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        {confirming && (
                          <div className="rounded-lg bg-[#FF526A]/10 border border-[#FF526A]/30 p-2.5 space-y-2">
                            <p className="text-[11px] text-[#FFB3BF]">
                              Remove <strong>{p.displayName}</strong>? Historical bids stay intact.{' '}
                              {room.removedPlayerPolicy === 'release_to_pool'
                                ? 'Their purchased fighters will return to the re-auction queue.'
                                : 'Their purchased roster and purse will be frozen.'}
                            </p>
                            <input
                              type="text"
                              maxLength={120}
                              value={removeReason}
                              onChange={(e) => setRemoveReason(e.target.value)}
                              placeholder="Optional reason (logged for audit)..."
                              className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B1020] border border-white/12 text-[11px] text-[#F5F6FA] focus:outline-none focus:border-[#FF526A]"
                            />
                            <div className="grid grid-cols-2 gap-1.5">
                              <button
                                type="button"
                                onClick={() => setRemoveTargetId(null)}
                                className="min-h-[30px] rounded-lg bg-[#141D32] text-[11px] font-semibold text-[#A0A9BC] cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={busyKey === `rm-${p.id}`}
                                onClick={() =>
                                  void runAction(`rm-${p.id}`, async () => {
                                    await onRemovePlayer(p.id, removeReason.trim() || undefined);
                                    setRemoveTargetId(null);
                                    setRemoveReason('');
                                  })
                                }
                                className="min-h-[30px] rounded-lg bg-[#FF526A] text-[11px] font-semibold text-white cursor-pointer disabled:opacity-50"
                              >
                                Confirm Remove
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Primary Host Governance */}
              {isHost && eligibleCandidates.length > 0 && (
                <section className="rounded-xl bg-[#141D32]/75 border border-white/10 p-3.5 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#E8BD64] uppercase tracking-wider">
                    <Crown className="w-3.5 h-3.5" />
                    Co-Host & Handover
                  </div>
                  <div className="space-y-2">
                    {eligibleCandidates.map((p) => {
                      const isCurrentCoHost = room.coHostUserId === p.userId;
                      return (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 rounded-lg bg-[#0D1324] border border-white/8 px-3 py-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: p.avatarColor }}
                            />
                            <span className="text-xs font-medium text-[#F5F6FA] truncate">
                              {p.displayName}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                void runAction(`co-${p.id}`, () =>
                                  onAppointCoHost(isCurrentCoHost ? null : p.id),
                                )
                              }
                              className={`min-h-[30px] px-2 rounded-lg text-[11px] font-semibold cursor-pointer border ${
                                isCurrentCoHost
                                  ? 'bg-[#32D5F5]/20 border-[#32D5F5]/45 text-[#32D5F5]'
                                  : 'bg-[#141D32] border-white/10 text-[#A0A9BC] hover:text-white'
                              }`}
                            >
                              {isCurrentCoHost ? 'Co-Host' : 'Make Co-Host'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void runAction(`tr-${p.id}`, () => onTransferHost(p.id))
                              }
                              className="min-h-[30px] px-2 rounded-lg text-[11px] font-semibold bg-[#E8BD64]/15 border border-[#E8BD64]/35 text-[#E8BD64] cursor-pointer"
                            >
                              Transfer
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* End Auction */}
              <section className="rounded-xl bg-[#FF526A]/8 border border-[#FF526A]/25 p-3.5 space-y-2.5">
                {!confirmEnd ? (
                  <PremiumButton
                    variant="danger"
                    fullWidth
                    onClick={() => setConfirmEnd(true)}
                  >
                    <StopCircle className="w-4 h-4" />
                    End Auction Early
                  </PremiumButton>
                ) : (
                  <div className="space-y-2">
                    <p className="text-xs text-[#FF9BA9]">
                      End this auction now and calculate final team standings?
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <PremiumButton
                        variant="secondary"
                        size="sm"
                        onClick={() => setConfirmEnd(false)}
                      >
                        Cancel
                      </PremiumButton>
                      <PremiumButton
                        variant="danger"
                        size="sm"
                        loading={busyKey === 'end'}
                        onClick={() => runAction('end', onEndAuction)}
                      >
                        Confirm End
                      </PremiumButton>
                    </div>
                  </div>
                )}
              </section>

              {/* Host-only audit trail */}
              {auditEvents.length > 0 && (
                <section className="rounded-xl bg-[#141D32]/60 border border-white/10 p-3.5 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#A0A9BC] uppercase tracking-wider">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#36D399]" />
                    Moderator Audit Trail
                  </div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto clean-scroll pr-1">
                    {auditEvents.map((ev) => (
                      <div key={ev.id} className="text-[11px] leading-snug text-[#C8D0E0]">
                        <span className="text-[#F5F6FA]">{ev.summary}</span>{' '}
                        <span className="text-[#6F7B95]">{formatRelativeTime(ev.createdAt)}</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
