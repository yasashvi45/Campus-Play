import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  LayoutGrid,
  List,
  Search,
  Sparkles,
  Trophy,
  Wallet,
  X,
} from 'lucide-react';
import type {
  CharacterCategory,
  CharacterRecord,
  CharacterTier,
  RoomStateSnapshot,
} from '../shared/types.ts';
import { formatAmount } from '../shared/format.ts';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock.ts';
import { CharacterArtwork } from './CharacterEmblem.tsx';
import { CharacterCard3D } from './CharacterCard3D.tsx';
import { PremiumSelect } from './PremiumSelect.tsx';

interface MyTeamPanelProps {
  open: boolean;
  onClose: () => void;
  snapshot: RoomStateSnapshot;
  characterMap: Map<string, CharacterRecord>;
  targetPlayerId?: number | null;
  onProposeTrade?: (characterId?: string) => void;
}

const TIER_ORDER: Record<CharacterTier, number> = { S: 0, A: 1, B: 2, C: 3 };
const TIER_COLOR: Record<CharacterTier, string> = {
  S: '#E8BD64',
  A: '#32D5F5',
  B: '#9B6DFF',
  C: '#A0A9BC',
};

export function MyTeamPanel({
  open,
  onClose,
  snapshot,
  characterMap,
  targetPlayerId,
  onProposeTrade,
}: MyTeamPanelProps) {
  useBodyScrollLock(open);

  const [viewMode, setViewMode] = useState<'grid' | 'compact'>('grid');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | CharacterCategory>('ALL');
  const [tierFilter, setTierFilter] = useState<'ALL' | CharacterTier>('ALL');
  const [sortBy, setSortBy] = useState<'price_desc' | 'price_asc' | 'tier' | 'rank'>('tier');
  const [inspectChar, setInspectChar] = useState<CharacterRecord | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (inspectChar) {
        setInspectChar(null);
      } else {
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, inspectChar, onClose]);

  const { room, players, mePlayerId } = snapshot;
  const activePlayerId = targetPlayerId ?? mePlayerId;
  const player = players.find((p) => p.id === activePlayerId) ?? null;
  const isMe = player !== null && player.id === mePlayerId;

  const rosterItems = useMemo(() => {
    if (!player) return [];
    return player.purchases
      .map((p) => {
        const char = characterMap.get(p.characterId);
        if (!char) return null;
        return {
          ...p,
          character: char,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [player, characterMap]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = rosterItems.filter((item) => {
      if (categoryFilter !== 'ALL' && item.character.category !== categoryFilter) return false;
      if (tierFilter !== 'ALL' && item.character.tier !== tierFilter) return false;
      if (!q) return true;
      return (
        item.character.name.toLowerCase().includes(q) ||
        item.character.realName.toLowerCase().includes(q) ||
        item.character.movieTitle.toLowerCase().includes(q) ||
        item.character.aliases.some((a) => a.toLowerCase().includes(q))
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'price_desc') return b.purchasePrice - a.purchasePrice;
      if (sortBy === 'price_asc') return a.purchasePrice - b.purchasePrice;
      if (sortBy === 'rank') return a.character.globalRank - b.character.globalRank;
      return (
        TIER_ORDER[a.character.tier] - TIER_ORDER[b.character.tier] ||
        a.character.globalRank - b.character.globalRank
      );
    });
  }, [rosterItems, search, categoryFilter, tierFilter, sortBy]);

  const summary = useMemo(() => {
    if (!player) return null;
    const totalPurchases = rosterItems.length;
    const highest =
      rosterItems.length > 0
        ? rosterItems.reduce((max, cur) => (cur.purchasePrice > max.purchasePrice ? cur : max))
        : null;
    const avgPrice =
      totalPurchases > 0
        ? rosterItems.reduce((sum, cur) => sum + cur.purchasePrice, 0) / totalPurchases
        : 0;
    return {
      slotsFilled: totalPurchases,
      slotsRemaining: Math.max(0, room.characterSlots - totalPurchases),
      highest,
      avgPrice,
    };
  }, [player, rosterItems, room.characterSlots]);

  if (!open || !player || !summary) return null;

  const canTrade =
    isMe &&
    room.tradingEnabled &&
    (room.status === 'LIVE' || room.status === 'PAUSED') &&
    rosterItems.length > 0 &&
    Boolean(onProposeTrade);

  return (
    <div className="fixed inset-0 z-[72] flex items-end sm:items-center justify-center sm:p-4">
      <button
        type="button"
        aria-label="Close team view"
        onClick={onClose}
        className="absolute inset-0 bg-black/75 backdrop-blur-[3px] cursor-pointer"
      />
      <div className="relative z-10 w-full sm:max-w-5xl h-[92vh] sm:h-[88vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-[#0B1020] border-t sm:border border-white/14 shadow-[0_-18px_60px_rgba(0,0,0,0.9)] animate-sheet-up overflow-hidden">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-white/10 bg-[#0D1324]">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="w-9 h-9 rounded-xl flex items-center justify-center text-sm font-bold text-[#070914] shrink-0"
              style={{ backgroundColor: player.avatarColor }}
            >
              {player.displayName.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-2xl font-bold text-[#F5F6FA] leading-none truncate">
                  {isMe ? 'My Team' : `${player.displayName}'s Team`}
                </h2>
                {player.isRemoved && (
                  <span className="px-2 py-0.5 rounded bg-[#FF526A]/20 border border-[#FF526A]/40 text-[10px] font-semibold text-[#FF8A9B]">
                    Removed
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#A0A9BC] mt-0.5 truncate">
                {room.roomName} · {room.roomCode}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canTrade && onProposeTrade && (
              <button
                type="button"
                onClick={() => onProposeTrade()}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-xl bg-[#9B6DFF]/20 border border-[#9B6DFF]/45 text-[#E5D8FF] hover:bg-[#9B6DFF]/30 text-xs font-semibold cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Trade</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to Auction"
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-xl bg-[#141D32] border border-white/12 text-xs font-semibold text-[#F5F6FA] hover:bg-[#1C2844] hover:border-[#32D5F5]/40 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#32D5F5]" />
              <span>Back</span>
            </button>
          </div>
        </div>

        {/* Team Spending & Slot Summary */}
        <div className="shrink-0 grid grid-cols-2 sm:grid-cols-4 gap-2 px-4 sm:px-6 py-3 bg-[#090E1C] border-b border-white/8">
          <div className="rounded-xl bg-[#141D32]/85 border border-white/8 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-[#A0A9BC]">
              <Wallet className="w-3 h-3 text-[#E8BD64]" />
              Purse Left
            </div>
            <div className="font-mono tabular-nums text-sm sm:text-base font-bold text-[#E8BD64] mt-0.5">
              {formatAmount(player.purseRemaining, room.currencySymbol, room.displayUnit)}
            </div>
          </div>
          <div className="rounded-xl bg-[#141D32]/85 border border-white/8 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-[#A0A9BC]">Total Spent</div>
            <div className="font-mono tabular-nums text-sm sm:text-base font-bold text-[#F5F6FA] mt-0.5">
              {formatAmount(player.totalSpent, room.currencySymbol, room.displayUnit)}
            </div>
          </div>
          <div className="rounded-xl bg-[#141D32]/85 border border-white/8 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-[#A0A9BC]">Squad Slots</div>
            <div className="font-mono tabular-nums text-sm sm:text-base font-bold text-[#32D5F5] mt-0.5">
              {summary.slotsFilled}/{room.characterSlots}
              <span className="text-[11px] font-sans font-normal text-[#A0A9BC] ml-1.5">
                ({summary.slotsRemaining} left)
              </span>
            </div>
          </div>
          <div className="rounded-xl bg-[#141D32]/85 border border-white/8 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-[#A0A9BC]">
              <Trophy className="w-3 h-3 text-[#36D399]" />
              Top Signing
            </div>
            <div className="text-xs sm:text-sm font-semibold text-[#36D399] mt-0.5 truncate">
              {summary.highest
                ? `${summary.highest.character.name} (${formatAmount(summary.highest.purchasePrice, room.currencySymbol, room.displayUnit)})`
                : 'None yet'}
            </div>
          </div>
        </div>

        {/* Search, Filter, Sort & View Controls */}
        <div className="shrink-0 flex flex-wrap items-center gap-2 px-4 sm:px-6 py-3 border-b border-white/8 bg-[#0D1324]/70">
          <div className="relative flex-1 min-w-[160px]">
            <Search className="w-3.5 h-3.5 text-[#A0A9BC] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search fighter, alias, movie..."
              className="w-full min-h-[38px] pl-8 pr-3 rounded-xl bg-[#141D32] border border-white/10 text-xs text-[#F5F6FA] placeholder-[#6E7A94] focus:border-[#32D5F5] focus:outline-none"
            />
          </div>

          <div className="w-[125px]">
            <PremiumSelect
              compact
              value={categoryFilter}
              options={[
                { value: 'ALL', label: 'All Roles' },
                { value: 'Hero', label: 'Hero' },
                { value: 'Villain', label: 'Villain' },
                { value: 'Antihero', label: 'Antihero' },
                { value: 'Combatant', label: 'Combatant' },
              ]}
              onChange={(v) => setCategoryFilter(v)}
            />
          </div>

          <div className="w-[115px]">
            <PremiumSelect
              compact
              value={tierFilter}
              options={[
                { value: 'ALL', label: 'All Tiers' },
                { value: 'S', label: 'S-Tier' },
                { value: 'A', label: 'A-Tier' },
                { value: 'B', label: 'B-Tier' },
                { value: 'C', label: 'C-Tier' },
              ]}
              onChange={(v) => setTierFilter(v)}
            />
          </div>

          <div className="w-[138px]">
            <PremiumSelect
              compact
              value={sortBy}
              options={[
                { value: 'tier', label: 'Sort: Tier' },
                { value: 'rank', label: 'Sort: Rank' },
                { value: 'price_desc', label: 'Price: High → Low' },
                { value: 'price_asc', label: 'Price: Low → High' },
              ]}
              onChange={(v) => setSortBy(v)}
            />
          </div>

          <div className="flex items-center rounded-xl bg-[#141D32] border border-white/10 p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              className={`p-2 rounded-lg transition-colors cursor-pointer ${
                viewMode === 'grid' ? 'bg-[#9B6DFF] text-white' : 'text-[#A0A9BC] hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('compact')}
              aria-label="Compact collection view"
              className={`p-2 rounded-lg transition-colors cursor-pointer ${
                viewMode === 'compact' ? 'bg-[#9B6DFF] text-white' : 'text-[#A0A9BC] hover:text-white'
              }`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Team Roster Body */}
        <div className="flex-1 overflow-y-auto clean-scroll p-4 sm:p-6 pb-safe">
          {rosterItems.length === 0 ? (
            <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center px-4">
              <Sparkles className="w-9 h-9 text-[#9B6DFF]/60 mb-3" />
              <h3 className="font-display text-2xl font-bold text-[#F5F6FA]">No Fighters Signed Yet</h3>
              <p className="text-xs text-[#A0A9BC] max-w-sm mt-1">
                {isMe
                  ? 'Win your first bid in the live arena or complete a trade to build your roster here.'
                  : `${player.displayName} has not purchased any characters in this room yet.`}
              </p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#A0A9BC]">
              No characters match your current search or filter.
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredItems.map((item) => (
                <div key={item.character.id} className="space-y-2">
                  <CharacterCard3D
                    character={item.character}
                    currencySymbol={room.currencySymbol}
                    displayUnit={room.displayUnit}
                    purchasePrice={item.purchasePrice}
                    allocationType={item.allocationType}
                    size="compact"
                  />
                  {canTrade && onProposeTrade && (
                    <button
                      type="button"
                      onClick={() => onProposeTrade(item.character.id)}
                      className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#141D32] hover:bg-[#1E2A48] border border-white/10 text-xs font-semibold text-[#CBB2FF] cursor-pointer"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                      Offer in Trade
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {filteredItems.map((item) => {
                const c = item.character;
                return (
                  <div
                    key={c.id}
                    className="flex items-center gap-3 rounded-xl bg-[#141D32]/85 border border-white/10 p-2.5 hover:border-[#32D5F5]/40 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => setInspectChar(c)}
                      className="w-14 h-16 rounded-lg overflow-hidden shrink-0 border border-white/10 cursor-pointer"
                    >
                      <CharacterArtwork character={c} compact />
                    </button>
                    <div
                      onClick={() => setInspectChar(c)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') setInspectChar(c);
                      }}
                      className="flex-1 min-w-0 cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-display text-lg font-bold text-[#F5F6FA] truncate">
                          {c.name}
                        </span>
                        <span
                          className="text-[11px] font-bold shrink-0"
                          style={{ color: TIER_COLOR[c.tier] }}
                        >
                          {c.tier}-Tier · #{c.globalRank}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#A0A9BC] truncate">
                        {c.realName}
                        {c.aliases[0] ? ` · "${c.aliases[0]}"` : ''}
                      </div>
                      <div className="text-[11px] text-[#7E8AA3] truncate">
                        {c.movieTitle} ({c.movieYear})
                      </div>
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <div className="font-mono tabular-nums text-xs sm:text-sm font-bold text-[#E8BD64]">
                        {formatAmount(item.purchasePrice, room.currencySymbol, room.displayUnit)}
                      </div>
                      {canTrade && onProposeTrade && (
                        <button
                          type="button"
                          onClick={() => onProposeTrade(c.id)}
                          className="px-2 py-1 rounded-lg bg-[#9B6DFF]/18 hover:bg-[#9B6DFF]/30 border border-[#9B6DFF]/35 text-[10px] font-semibold text-[#E5D8FF] cursor-pointer"
                        >
                          Trade
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Inspect 3D card modal from compact list */}
      {inspectChar && (
        <div
          className="fixed inset-0 z-[80] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setInspectChar(null)}
        >
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[390px]">
            <div className="flex justify-end mb-2">
              <button
                type="button"
                onClick={() => setInspectChar(null)}
                aria-label="Close card preview"
                className="p-2 rounded-xl bg-[#141D32] border border-white/15 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <CharacterCard3D
              character={inspectChar}
              currencySymbol={room.currencySymbol}
              displayUnit={room.displayUnit}
              size="stage"
              eager
            />
          </div>
        </div>
      )}
    </div>
  );
}
