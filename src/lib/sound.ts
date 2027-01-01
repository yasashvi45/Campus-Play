export interface AudioPreferences {
  muted: boolean;
  interfaceMuted: boolean;
  auctionMuted: boolean;
  sfxEnabled: boolean;
  countdownEnabled: boolean;
  announcementsEnabled: boolean;
  volume: number; // master volume 0..1
  auctionVolume: number; // 0..1
  effectsVolume: number; // 0..1
  ambientEnabled: boolean; // optional atmosphere drone (off by default)
  ambientVolume: number; // 0..1
}

export type SoundPreviewKey =
  | 'auction_start'
  | 'character_reveal'
  | 'countdown_start'
  | 'countdown_warning'
  | 'last_five'
  | 'bid_accepted'
  | 'outbid'
  | 'final_bid'
  | 'sold'
  | 'unsold'
  | 'paused'
  | 'resumed'
  | 'player_joined'
  | 'player_left'
  | 'trade_accepted'
  | 'trade_rejected'
  | 'auction_completed'
  | 'champion';

export const SOUND_PREVIEW_ITEMS: Array<{ key: SoundPreviewKey; label: string; group: string }> = [
  { key: 'auction_start', label: 'Auction Start', group: 'Flow' },
  { key: 'character_reveal', label: 'Character Reveal', group: 'Flow' },
  { key: 'countdown_start', label: 'Timer Begin', group: 'Countdown' },
  { key: 'countdown_warning', label: 'Timer Warning', group: 'Countdown' },
  { key: 'last_five', label: 'Final 5s Pulse', group: 'Countdown' },
  { key: 'bid_accepted', label: 'New Highest Bid', group: 'Bidding' },
  { key: 'outbid', label: 'Outbid Alert', group: 'Bidding' },
  { key: 'final_bid', label: 'Final Bid Call', group: 'Bidding' },
  { key: 'sold', label: 'SOLD Gavel', group: 'Outcome' },
  { key: 'unsold', label: 'UNSOLD Knock', group: 'Outcome' },
  { key: 'paused', label: 'Auction Paused', group: 'Flow' },
  { key: 'resumed', label: 'Auction Resumed', group: 'Flow' },
  { key: 'player_joined', label: 'Player Joined', group: 'Room' },
  { key: 'player_left', label: 'Player Left', group: 'Room' },
  { key: 'trade_accepted', label: 'Trade Accepted', group: 'Room' },
  { key: 'trade_rejected', label: 'Trade Rejected', group: 'Room' },
  { key: 'auction_completed', label: 'Auction Complete', group: 'Outcome' },
  { key: 'champion', label: 'Champion Fanfare', group: 'Outcome' },
];

const STORAGE_KEY = 'campus_play_audio_prefs';

export const DEFAULT_AUDIO_PREFS: AudioPreferences = {
  muted: false,
  interfaceMuted: false,
  auctionMuted: false,
  sfxEnabled: true,
  countdownEnabled: true,
  announcementsEnabled: true,
  volume: 0.78,
  auctionVolume: 0.85,
  effectsVolume: 0.65,
  ambientEnabled: false,
  ambientVolume: 0.2,
};

function clamp01(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : fallback;
}

export function normalizeAudioPrefs(raw: unknown): AudioPreferences {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_AUDIO_PREFS };
  const parsed = raw as Partial<AudioPreferences>;
  return {
    muted: Boolean(parsed.muted),
    interfaceMuted: Boolean(parsed.interfaceMuted),
    auctionMuted: Boolean(parsed.auctionMuted),
    sfxEnabled: parsed.sfxEnabled !== undefined ? Boolean(parsed.sfxEnabled) : DEFAULT_AUDIO_PREFS.sfxEnabled,
    countdownEnabled:
      parsed.countdownEnabled !== undefined
        ? Boolean(parsed.countdownEnabled)
        : DEFAULT_AUDIO_PREFS.countdownEnabled,
    announcementsEnabled:
      parsed.announcementsEnabled !== undefined
        ? Boolean(parsed.announcementsEnabled)
        : DEFAULT_AUDIO_PREFS.announcementsEnabled,
    volume: clamp01(parsed.volume, DEFAULT_AUDIO_PREFS.volume),
    auctionVolume: clamp01(parsed.auctionVolume, DEFAULT_AUDIO_PREFS.auctionVolume),
    effectsVolume: clamp01(parsed.effectsVolume, DEFAULT_AUDIO_PREFS.effectsVolume),
    ambientEnabled: Boolean(parsed.ambientEnabled),
    ambientVolume: clamp01(parsed.ambientVolume, DEFAULT_AUDIO_PREFS.ambientVolume),
  };
}

