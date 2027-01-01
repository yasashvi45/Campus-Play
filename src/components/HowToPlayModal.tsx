import { useEffect } from 'react';
import { X } from 'lucide-react';
import { SCORING_METHODOLOGY } from '../shared/scoring.ts';

export function HowToPlayModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#080B16]/85 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88dvh] overflow-y-auto clean-scroll rounded-2xl bg-[#10172A] border border-white/12 p-5 sm:p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/10">
          <div>
            <h2 className="font-display text-3xl font-bold text-[#F5F6FA]">How to Play</h2>
            <p className="text-xs text-[#98A3B8] mt-1">
              Build your team. Bid for legends. Claim the championship.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rules"
            className="p-1.5 rounded-lg text-[#98A3B8] hover:text-[#F5F6FA] hover:bg-[#1C2740] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 space-y-5 text-sm text-[#98A3B8] leading-relaxed">
          <section className="space-y-1.5">
            <h3 className="font-display text-xl font-bold text-[#F5F6FA]">01. Equal Purse & Slots</h3>
            <p>
              Every player joining a room receives the exact same starting purse and the exact same number of character slots (for example, ₹50 Cr and 7 slots each). The host cannot alter any individual wallet or slot count.
            </p>
          </section>

          <section className="space-y-1.5 pt-3 border-t border-white/8">
            <h3 className="font-display text-xl font-bold text-[#F5F6FA]">02. Flexible Sequential Bidding</h3>
            <p>
              Each character opens at the starting bid (default 1). Players can raise using quick buttons (+1, +2, +5, +10) or enter any custom amount strictly higher than the current bid. For example, from 10 you may bid 11, 12, 15, or jump straight to 25 as long as it fits your remaining purse.
            </p>
          </section>

          <section className="space-y-1.5 pt-3 border-t border-white/8">
            <h3 className="font-display text-xl font-bold text-[#F5F6FA]">03. Countdown & Anti-Sniping</h3>
            <p>
              Every round uses a server-authoritative countdown. Late valid bids in the final 5 seconds automatically extend the timer slightly so everyone gets a fair reaction window. When the timer reaches zero, the highest valid bidder wins the character immediately.
            </p>
          </section>

          <section className="space-y-1.5 pt-3 border-t border-white/8">
            <h3 className="font-display text-xl font-bold text-[#F5F6FA]">04. Persistent Rooms, Handover & Budget Rules</h3>
            <p>
              Multiple independent rooms run simultaneously. If a player refreshes or disconnects, rejoining restores their wallet, slots, and team without halting the auction. Hosts can appoint a co-host or transfer controls; if the host drops offline, the co-host (or earliest online player) can seamlessly take over. Budget-exhaustion policies decide whether empty slots remain open or auto-fill with eligible unsold fighters.
            </p>
          </section>

          <section className="space-y-1.5 pt-3 border-t border-white/8">
            <h3 className="font-display text-xl font-bold text-[#F5F6FA]">05. Two-Sided 3D Character Cards</h3>
            <p>
              Click or tap any character card anywhere in the platform to flip it in 3D. The front shows six separate attribute bars (Strength, Speed, Durability, Intelligence, Energy Projection, Combat Skills) with no overall score. The back reveals the full movie intelligence file.
            </p>
          </section>

          <section className="space-y-2 pt-3 border-t border-white/8">
            <h3 className="font-display text-xl font-bold text-[#E8BD64]">06. Championship Scoring Formula</h3>
            <ul className="space-y-1.5 text-xs list-disc pl-5 text-[#F5F6FA]/85">
              {SCORING_METHODOLOGY.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
        </div>

        <div className="mt-6 pt-4 border-t border-white/10 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-lg bg-[#9B6DFF] text-white text-sm font-semibold hover:bg-[#8A56FF] cursor-pointer"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
}
