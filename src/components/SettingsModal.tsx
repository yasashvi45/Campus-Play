import { useEffect, useState } from 'react';
import {
  Bell,
  Gauge,
  Music2,
  Play,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Timer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  SOUND_PREVIEW_ITEMS,
  soundEngine,
  type AudioPreferences,
  type SoundPreviewKey,
} from '../lib/sound.ts';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock.ts';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  audioPrefs: AudioPreferences;
  reduceMotion: boolean;
  confirmBeforeBid: boolean;
  onUpdateAudioPrefs: (partial: Partial<AudioPreferences>) => void;
  onToggleReduceMotion: () => void;
  onToggleConfirmBeforeBid: () => void;
}

export function SettingsModal({
  open,
  onClose,
  audioPrefs,
  reduceMotion,
  confirmBeforeBid,
  onUpdateAudioPrefs,
  onToggleReduceMotion,
  onToggleConfirmBeforeBid,
}: SettingsModalProps) {
  useBodyScrollLock(open);
  const [audioUnlocked, setAudioUnlocked] = useState<boolean>(() => soundEngine.isAudioUnlocked());
  const [lastPreview, setLastPreview] = useState<SoundPreviewKey | null>(null);

  useEffect(() => {
    if (!open) return;
    setAudioUnlocked(soundEngine.isAudioUnlocked());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleUnlock = () => {
    const unlocked = soundEngine.unlockAudio();
    setAudioUnlocked(unlocked || soundEngine.isAudioUnlocked());
    soundEngine.previewSound('bid_accepted');
    setLastPreview('bid_accepted');
  };

  const handlePreview = (key: SoundPreviewKey) => {
    soundEngine.previewSound(key);
    setAudioUnlocked(soundEngine.isAudioUnlocked());
    setLastPreview(key);
  };

  const handleReset = () => {
    soundEngine.resetPrefs();
    if (reduceMotion) onToggleReduceMotion();
    if (confirmBeforeBid) onToggleConfirmBeforeBid();
  };

  const ToggleRow = ({
    icon,
    title,
    description,
    enabled,
    onToggle,
    disabled,
  }: {
    icon: React.ReactNode;
    title: string;
    description: string;
    enabled: boolean;
    onToggle: () => void;
    disabled?: boolean;
  }) => (
    <button
      type="button"
      disabled={disabled}
      onClick={onToggle}
      role="switch"
      aria-checked={enabled}
      className={`w-full flex items-center justify-between gap-3 p-3 rounded-xl border text-left transition-colors ${
        disabled
          ? 'bg-[#0B1020] border-white/6 opacity-50 cursor-not-allowed'
          : enabled
            ? 'bg-[#141D32] border-[#36D399]/35 hover:border-[#36D399]/55 cursor-pointer'
            : 'bg-[#0D1324] border-white/10 hover:border-white/20 cursor-pointer'
      }`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <span className={`mt-0.5 shrink-0 ${enabled ? 'text-[#36D399]' : 'text-[#8E9BB4]'}`}>
          {icon}
        </span>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#F5F6FA]">{title}</div>
          <div className="text-[11px] text-[#A0A9BC] leading-snug mt-0.5">{description}</div>
        </div>
      </div>
      <span
        className={`relative shrink-0 w-10 h-5.5 rounded-full transition-colors flex items-center px-0.5 ${
          enabled ? 'bg-[#36D399]' : 'bg-white/15'
        }`}
      >
        <span
          className={`w-4.5 h-4.5 rounded-full bg-white shadow transition-transform ${
            enabled ? 'translate-x-[18px]' : 'translate-x-0'
          }`}
        />
      </span>
    </button>
  );

  const VolumeSlider = ({
    label,
    value,
    accent,
    disabled,
    onChange,
  }: {
    label: string;
    value: number;
    accent: string;
    disabled?: boolean;
    onChange: (next: number) => void;
  }) => (
    <label className={`block space-y-1 ${disabled ? 'opacity-45' : ''}`}>
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[#CBD5E1] font-medium">{label}</span>
        <span className="font-mono text-[#F5F6FA]">{Math.round(value * 100)}%</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        disabled={disabled}
        value={Math.round(value * 100)}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        className="w-full cursor-pointer disabled:cursor-not-allowed"
        style={{ accentColor: accent }}
      />
    </label>
  );

  return (
    <div
      className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center sm:p-4 bg-black/78 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-[#0B1020] border-t sm:border border-white/15 shadow-2xl overflow-hidden animate-sheet-up sm:animate-page-in"
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-4 border-b border-white/10 bg-[#0D1324]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#32D5F5]/15 border border-[#32D5F5]/35 flex items-center justify-center text-[#32D5F5] shrink-0">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id="settings-modal-title" className="font-display text-2xl font-bold text-[#F5F6FA] leading-none">
                Audio & Preferences
              </h2>
              <p className="text-[11px] text-[#A0A9BC] mt-0.5">
                Saved automatically on this device
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-2 rounded-lg bg-[#141D32] border border-white/10 text-[#A0A9BC] hover:text-[#F5F6FA] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto clean-scroll p-5 space-y-6">
          {/* Master Sound & Autoplay Unlock */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[#32D5F5]">
                Master Audio
              </h3>
              <button
                type="button"
                onClick={() => onUpdateAudioPrefs({ muted: !audioPrefs.muted })}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                  audioPrefs.muted
                    ? 'bg-[#FF526A]/15 border-[#FF526A]/45 text-[#FF526A]'
                    : 'bg-[#36D399]/15 border-[#36D399]/40 text-[#36D399]'
                }`}
              >
                {audioPrefs.muted ? (
                  <>
                    <VolumeX className="w-3.5 h-3.5" />
                    All Audio Muted
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5" />
                    Audio Enabled
                  </>
                )}
              </button>
            </div>

            {!audioUnlocked && !audioPrefs.muted && (
              <div className="rounded-xl bg-[#141D32] border border-[#E8BD64]/35 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <p className="text-[11px] text-[#E8BD64] leading-snug">
                  Browsers block auction sounds until you tap once. Enable audio to hear live bids, countdown ticks, and the SOLD gavel.
                </p>
                <button
                  type="button"
                  onClick={handleUnlock}
                  className="px-3 py-1.5 rounded-lg bg-[#E8BD64] text-[#070914] text-xs font-bold hover:brightness-110 shrink-0 cursor-pointer"
                >
                  Enable & Test
                </button>
              </div>
            )}

            <div className="rounded-xl bg-[#0D1324] border border-white/10 p-4 space-y-3">
              <VolumeSlider
                label="Master Volume"
                value={audioPrefs.volume}
                accent="#32D5F5"
                disabled={audioPrefs.muted}
                onChange={(v) => onUpdateAudioPrefs({ volume: v, muted: v === 0 ? true : false })}
              />
              <VolumeSlider
                label="Auction Sounds (Bids, Gavel, Fanfare)"
                value={audioPrefs.auctionVolume}
                accent="#36D399"
                disabled={audioPrefs.muted || audioPrefs.auctionMuted}
                onChange={(v) => onUpdateAudioPrefs({ auctionVolume: v, muted: false })}
              />
              <VolumeSlider
                label="Interface Effects (Flips, Clicks, Join/Leave)"
                value={audioPrefs.effectsVolume}
                accent="#9B6DFF"
                disabled={audioPrefs.muted || audioPrefs.interfaceMuted}
                onChange={(v) => onUpdateAudioPrefs({ effectsVolume: v })}
              />
              <VolumeSlider
                label="Ambient Atmosphere"
                value={audioPrefs.ambientVolume}
                accent="#E8BD64"
                disabled={audioPrefs.muted || !audioPrefs.ambientEnabled}
                onChange={(v) => onUpdateAudioPrefs({ ambientVolume: v })}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <ToggleRow
                icon={<Volume2 className="w-4 h-4" />}
                title="Sound Effects (SFX)"
                description="Bids, outbid alerts, reveals, and card clicks"
                enabled={audioPrefs.sfxEnabled}
                disabled={audioPrefs.muted}
                onToggle={() => onUpdateAudioPrefs({ sfxEnabled: !audioPrefs.sfxEnabled })}
              />
              <ToggleRow
                icon={<Timer className="w-4 h-4" />}
                title="Countdown Ticks"
                description="Timer start, caution warning, and final 5 seconds"
                enabled={audioPrefs.countdownEnabled}
                disabled={audioPrefs.muted}
                onToggle={() => onUpdateAudioPrefs({ countdownEnabled: !audioPrefs.countdownEnabled })}
              />
              <ToggleRow
                icon={<Bell className="w-4 h-4" />}
                title="Announcements & Chimes"
                description="SOLD gavel, UNSOLD, pause/resume, trades & winner"
                enabled={audioPrefs.announcementsEnabled}
                disabled={audioPrefs.muted}
                onToggle={() =>
                  onUpdateAudioPrefs({ announcementsEnabled: !audioPrefs.announcementsEnabled })
                }
              />
              <ToggleRow
                icon={<Music2 className="w-4 h-4" />}
                title="Ambient Atmosphere"
                description="Subtle synthesized low drone while in auction (off by default)"
                enabled={audioPrefs.ambientEnabled}
                disabled={audioPrefs.muted}
                onToggle={() => {
                  const next = !audioPrefs.ambientEnabled;
                  if (next) soundEngine.unlockAudio();
                  onUpdateAudioPrefs({ ambientEnabled: next });
                }}
              />
            </div>
          </section>

          {/* Gameplay & Motion Preferences */}
          <section className="space-y-3">
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[#9B6DFF]">
              Gameplay & Display
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <ToggleRow
                icon={<Gauge className="w-4 h-4" />}
                title="Reduce Motion"
                description="Calmer transitions and skip character reveal suspense animation"
                enabled={reduceMotion}
                onToggle={onToggleReduceMotion}
              />
              <ToggleRow
                icon={<ShieldCheck className="w-4 h-4" />}
                title="Confirm Before Bidding"
                description="Require a second tap before submitting each live bid"
                enabled={confirmBeforeBid}
                onToggle={onToggleConfirmBeforeBid}
              />
            </div>
          </section>

          {/* Sound Preview Deck (All 18 Original Synthesized SFX) */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[#E8BD64]">
                Preview All 18 Auction Sounds
              </h3>
              <span className="text-[11px] text-[#A0A9BC]">Original Web Audio synthesis</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {SOUND_PREVIEW_ITEMS.map((item) => {
                const isActive = lastPreview === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handlePreview(item.key)}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#32D5F5]/14 border-[#32D5F5]/45 text-[#F5F6FA]'
                        : 'bg-[#0D1324] border-white/10 text-[#CBD5E1] hover:border-white/25 hover:text-[#F5F6FA]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold truncate">{item.label}</div>
                      <div className="text-[9px] font-mono uppercase tracking-wider text-[#8E9BB4]">
                        {item.group}
                      </div>
                    </div>
                    <Play className="w-3 h-3 text-[#32D5F5] shrink-0" />
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-3.5 border-t border-white/10 bg-[#0D1324]">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#141D32] border border-white/10 text-xs font-medium text-[#A0A9BC] hover:text-[#F5F6FA] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Defaults
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-[#9B6DFF] text-white text-xs font-semibold hover:brightness-110 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
