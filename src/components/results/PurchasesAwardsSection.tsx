import { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  History,
  Info,
  Lightbulb,
  Search,
  ShoppingBag,
} from 'lucide-react';
import type { CharacterTier, ChampionshipResultsPayload } from '../../shared/types.ts';
import type {
  ImprovedAward,
  MissedOpportunityNote,
  PurchaseAwardCard,
} from '../../shared/championshipAnalytics.ts';
import { ENGINE_NAME } from '../../shared/movieIntelligence.ts';
import { formatAmount } from '../../shared/format.ts';

/* ==================== PAGE 5: BEST AUCTION BUYS ==================== */

interface BestBuysPageProps {
  purchaseAwards: PurchaseAwardCard[];
  lateRoundSteal: PurchaseAwardCard | null;
  improvedAwards: ImprovedAward[];
  missedOpportunities: MissedOpportunityNote[];
  bestActualPickSummary: string | null;
  dataLimitations: string[];
}

export function BestBuysPage({
  purchaseAwards,
  lateRoundSteal,
  improvedAwards,
  missedOpportunities,
  bestActualPickSummary,
  dataLimitations,
}: BestBuysPageProps) {
  const allPurchaseCards = lateRoundSteal ? [...purchaseAwards, lateRoundSteal] : purchaseAwards;

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#E8BD64] mb-1">
            valueEfficiency = Overall Rating ÷ max(0.5, Price)
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F5F6FA] flex items-center gap-2.5">
            <ShoppingBag className="w-7 h-7 text-[#E8BD64]" />
            Best Auction Buys
          </h2>
        </div>
        {bestActualPickSummary && (
          <span className="text-[11px] text-[#36D399] font-medium max-w-md sm:text-right">
            {bestActualPickSummary}
          </span>
        )}
      </div>

      {allPurchaseCards.length === 0 ? (
        <div className="rounded-2xl bg-[#0D1324] border border-white/10 p-6 text-sm text-[#A0A9BC]">
          No purchases recorded in this room yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {allPurchaseCards.map((card) => (
            <div
              key={card.id}
              className="rounded-2xl bg-[#0D1324] border border-white/10 p-4 flex flex-col gap-2"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#E8BD64] font-bold">
                  {card.title}
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/8 text-[#CBD5E1] shrink-0">
                  {card.isTeamAward ? 'TEAM' : `${card.tier}-Tier`}
                </span>
              </div>
              <div>
                <div className="font-display text-xl font-bold text-[#F5F6FA] leading-tight">
                  {card.characterName}
                </div>
                <div className="text-xs text-[#A0A9BC] mt-0.5">
                  {card.teamName} ·{' '}
                  <span className="font-mono text-[#32D5F5]">{card.priceLabel}</span>
                </div>
              </div>
              <div className="text-[11px] font-mono text-[#CBD5E1] bg-[#141D32] border border-white/8 rounded-lg px-2.5 py-1.5">
                {card.relevantAttributes}
              </div>
              <p className="text-[11px] text-[#A0A9BC] leading-snug mt-auto">
                <strong className="text-[#F5F6FA]">{card.valueAssessment}:</strong>{' '}
                {card.explanation}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Player & Team Honors */}
      {improvedAwards.length > 0 && (
        <div className="space-y-3 pt-2">
          <h3 className="font-display text-2xl font-bold text-[#F5F6FA] flex items-center gap-2">
            <Award className="w-5 h-5 text-[#32D5F5]" />
            Championship Strategy Honors
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {improvedAwards.map((aw) => (
              <div key={aw.id} className="rounded-2xl bg-[#0D1324] border border-white/10 p-4 space-y-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#32D5F5] font-semibold">
                  {aw.title}
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-display text-xl font-bold text-[#F5F6FA] truncate">
                    {aw.winnerName}
                  </span>
                  <span className="font-mono text-xs font-bold text-[#E8BD64] shrink-0">
                    {aw.valueLabel}
                  </span>
                </div>
                <div className="text-xs text-[#CBD5E1]">{aw.highlight}</div>
                <p className="text-[10px] text-[#8E9BB4] pt-1 border-t border-white/6 leading-snug">
                  Basis: {aw.basis}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Missed Opportunities from Recorded Unsold Lots */}
      {missedOpportunities.length > 0 && (
        <div className="rounded-2xl bg-[#0D1324] border border-[#FFAA52]/25 p-5 space-y-3">
          <div className="text-xs font-mono uppercase tracking-wider text-[#FFAA52] font-semibold">
            Missed Opportunities (Recorded Unsold Lots)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {missedOpportunities.map((mo) => (
              <div
                key={mo.characterId}
                className="rounded-xl bg-[#141D32] border border-white/8 px-3.5 py-2.5 text-xs"
              >
                <div className="font-semibold text-[#F5F6FA]">
                  {mo.name}{' '}
                  <span className="font-mono text-[10px] text-[#8E9BB4]">
                    ({mo.tier}-Tier · Rank #{mo.globalRank})
                  </span>
                </div>
                <div className="text-[11px] text-[#A0A9BC] mt-0.5">{mo.reason}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Honest Formula & Limitations */}
      <div className="rounded-2xl bg-[#0D1324] border border-white/10 p-4 space-y-2">
        <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#8E9BB4] font-semibold">
          <Info className="w-3.5 h-3.5 text-[#32D5F5]" />
          Formula Notes & Data Limitations
        </div>
        <ul className="space-y-1 text-[11px] text-[#A0A9BC] list-disc list-inside">
          <li>Normalized efficiency compares Overall Rating ÷ max(0.5, Purchase Price) within this room&apos;s currency scale.</li>
          {dataLimitations.map((lim) => (
            <li key={lim}>{lim}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ==================== PAGE 7: PURCHASE HISTORY & STATISTICS ==================== */

interface PurchaseHistoryPageProps {
  results: ChampionshipResultsPayload;
  intelligenceBullets: string[];
  dataLimitations: string[];
}

export function PurchaseHistoryPage({
  results,
  intelligenceBullets,
  dataLimitations,
}: PurchaseHistoryPageProps) {
  const { room, stats, purchaseHistory, methodology } = results;
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<'ALL' | CharacterTier>('ALL');
  const [teamFilter, setTeamFilter] = useState<string>('ALL');

  const teamNames = useMemo(
    () => Array.from(new Set(purchaseHistory.map((p) => p.playerName))).sort(),
    [purchaseHistory],
  );

  const filteredHistory = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchaseHistory.filter((row) => {
      if (tierFilter !== 'ALL' && row.tier !== tierFilter) return false;
      if (teamFilter !== 'ALL' && row.playerName !== teamFilter) return false;
      if (!q) return true;
      return (
        row.characterName.toLowerCase().includes(q) ||
        row.playerName.toLowerCase().includes(q)
      );
    });
  }, [purchaseHistory, search, tierFilter, teamFilter]);

  return (
    <section className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#A0A9BC] mb-1">
            {purchaseHistory.length} Recorded Transaction{purchaseHistory.length === 1 ? '' : 's'} · Transparent Scoring Methodology
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F5F6FA] flex items-center gap-2.5">
            <History className="w-7 h-7 text-[#A0A9BC]" />
            Purchase History & Stats
          </h2>
        </div>

        {purchaseHistory.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8E9BB4] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search fighter or team..."
                className="pl-8 pr-3 py-1.5 rounded-lg bg-[#0D1324] border border-white/12 text-xs text-[#F5F6FA] placeholder-[#8E9BB4] focus:border-[#32D5F5] focus:outline-none w-44"
              />
            </div>
            <select
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value as 'ALL' | CharacterTier)}
              aria-label="Filter by tier"
              className="px-2.5 py-1.5 rounded-lg bg-[#0D1324] border border-white/12 text-xs text-[#F5F6FA] focus:outline-none cursor-pointer"
            >
              <option value="ALL">All Tiers</option>
              <option value="S">S-Tier</option>
              <option value="A">A-Tier</option>
              <option value="B">B-Tier</option>
              <option value="C">C-Tier</option>
            </select>
            {teamNames.length > 1 && (
              <select
                value={teamFilter}
                onChange={(e) => setTeamFilter(e.target.value)}
                aria-label="Filter by team"
                className="px-2.5 py-1.5 rounded-lg bg-[#0D1324] border border-white/12 text-xs text-[#F5F6FA] focus:outline-none cursor-pointer max-w-[160px]"
              >
                <option value="ALL">All Teams</option>
                {teamNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
      </div>

      {/* Auction Statistics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {[
          { label: 'Total Spend', value: formatAmount(stats.totalSpent, room.currencySymbol, room.displayUnit), color: '#E8BD64' },
          { label: 'Avg Price', value: formatAmount(stats.averagePrice, room.currencySymbol, room.displayUnit), color: '#32D5F5' },
          { label: 'Highest Bid', value: formatAmount(stats.highestBid, room.currencySymbol, room.displayUnit), color: '#36D399' },
          { label: 'Total Bids', value: String(stats.totalBidsPlaced), color: '#9B6DFF' },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-xl bg-[#0D1324] border border-white/10 p-3.5 text-center">
            <div className="font-mono text-lg sm:text-xl font-bold truncate" style={{ color: kpi.color }}>
              {kpi.value}
            </div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#8E9BB4] mt-0.5">
              {kpi.label}
            </div>
          </div>
        ))}
      </div>

      {/* Transactions Table */}
      <div className="rounded-2xl bg-[#0D1324] border border-white/10 overflow-hidden">
        {filteredHistory.length === 0 ? (
          <div className="p-6 text-sm text-[#A0A9BC]">
            {purchaseHistory.length === 0
              ? 'No purchases were finalized in this room.'
              : 'No transactions match your current filter.'}
          </div>
        ) : (
          <div className="overflow-x-auto clean-scroll">
            <table className="w-full text-left border-collapse min-w-[600px]">
              <thead>
                <tr className="border-b border-white/10 text-[11px] font-semibold text-[#8E9BB4]">
                  <th className="py-3 px-4">Character</th>
                  <th className="py-3 px-3">Tier</th>
                  <th className="py-3 px-3">Won By</th>
                  <th className="py-3 px-3 text-center">Round</th>
                  <th className="py-3 px-3 text-center">Bids</th>
                  <th className="py-3 px-3">Method</th>
                  <th className="py-3 px-4 text-right">Price</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6 text-xs">
                {filteredHistory.map((row) => (
                  <tr key={row.id} className="hover:bg-[#141D32]/60 transition-colors">
                    <td className="py-2.5 px-4 font-semibold text-[#F5F6FA]">{row.characterName}</td>
                    <td className="py-2.5 px-3 font-mono text-[#CBD5E1]">{row.tier}</td>
                    <td className="py-2.5 px-3 text-[#CBD5E1]">{row.playerName}</td>
                    <td className="py-2.5 px-3 text-center font-mono text-[#A0A9BC]">
                      {row.roundNumber ? `#${row.roundNumber}` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-[#A0A9BC]">
                      {row.bidCount !== null && row.bidCount !== undefined ? row.bidCount : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-[#A0A9BC]">
                      {row.allocationType === 'auto_allocated' ? 'Auto-allocated' : 'Live auction'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-bold text-[#E8BD64]">
                      {formatAmount(row.purchasePrice, room.currencySymbol, room.displayUnit)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Auction Intelligence + Transparent Scoring Methodology */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#0D1324] border border-white/10 p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#F5F6FA] flex items-center gap-2">
            <Lightbulb className="w-4 h-4 text-[#E8BD64]" />
            Auction Intelligence Summary
          </h3>
          {intelligenceBullets.length > 0 ? (
            <ul className="space-y-2 text-xs text-[#CBD5E1] list-disc list-inside leading-relaxed">
              {intelligenceBullets.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-[#A0A9BC]">Complete auction rounds to unlock intelligence insights.</p>
          )}
        </div>

        <div className="rounded-2xl bg-[#0D1324] border border-white/10 p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#F5F6FA] flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#32D5F5]" />
            Championship Index & Tie-Breakers
          </h3>
          <ul className="space-y-2 text-xs text-[#CBD5E1] list-disc list-inside leading-relaxed">
            {methodology.map((line) => (
              <li key={line}>{line}</li>
            ))}
            <li>
              Synergy Score: 0 chars → 0, 1 char → 35, 2+ chars → 50 base +8/shared-affiliation pair (max +24) +6/distinct universe (max +18) +8 role mix bonus, capped at 100.
            </li>
            <li>
              Tie-Breaker Order: (1) Championship Index, (2) Mean Attributes, (3) Team Synergy, (4) Remaining Purse, (5) Roster Size, (6) Alphabetical order.
            </li>
          </ul>
          <div className="pt-3 border-t border-white/8 text-[11px] text-[#A0A9BC] space-y-1">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#CBB2FF] font-semibold">
              {ENGINE_NAME}
            </div>
            <p>100% local deterministic analysis — zero external AI APIs or API keys required.</p>
            {dataLimitations.map((lim) => (
              <p key={lim}>• {lim}</p>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
