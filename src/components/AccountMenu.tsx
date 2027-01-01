import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  LogOut,
  Shield,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AuthUserSummary, RoomStateSnapshot } from '../shared/types.ts';
import type { AudioPreferences } from '../lib/sound.ts';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock.ts';

interface AccountMenuProps {
  user: AuthUserSummary;
  roomState: RoomStateSnapshot | null;
  audioPrefs: AudioPreferences;
  onUpdateAudioPrefs: (partial: Partial<AudioPreferences>) => void;
  onOpenSettings?: () => void;
  onConfirmSignOut: () => Promise<void>;
}

export function AccountMenu({
  user,
  roomState,
  audioPrefs,
  onUpdateAudioPrefs,
  onOpenSettings,
  onConfirmSignOut,
}: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useBodyScrollLock(confirmOpen);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  useEffect(() => {
    if (!confirmOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !signingOut) setConfirmOpen(false);
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [confirmOpen, signingOut]);

  const inActiveAuction =
    roomState !== null &&
    (roomState.room.status === 'LIVE' || roomState.room.status === 'PAUSED');

  const roleLabel = roomState
    ? roomState.isHost
      ? 'Host'
      : roomState.isCoHost
        ? 'Co-Host'
        : roomState.mePlayerId !== null
          ? 'Player'
          : 'Spectator'
    : null;

  const initial = (user.displayName.trim()[0] || 'P').toUpperCase();

  const handleSignOutClick = () => {
    setOpen(false);
    setConfirmOpen(true);
  };

  const handleDoSignOut = async () => {
    setSigningOut(true);
    try {
      await onConfirmSignOut();
      setConfirmOpen(false);
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <>
      <div ref={containerRef} className="relative">
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-2 pl-2 pr-2.5 py-1.5 rounded-lg bg-[#141D32] border border-white/12 text-xs font-semibold text-[#F5F6FA] hover:bg-[#19243B] hover:border-white/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span className="w-6 h-6 rounded-md bg-gradient-to-br from-[#9B6DFF] to-[#32D5F5] text-white text-[11px] font-extrabold flex items-center justify-center shrink-0">
            {initial}
          </span>
          <span className="max-w-[116px] truncate">{user.displayName}</span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-[#A0A9BC] transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </button>

        {open && (
          <div
            role="menu"
            className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl bg-[#0D1324] border border-white/14 shadow-2xl shadow-black/70 overflow-hidden z-50 animate-page-in"
          >
            {/* Account Summary */}
            <div className="p-4 border-b border-white/8 bg-[#10182E]/80">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#9B6DFF] to-[#32D5F5] text-white text-sm font-extrabold flex items-center justify-center shrink-0">
                  {initial}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-[#F5F6FA] truncate">
                    {user.displayName}
                  </div>
                  <div className="text-[11px] text-[#A0A9BC] truncate mt-0.5">
                    {user.authProvider === 'google'
                      ? user.email || 'Google Account'
                      : `Guest ID: ${user.uid.slice(0, 14)}…`}
                  </div>
                </div>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider">
                <span className="px-2 py-0.5 rounded bg-white/8 text-[#CBD5E1]">
                  {user.authProvider === 'google' ? 'Verified Google' : 'Guest Session'}
                </span>
                {user.isAdmin && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E8BD64]/15 text-[#E8BD64]">
                    <Shield className="w-3 h-3" />
                    Admin
                  </span>
                )}
              </div>
            </div>

            {/* Active Room Identity */}
            {roomState && (
              <div className="px-4 py-3 border-b border-white/8 text-xs">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#8E9BB4]">
                  Current Room Identity
                </div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#F5F6FA] truncate">
                    {roomState.room.roomName}
                  </span>
                  <span className="font-mono text-[#32D5F5] shrink-0">
                    {roomState.room.roomCode}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-[#A0A9BC]">
                  Role: <span className="text-[#F5F6FA] font-medium">{roleLabel}</span>
                  {' · '}
                  Status: <span className="text-[#F5F6FA] font-medium">{roomState.room.status}</span>
                </div>
              </div>
            )}

            {/* Sound Preferences Quick Control */}
            <div className="px-4 py-3 border-b border-white/8 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#CBD5E1]">Sound Preferences</span>
                <button
                  type="button"
                  onClick={() => onUpdateAudioPrefs({ muted: !audioPrefs.muted })}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                    audioPrefs.muted
                      ? 'bg-[#FF526A]/15 border-[#FF526A]/40 text-[#FF526A]'
                      : 'bg-[#36D399]/12 border-[#36D399]/35 text-[#36D399]'
                  }`}
                >
                  {audioPrefs.muted ? (
                    <>
                      <VolumeX className="w-3.5 h-3.5" />
                      Muted
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-3.5 h-3.5" />
                      Audio On
                    </>
                  )}
                </button>
              </div>
              {!audioPrefs.muted && (
                <div className="flex items-center gap-2 text-[11px] text-[#A0A9BC]">
                  <span className="shrink-0 w-12">Volume</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={audioPrefs.auctionVolume}
                    onChange={(e) =>
                      onUpdateAudioPrefs({ auctionVolume: Number(e.target.value) })
                    }
                    className="flex-1 accent-[#32D5F5] cursor-pointer"
                  />
                  <span className="font-mono w-8 text-right text-[#F5F6FA]">
                    {Math.round(audioPrefs.auctionVolume * 100)}%
                  </span>
                </div>
              )}
            </div>

            {/* Full Settings */}
            {onOpenSettings && (
              <div className="px-2 pt-2">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onOpenSettings();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#CBD5E1] hover:text-[#F5F6FA] hover:bg-white/6 transition-colors cursor-pointer"
                >
                  <SlidersHorizontal className="w-4 h-4 text-[#32D5F5] shrink-0" />
                  Audio & Preferences
                </button>
              </div>
            )}

            {/* Sign Out */}
            <div className="p-2">
              <button
                type="button"
                role="menuitem"
                onClick={handleSignOutClick}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-semibold text-[#FF526A] hover:bg-[#FF526A]/12 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                Sign Out
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Sign Out Confirmation Dialog */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="signout-dialog-title"
          onClick={() => {
            if (!signingOut) setConfirmOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#0D1324] border border-white/15 p-5 shadow-2xl space-y-4 animate-page-in"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#FF526A]/15 border border-[#FF526A]/35 flex items-center justify-center text-[#FF526A] shrink-0">
                  <LogOut className="w-4 h-4" />
                </div>
                <h2 id="signout-dialog-title" className="font-display text-xl font-bold text-[#F5F6FA]">
                  Sign Out?
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close confirmation dialog"
                onClick={() => setConfirmOpen(false)}
                className="p-1.5 rounded-lg text-[#A0A9BC] hover:text-[#F5F6FA] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs text-[#CBD5E1] leading-relaxed">
              <p>
                Signing out will end your current authenticated session and return you to the home
                screen. Your completed auction history and purchased characters are never deleted.
              </p>
              {inActiveAuction && (
                <div className="flex items-start gap-2 rounded-xl bg-[#FFAA52]/12 border border-[#FFAA52]/35 p-3 text-[#FFAA52]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    An auction is currently active in{' '}
                    <strong className="text-[#F5F6FA]">{roomState?.room.roomCode}</strong>. The room
                    will continue running, and you can reconnect using{' '}
                    {user.authProvider === 'google'
                      ? 'your Google account.'
                      : 'your Guest ID and recovery code.'}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={signingOut}
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 rounded-lg bg-[#141D32] border border-white/12 text-xs font-semibold text-[#F5F6FA] hover:bg-[#19243B] transition-colors cursor-pointer"
              >
                Stay Signed In
              </button>
              <button
                type="button"
                disabled={signingOut}
                onClick={() => void handleDoSignOut()}
                className="px-4 py-2 rounded-lg bg-[#FF526A] text-white text-xs font-semibold hover:brightness-110 transition-all disabled:opacity-60 cursor-pointer"
              >
                {signingOut ? 'Signing Out...' : 'Confirm Sign Out'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