function loadPrefs(): AudioPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_AUDIO_PREFS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AUDIO_PREFS };
    return normalizeAudioPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_AUDIO_PREFS };
  }
}

export type AudioChannel = 'auction' | 'effects' | 'countdown' | 'announcement';

/**
 * Pure event deduplication helper so duplicate Socket.IO packets or React re-renders
 * never trigger the same sound effect twice inside the cooldown window.
 */
export class SoundEventDeduper {
  private seen = new Map<string, number>();

  shouldPlay(eventKey: string, eventId: string | number, cooldownMs = 600, now = Date.now()): boolean {
    const composite = `${eventKey}:${String(eventId)}`;
    const prev = this.seen.get(composite);
    if (prev !== undefined && now - prev < cooldownMs) return false;
    this.seen.set(composite, now);
    if (this.seen.size > 400) {
      for (const [k, ts] of this.seen.entries()) {
        if (now - ts > 60_000) this.seen.delete(k);
      }
    }
    return true;
  }

  reset() {
    this.seen.clear();
  }
}

class AuctionSoundEngine {
  private ctx: AudioContext | null = null;
  private prefs: AudioPreferences = loadPrefs();
  private listeners = new Set<(prefs: AudioPreferences) => void>();
  private lastPlayedAt = new Map<string, number>();
  private deduper = new SoundEventDeduper();
  private ambientOscA: OscillatorNode | null = null;
  private ambientOscB: OscillatorNode | null = null;
  private ambientGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private persist() {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.prefs));
      }
    } catch {
      // Ignore storage quota errors
    }
    this.syncAmbientState();
    this.listeners.forEach((fn) => fn({ ...this.prefs }));
  }

  subscribe(fn: (prefs: AudioPreferences) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  getPrefs(): AudioPreferences {
    return { ...this.prefs };
  }

  updatePrefs(partial: Partial<AudioPreferences>) {
    this.prefs = {
      ...this.prefs,
      ...partial,
      volume: partial.volume !== undefined ? clamp01(partial.volume, this.prefs.volume) : this.prefs.volume,
      auctionVolume:
        partial.auctionVolume !== undefined
          ? clamp01(partial.auctionVolume, this.prefs.auctionVolume)
          : this.prefs.auctionVolume,
      effectsVolume:
        partial.effectsVolume !== undefined
          ? clamp01(partial.effectsVolume, this.prefs.effectsVolume)
          : this.prefs.effectsVolume,
      ambientVolume:
        partial.ambientVolume !== undefined
          ? clamp01(partial.ambientVolume, this.prefs.ambientVolume)
          : this.prefs.ambientVolume,
    };
    this.persist();
  }

  resetPrefs() {
    this.prefs = { ...DEFAULT_AUDIO_PREFS };
    this.persist();
  }

  setMuted(muted: boolean) {
    this.updatePrefs({ muted });
  }

  isMuted(): boolean {
    return this.prefs.muted;
  }

  isAudioUnlocked(): boolean {
    if (typeof window === 'undefined') return false;
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /**
   * Call from a user gesture (click/tap) to unlock Web Audio on mobile/Safari browsers.
   */
  unlockAudio(): boolean {
    const ctx = this.ensureContext(true);
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Browser may still require another gesture
      });
    }
    this.syncAmbientState();
    this.listeners.forEach((fn) => fn({ ...this.prefs }));
    return ctx.state === 'running';
  }

  canTriggerEvent(eventKey: string, eventId: string | number, cooldownMs = 800): boolean {
    return this.deduper.shouldPlay(eventKey, eventId, cooldownMs);
  }

  private ensureContext(allowWhenMuted = false): AudioContext | null {
    if (!allowWhenMuted && (this.prefs.muted || this.prefs.volume <= 0)) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Ignore autoplay restrictions before first gesture
      });
    }
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.25);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private canPlay(key: string, cooldownMs: number, channel: AudioChannel): boolean {
    if (this.prefs.muted || this.prefs.volume <= 0) return false;
    if (channel === 'auction') {
      if (this.prefs.auctionMuted || !this.prefs.sfxEnabled || this.prefs.auctionVolume <= 0) return false;
    } else if (channel === 'effects') {
      if (this.prefs.interfaceMuted || !this.prefs.sfxEnabled || this.prefs.effectsVolume <= 0) return false;
    } else if (channel === 'countdown') {
      if (this.prefs.auctionMuted || !this.prefs.countdownEnabled || this.prefs.auctionVolume <= 0) return false;
    } else if (channel === 'announcement') {
      if (this.prefs.auctionMuted || !this.prefs.announcementsEnabled || this.prefs.auctionVolume <= 0) return false;
    }

    const now = performance.now();
    const prev = this.lastPlayedAt.get(key) ?? 0;
    if (now - prev < cooldownMs) return false;
    this.lastPlayedAt.set(key, now);
    return true;
  }

  private gainFor(channel: AudioChannel): number {
    const master = Math.max(0, Math.min(1, this.prefs.volume));
    if (channel === 'effects') return master * this.prefs.effectsVolume;
    return master * this.prefs.auctionVolume;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    gainVal = 0.08,
    delay = 0,
    channel: AudioChannel = 'auction',
    endFreq?: number,
    force = false,
  ) {
    const ctx = this.ensureContext(force);
    if (!ctx) return;
    const scale = force ? Math.max(0.25, this.gainFor(channel)) : this.gainFor(channel);
    if (scale <= 0.001) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined && endFreq > 0) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }

    const peak = Math.max(0.0005, gainVal * scale);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + Math.min(0.025, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private noiseBurst(
    duration: number,
    filterFreq: number,
    gainVal: number,
    delay = 0,
    channel: AudioChannel = 'auction',
    q = 2.2,
    force = false,
  ) {
    const ctx = this.ensureContext(force);
    if (!ctx) return;
    const scale = force ? Math.max(0.25, this.gainFor(channel)) : this.gainFor(channel);
    if (scale <= 0.001) return;

    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.Q.value = q;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.0005, gainVal * scale), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  /** Original wooden gavel impact (transient noise crack + resonant low body) */
  private gavelStrike(delay = 0, intensity = 1, channel: AudioChannel = 'announcement', force = false) {
    this.noiseBurst(0.065, 1350, 0.14 * intensity, delay, channel, 2.8, force);
    this.tone(165, 0.14, 'triangle', 0.16 * intensity, delay, channel, 68, force);
    this.tone(92, 0.18, 'sine', 0.12 * intensity, delay + 0.005, channel, 48, force);
  }

  /** Ambient low-intensity cinema room drone (optional, off by default) */
  private syncAmbientState() {
    if (typeof window === 'undefined') return;
    const shouldPlay = this.prefs.ambientEnabled && !this.prefs.muted && this.prefs.volume > 0 && this.prefs.ambientVolume > 0;
    if (!shouldPlay) {
      if (this.ambientGain && this.ctx) {
        const now = this.ctx.currentTime;
        this.ambientGain.gain.cancelScheduledValues(now);
        this.ambientGain.gain.setTargetAtTime(0.0001, now, 0.18);
      }
      if (this.ambientOscA) {
        try {
          this.ambientOscA.stop();
        } catch {
          // ignore
        }
        this.ambientOscA = null;
      }
      if (this.ambientOscB) {
        try {
          this.ambientOscB.stop();
        } catch {
          // ignore
        }
        this.ambientOscB = null;
      }
      this.ambientGain = null;
      return;
    }

    const ctx = this.ensureContext(true);
    if (!ctx) return;
    const targetLevel = 0.028 * this.prefs.volume * this.prefs.ambientVolume;
    if (!this.ambientOscA || !this.ambientGain) {
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      oscA.type = 'sine';
      oscB.type = 'triangle';
      oscA.frequency.setValueAtTime(55, ctx.currentTime); // A1
      oscB.frequency.setValueAtTime(82.41, ctx.currentTime); // E2 fifth
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(190, ctx.currentTime);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.setTargetAtTime(targetLevel, ctx.currentTime, 0.45);
      oscA.connect(filter);
      oscB.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      oscA.start();
      oscB.start();
      this.ambientOscA = oscA;
      this.ambientOscB = oscB;
      this.ambientGain = gain;
    } else {
      this.ambientGain.gain.setTargetAtTime(targetLevel, ctx.currentTime, 0.2);
    }
  }

  // ==================== 18 ORIGINAL SYNTHESIZED AUCTION SFX ====================

  /** 1. Auction starting */
  playAuctionStart(force = false) {
    if (!force && !this.canPlay('auction_start', 800, 'announcement')) return;
    this.gavelStrike(0, 0.85, 'announcement', force);
    this.tone(261.6, 0.22, 'triangle', 0.06, 0.14, 'announcement', undefined, force);
    this.tone(329.6, 0.24, 'triangle', 0.06, 0.24, 'announcement', undefined, force);
    this.tone(392.0, 0.3, 'triangle', 0.075, 0.34, 'announcement', undefined, force);
    this.tone(523.25, 0.45, 'sine', 0.085, 0.45, 'announcement', undefined, force);
  }

  /** 2. Character appearing (standard reveal) */
  playReveal(force = false) {
    if (!force && !this.canPlay('reveal', 350, 'auction')) return;
    this.noiseBurst(0.18, 620, 0.045, 0, 'auction', 1.4, force);
    this.tone(196, 0.2, 'triangle', 0.05, 0, 'auction', 294, force);
    this.tone(392, 0.24, 'sine', 0.06, 0.08, 'auction', 440, force);
  }

  /** Dramatic S-tier character reveal */
  playSTierReveal(force = false) {
    if (!force && !this.canPlay('stier_reveal', 550, 'announcement')) return;
    this.noiseBurst(0.24, 480, 0.07, 0, 'announcement', 1.2, force);
    this.tone(130.8, 0.42, 'sawtooth', 0.045, 0, 'announcement', 196, force);
    this.tone(261.6, 0.34, 'triangle', 0.065, 0.09, 'announcement', undefined, force);
    this.tone(392.0, 0.36, 'triangle', 0.07, 0.18, 'announcement', undefined, force);
    this.tone(523.25, 0.48, 'sine', 0.085, 0.27, 'announcement', undefined, force);
  }

  /** 3. Countdown beginning */
  playCountdownStart(force = false) {
    if (!force && !this.canPlay('countdown_start', 600, 'countdown')) return;
    this.tone(440, 0.08, 'sine', 0.045, 0, 'countdown', undefined, force);
    this.tone(587.3, 0.1, 'sine', 0.05, 0.07, 'countdown', undefined, force);
  }

  /** 4. Countdown warning (entering caution zone) */
  playCountdownWarning(force = false) {
    if (!force && !this.canPlay('countdown_warning', 500, 'countdown')) return;
    this.tone(660, 0.09, 'triangle', 0.06, 0, 'countdown', undefined, force);
    this.tone(660, 0.09, 'triangle', 0.05, 0.11, 'countdown', undefined, force);
  }

  /** 5. Last 5 seconds tension tick */
  playFinalFiveSeconds(secondsLeft: number, force = false) {
    if (!force && !this.canPlay('tick', 200, 'countdown')) return;
    const urgent = secondsLeft <= 2;
    const freq = urgent ? 1174 : 880 + (5 - Math.max(1, Math.min(5, secondsLeft))) * 45;
    this.tone(freq, urgent ? 0.1 : 0.07, urgent ? 'triangle' : 'sine', urgent ? 0.085 : 0.055, 0, 'countdown', undefined, force);
    if (urgent) {
      this.tone(110, 0.11, 'sine', 0.065, 0.01, 'countdown', 75, force);
    }
  }

  /** Backward-compatible alias */
  playCountdownTick(urgent = false) {
    this.playFinalFiveSeconds(urgent ? 2 : 5);
  }

  /** 6. New highest bid */
  playBidAccepted(force = false) {
    if (!force && !this.canPlay('bid', 110, 'auction')) return;
    this.tone(523.25, 0.08, 'triangle', 0.075, 0, 'auction', 587.3, force);
    this.tone(783.99, 0.12, 'sine', 0.08, 0.05, 'auction', undefined, force);
  }

  /** 7. Outbid alert */
  playOutbid(force = false) {
    if (!force && !this.canPlay('outbid', 220, 'auction')) return;
    this.tone(440, 0.1, 'sawtooth', 0.05, 0, 'auction', 392, force);
    this.tone(311.1, 0.18, 'triangle', 0.065, 0.08, 'auction', 261.6, force);
  }

  /** 8. Final bid call (going once / last-second bid) */
  playFinalBid(force = false) {
    if (!force && !this.canPlay('final_bid', 250, 'auction')) return;
    this.gavelStrike(0, 0.55, 'auction', force);
    this.tone(698.46, 0.14, 'triangle', 0.07, 0.05, 'auction', 880, force);
  }

  /** 9. SOLD gavel celebration (tier scaled) */
  playSold(tier: 'S' | 'A' | 'B' | 'C' = 'A', force = false) {
    if (!force && !this.canPlay('sold', 450, 'announcement')) return;
    if (tier === 'S') {
      this.gavelStrike(0, 1.1, 'announcement', force);
      this.gavelStrike(0.14, 0.85, 'announcement', force);
      this.tone(523.25, 0.18, 'triangle', 0.085, 0.16, 'announcement', undefined, force);
      this.tone(659.25, 0.2, 'triangle', 0.085, 0.26, 'announcement', undefined, force);
      this.tone(783.99, 0.24, 'triangle', 0.09, 0.36, 'announcement', undefined, force);
      this.tone(1046.5, 0.52, 'sine', 0.11, 0.46, 'announcement', undefined, force);
      return;
    }
    this.gavelStrike(0, tier === 'A' ? 0.95 : 0.78, 'announcement', force);
    this.tone(392.0, 0.14, 'triangle', 0.075, 0.09, 'announcement', undefined, force);
    this.tone(523.25, 0.16, 'triangle', 0.075, 0.18, 'announcement', undefined, force);
    this.tone(659.25, 0.32, 'sine', 0.085, 0.28, 'announcement', undefined, force);
  }

  /** 10. UNSOLD hollow knock */
  playUnsold(force = false) {
    if (!force && !this.canPlay('unsold', 450, 'announcement')) return;
    this.tone(246.9, 0.15, 'triangle', 0.075, 0, 'announcement', 196, force);
    this.noiseBurst(0.08, 650, 0.055, 0.01, 'announcement', 3.0, force);
    this.tone(185.0, 0.26, 'sine', 0.075, 0.15, 'announcement', 146.8, force);
  }

  /** 11. Auction paused */
  playPause(force = false) {
    if (!force && !this.canPlay('pause', 300, 'announcement')) return;
    this.tone(523.25, 0.12, 'sine', 0.055, 0, 'announcement', 392, force);
    this.tone(329.6, 0.2, 'sine', 0.05, 0.09, 'announcement', 261.6, force);
  }

  /** 12. Auction resumed */
  playResume(force = false) {
    if (!force && !this.canPlay('resume', 300, 'announcement')) return;
    this.tone(329.6, 0.1, 'sine', 0.055, 0, 'announcement', 392, force);
    this.tone(523.25, 0.18, 'triangle', 0.065, 0.09, 'announcement', undefined, force);
  }

  /** 13. Player joined */
  playPlayerJoined(force = false) {
    if (!force && !this.canPlay('player_joined', 500, 'effects')) return;
    this.tone(440, 0.08, 'sine', 0.04, 0, 'effects', undefined, force);
    this.tone(587.3, 0.12, 'sine', 0.045, 0.06, 'effects', undefined, force);
  }

  /** 14. Player left */
  playPlayerLeft(force = false) {
    if (!force && !this.canPlay('player_left', 500, 'effects')) return;
    this.tone(440, 0.08, 'sine', 0.035, 0, 'effects', 349.2, force);
    this.tone(293.66, 0.14, 'sine', 0.04, 0.07, 'effects', undefined, force);
  }

  /** 15. Trade accepted */
  playTradeAccepted(force = false) {
    if (!force && !this.canPlay('trade_accepted', 450, 'announcement')) return;
    this.tone(523.25, 0.12, 'triangle', 0.065, 0, 'announcement', undefined, force);
    this.tone(659.25, 0.14, 'triangle', 0.065, 0.09, 'announcement', undefined, force);
    this.tone(783.99, 0.24, 'sine', 0.075, 0.18, 'announcement', undefined, force);
  }

  /** 16. Trade rejected */
  playTradeRejected(force = false) {
    if (!force && !this.canPlay('trade_rejected', 450, 'effects')) return;
    this.tone(330, 0.12, 'triangle', 0.05, 0, 'effects', 261.6, force);
    this.tone(220, 0.2, 'sine', 0.05, 0.1, 'effects', undefined, force);
  }

  /** 17. Auction completed */
  playAuctionCompleted(force = false) {
    if (!force && !this.canPlay('auction_completed', 1200, 'announcement')) return;
    this.gavelStrike(0, 1.0, 'announcement', force);
    this.gavelStrike(0.18, 1.0, 'announcement', force);
    [392.0, 493.88, 587.33, 783.99].forEach((freq, idx) => {
      this.tone(freq, 0.34, 'triangle', 0.07, 0.3 + idx * 0.09, 'announcement', undefined, force);
    });
  }

  /** 18. Championship winner fanfare */
  playChampion(force = false) {
    if (!force && !this.canPlay('champion', 1600, 'announcement')) return;
    const notes = [
      { f: 392.0, d: 0.16, t: 0 },
      { f: 523.25, d: 0.16, t: 0.13 },
      { f: 659.25, d: 0.18, t: 0.26 },
      { f: 783.99, d: 0.28, t: 0.4 },
      { f: 1046.5, d: 0.65, t: 0.62 },
    ];
    notes.forEach((n) => {
      this.tone(n.f, n.d, 'triangle', 0.085, n.t, 'announcement', undefined, force);
      this.tone(n.f * 0.5, n.d, 'sine', 0.045, n.t, 'announcement', undefined, force);
    });
  }

  /** Subtle UI effects */
  playCardFlip() {
    if (!this.canPlay('flip', 85, 'effects')) return;
    this.noiseBurst(0.05, 1900, 0.035, 0, 'effects', 2.0);
    this.tone(360, 0.05, 'sine', 0.025, 0, 'effects', 540);
  }

  playClick() {
    if (!this.canPlay('click', 65, 'effects')) return;
    this.tone(540, 0.032, 'sine', 0.024, 0, 'effects');
  }

  /** Plays a preview bypassing mute/channel gates (for Settings testing) */
  previewSound(key: SoundPreviewKey) {
    this.unlockAudio();
    switch (key) {
      case 'auction_start':
        this.playAuctionStart(true);
        break;
      case 'character_reveal':
        this.playReveal(true);
        break;
      case 'countdown_start':
        this.playCountdownStart(true);
        break;
      case 'countdown_warning':
        this.playCountdownWarning(true);
        break;
      case 'last_five':
        this.playFinalFiveSeconds(2, true);
        break;
      case 'bid_accepted':
        this.playBidAccepted(true);
        break;
      case 'outbid':
        this.playOutbid(true);
        break;
      case 'final_bid':
        this.playFinalBid(true);
        break;
      case 'sold':
        this.playSold('S', true);
        break;
      case 'unsold':
        this.playUnsold(true);
        break;
      case 'paused':
        this.playPause(true);
        break;
      case 'resumed':
        this.playResume(true);
        break;
      case 'player_joined':
        this.playPlayerJoined(true);
        break;
      case 'player_left':
        this.playPlayerLeft(true);
        break;
      case 'trade_accepted':
        this.playTradeAccepted(true);
        break;
      case 'trade_rejected':
        this.playTradeRejected(true);
        break;
      case 'auction_completed':
        this.playAuctionCompleted(true);
        break;
      case 'champion':
        this.playChampion(true);
        break;
    }
  }
}

export const soundEngine = new AuctionSoundEngine();
