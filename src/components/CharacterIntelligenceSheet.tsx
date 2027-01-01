import { useEffect } from 'react';
import { Star, X } from 'lucide-react';
import type { CharacterRecord, DisplayUnit } from '../shared/types.ts';
import { formatAmount } from '../shared/format.ts';
import { CharacterCard3D } from './CharacterCard3D.tsx';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock.ts';

interface CharacterIntelligenceSheetProps {
  open: boolean;
  onClose: () => void;
  character: CharacterRecord | null;
  currencySymbol: string;
  displayUnit: DisplayUnit;
  currentBid?: number;
  remainingSeconds?: number;
  highestBidderName?: string | null;
  watched?: boolean;
  onToggleWatch?: (characterId: string) => void;
}

export function CharacterIntelligenceSheet({
  open,
  onClose,
  character,
  currencySymbol,
  displayUnit,
  currentBid,
  remainingSeconds,
  highestBidderName,
  watched = false,
  onToggleWatch,
}: CharacterIntelligenceSheetProps) {
  useBodyScrollLock(open);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !character) return null;

  return (
    <div className="fixed inset-0 z-[75] flex flex-col bg-[#070914]/94 backdrop-blur-md">
      {/* Live Auction Status Ribbon so user never loses context while inspecting */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-4 pt-safe pb-2.5 border-b border-white/10 bg-[#0D1324]/95">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-wider text-[#32D5F5] font-semibold">
            Character Intelligence
          </div>
          {currentBid !== undefined && (
            <div className="flex items-center gap-2 text-xs text-[#F5F6FA] truncate">
              <span className="font-mono tabular-nums font-bold text-[#E8BD64]">
                {formatAmount(currentBid, currencySymbol, displayUnit)}
              </span>
              {highestBidderName && (
                <span className="text-[#A0A9BC] truncate">· {highestBidderName}</span>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {remainingSeconds !== undefined && (
            <span
              className={`font-mono tabular-nums text-xs font-bold px-2.5 py-1 rounded-lg border ${
                remainingSeconds <= 5
                  ? 'bg-[#FF526A]/20 border-[#FF526A]/45 text-[#FF8A9B]'
                  : 'bg-[#141D32] border-white/12 text-[#32D5F5]'
              }`}
            >
              {remainingSeconds}s
            </span>
          )}
          {onToggleWatch && (
            <button
              type="button"
              onClick={() => onToggleWatch(character.id)}
              aria-label={watched ? 'Remove from watchlist' : 'Add to watchlist'}
              className={`min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                watched
                  ? 'bg-[#E8BD64]/20 border-[#E8BD64]/50 text-[#E8BD64]'
                  : 'bg-[#141D32] border-white/12 text-[#A0A9BC] hover:text-white'
              }`}
            >
              <Star className={`w-4 h-4 ${watched ? 'fill-[#E8BD64]' : ''}`} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Return to auction"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl bg-[#141D32] border border-white/12 text-[#F5F6FA] hover:bg-[#1C2844] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable full 3D-flippable card */}
      <div className="flex-1 overflow-y-auto clean-scroll px-4 py-5 flex flex-col items-center justify-start sm:justify-center">
        <CharacterCard3D
          key={character.id}
          character={character}
          currencySymbol={currencySymbol}
          displayUnit={displayUnit}
          size="stage"
          eager
        />
        <p className="text-[11px] text-[#A0A9BC] mt-3 text-center max-w-sm leading-relaxed">
          Tap the card to flip between game-assigned combat ratings and theatrical movie details.
        </p>
      </div>

      <div className="shrink-0 px-4 pb-safe pt-2 border-t border-white/10 bg-[#0D1324]/95">
        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-[#9B6DFF] to-[#7A4CE0] text-white text-sm font-semibold cursor-pointer active:scale-[0.98]"
        >
          Back to Live Auction
        </button>
      </div>
    </div>
  );
}
