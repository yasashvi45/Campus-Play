import { useEffect, useState } from 'react';
import { X, Copy, Check, KeyRound, ShieldCheck } from 'lucide-react';
import type { AuthUserSummary } from '../shared/types.ts';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onGuestSubmit: (displayName: string) => Promise<{ user: AuthUserSummary; recoveryCode: string }>;
  onGoogleSignIn: () => Promise<void>;
  onRecoverGuest: (uid: string, recoveryCode: string) => Promise<void>;
  title?: string;
  subtitle?: string;
}

export function AuthModal({
  open,
  onClose,
  onGuestSubmit,
  onGoogleSignIn,
  onRecoverGuest,
  title = 'Enter Campus Play',
  subtitle = 'Pick a display name for instant guest access, sign in with Google, or recover an existing guest seat.',
}: AuthModalProps) {
  const [mode, setMode] = useState<'guest' | 'recover'>('guest');
  const [displayName, setDisplayName] = useState('');
  const [recoverUid, setRecoverUid] = useState('');
  const [recoverCode, setRecoverCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [issuedRecovery, setIssuedRecovery] = useState<{ uid: string; code: string; name: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || issuedRecovery) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, issuedRecovery, onClose]);

  if (!open) return null;

  const handleGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setError('Enter your display name to join auctions.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await onGuestSubmit(displayName.trim());
      setIssuedRecovery({ uid: res.user.uid, code: res.recoveryCode, name: res.user.displayName });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create guest identity.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setBusy(true);
    setError('');
    try {
      await onGoogleSignIn();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoverUid.trim() || !recoverCode.trim()) {
      setError('Enter both your Guest ID and Recovery Code.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onRecoverGuest(recoverUid.trim(), recoverCode.trim());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not recover guest account.');
    } finally {
      setBusy(false);
    }
  };

  const copyRecovery = async () => {
    if (!issuedRecovery) return;
    await navigator.clipboard.writeText(
      `Campus Play Guest Recovery\nName: ${issuedRecovery.name}\nGuest ID: ${issuedRecovery.uid}\nRecovery Code: ${issuedRecovery.code}`,
    );
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#080B16]/85 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={issuedRecovery ? undefined : onClose}
    >
      <div
        className="w-full max-w-md max-h-[90dvh] overflow-y-auto clean-scroll rounded-2xl bg-[#10172A] border border-white/12 p-5 sm:p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/10">
          <div>
            <h2 className="font-display text-3xl font-bold text-[#F5F6FA] leading-none">
              {issuedRecovery ? 'Save Your Recovery Key' : title}
            </h2>
            <p className="text-xs text-[#98A3B8] mt-1.5 leading-relaxed">
              {issuedRecovery
                ? 'Use this key to reclaim your exact wallet, slots, and team from another device or browser.'
                : subtitle}
            </p>
          </div>
          {!issuedRecovery && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close sign in dialog"
              className="p-1.5 rounded-lg text-[#98A3B8] hover:text-[#F5F6FA] hover:bg-[#1C2740] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {issuedRecovery ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl bg-[#151D32] border border-[#E6B95F]/35 p-4 space-y-2.5 text-xs">
              <div className="flex items-center gap-2 text-[#E6B95F] font-semibold">
                <ShieldCheck className="w-4 h-4" />
                <span>Unique identity assigned to {issuedRecovery.name}</span>
              </div>
              <div>
                <div className="text-[#98A3B8]">Guest ID</div>
                <div className="font-mono text-[#F5F6FA] break-all mt-0.5 select-all">{issuedRecovery.uid}</div>
              </div>
              <div>
                <div className="text-[#98A3B8]">Recovery Code</div>
                <div className="font-mono text-lg font-bold tracking-widest text-[#32D5F5] mt-0.5 select-all">
                  {issuedRecovery.code}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void copyRecovery()}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#1C2740] text-[#F5F6FA] text-sm font-medium hover:bg-[#253352] transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4 text-[#36D399]" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Copied' : 'Copy Key'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIssuedRecovery(null);
                  onClose();
                }}
                className="flex-1 px-4 py-2.5 rounded-lg bg-[#9B6DFF] text-white text-sm font-semibold hover:bg-[#8A56FF] transition-colors cursor-pointer"
              >
                Continue
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#151D32]">
              <button
                type="button"
                onClick={() => {
                  setMode('guest');
                  setError('');
                }}
                className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  mode === 'guest' ? 'bg-[#1C2740] text-[#F5F6FA]' : 'text-[#98A3B8] hover:text-[#F5F6FA]'
                }`}
              >
                New Guest
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('recover');
                  setError('');
                }}
                className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                  mode === 'recover' ? 'bg-[#1C2740] text-[#F5F6FA]' : 'text-[#98A3B8] hover:text-[#F5F6FA]'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                Recover Seat
              </button>
            </div>

            {mode === 'guest' ? (
              <form onSubmit={(e) => void handleGuest(e)} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-[#98A3B8] mb-1.5">
                    Display Name (e.g. Ravi, Rahul, Gyani, Yasashvi)
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Enter your player name"
                    maxLength={36}
                    autoFocus
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#151D32] border border-white/12 text-sm text-[#F5F6FA] placeholder-[#98A3B8]/60 focus:border-[#9B6DFF] focus:outline-none"
                  />
                  <p className="text-[11px] text-[#98A3B8] mt-1">
                    Each player receives a unique server ID so duplicate names never share a wallet.
                  </p>
                </div>

                {error && (
                  <p className="text-xs text-[#FF526A] bg-[#FF526A]/10 border border-[#FF526A]/30 rounded-lg px-3 py-2">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-lg bg-[#9B6DFF] text-white text-sm font-semibold hover:bg-[#8A56FF] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {busy ? 'Creating Identity...' : 'Continue as Guest'}
                </button>
              </form>
            ) : (
              <form onSubmit={(e) => void handleRecover(e)} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-[#98A3B8] mb-1">Guest ID</label>
                  <input
                    type="text"
                    value={recoverUid}
                    onChange={(e) => setRecoverUid(e.target.value)}
                    placeholder="guest_..."
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#151D32] border border-white/12 text-xs font-mono text-[#F5F6FA] placeholder-[#98A3B8]/60 focus:border-[#32D5F5] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#98A3B8] mb-1">Recovery Code</label>
                  <input
                    type="text"
                    value={recoverCode}
                    onChange={(e) => setRecoverCode(e.target.value.toUpperCase())}
                    placeholder="XXXX-XXXX"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#151D32] border border-white/12 text-sm font-mono tracking-widest text-[#F5F6FA] placeholder-[#98A3B8]/60 focus:border-[#32D5F5] focus:outline-none"
                  />
                </div>
                {error && (
                  <p className="text-xs text-[#FF526A] bg-[#FF526A]/10 border border-[#FF526A]/30 rounded-lg px-3 py-2">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-lg bg-[#32D5F5] text-[#080B16] text-sm font-bold hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer"
                >
                  {busy ? 'Verifying...' : 'Recover Guest Identity'}
                </button>
              </form>
            )}

            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-white/10" />
              </div>
              <div className="relative flex justify-center text-[11px]">
                <span className="px-2 bg-[#10172A] text-[#98A3B8]">or optional account</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleGoogle()}
              disabled={busy}
              className="w-full py-2.5 rounded-lg bg-[#1C2740] border border-white/12 text-[#F5F6FA] text-sm font-medium hover:bg-[#243252] transition-colors cursor-pointer"
            >
              Sign in with Google
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
