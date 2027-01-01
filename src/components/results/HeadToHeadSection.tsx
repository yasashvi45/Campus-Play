import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Info, Sparkles, Swords, Trophy } from 'lucide-react';
import type {
  HeadToHeadMatchup,
  RankedTeamEntry,
  TeamAnalysisReport,
  TournamentMatrixCell,
} from '../../shared/championshipAnalytics.ts';
import { analyzeMatchup, ENGINE_NAME } from '../../shared/movieIntelligence.ts';
import { RadarChart } from '../RadarChart.tsx';

interface HeadToHeadSectionProps {
  rankings: RankedTeamEntry[];
  matchups: HeadToHeadMatchup[];
  expectedPairingCount: number;
  matrix: Map<number, Map<number, TournamentMatrixCell>>;
  teamReports: TeamAnalysisReport[];
  onSelectTeamDetail?: (playerId: number) => void;
}

const COMP_BADGE: Record<string, string> = {
  'Razor-Thin': 'bg-[#FFAA52]/16 text-[#FFAA52] border-[#FFAA52]/35',
  Competitive: 'bg-[#32D5F5]/16 text-[#32D5F5] border-[#32D5F5]/35',
  'Clear Edge': 'bg-[#9B6DFF]/18 text-[#CBB2FF] border-[#9B6DFF]/35',
  'Decisive Margin': 'bg-[#36D399]/16 text-[#36D399] border-[#36D399]/35',
};

function MatchupDetailBody({
  m,
  reportA,
  reportB,
  onSelectTeamDetail,
}: {
  m: HeadToHeadMatchup;
  reportA?: TeamAnalysisReport;
  reportB?: TeamAnalysisReport;
  onSelectTeamDetail?: (playerId: number) => void;
}) {
  const intel = useMemo(() => analyzeMatchup(m, reportA, reportB), [m, reportA, reportB]);

  return (
    <div className="space-y-5">
      {/* Movie Intelligence Headline */}
      <div className="rounded-xl bg-[#0D1324] border border-[#9B6DFF]/25 p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.14em] text-[#CBB2FF] font-semibold">
            <Sparkles className="w-3.5 h-3.5" />
            {ENGINE_NAME} · Tactical Breakdown
          </span>
          <span
            className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold ${
              COMP_BADGE[intel.competitiveness] ?? COMP_BADGE.Competitive
            }`}
          >
            {intel.competitiveness}
          </span>
        </div>
        <div className="font-display text-lg sm:text-xl font-bold text-[#F5F6FA]">
          {intel.headline}
        </div>
        <p className="text-xs text-[#CBD5E1] leading-relaxed">{intel.summary}</p>
        {intel.bestIndividualInMatchup && (
          <div className="pt-2 border-t border-white/8 text-[11px] flex flex-wrap items-center gap-x-3 gap-y-1 text-[#A0A9BC]">
            <span className="inline-flex items-center gap-1 text-[#E8BD64] font-semibold">
              <Trophy className="w-3.5 h-3.5" />
              Best Individual Fighter:
            </span>
            <span className="text-[#F5F6FA] font-semibold">{intel.bestIndividualInMatchup.name}</span>
            <span>({intel.bestIndividualInMatchup.teamName})</span>
            <span className="font-mono text-[#32D5F5]">{intel.bestIndividualInMatchup.rating} AVG</span>
            <span>· {intel.bestIndividualInMatchup.keyStat}</span>
          </div>
        )}
      </div>

      {/* Bars + Radar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
        <div className="lg:col-span-7 space-y-3">
          {m.attributes.map((attr) => {
            const aLead = attr.winner === 'A';
            const bLead = attr.winner === 'B';
            return (
              <div key={attr.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className={`font-mono font-bold ${aLead ? 'text-[#32D5F5]' : 'text-[#A0A9BC]'}`}>
                    {attr.valueA}
                  </span>
                  <span className="text-[11px] font-semibold text-[#CBD5E1]">
                    {attr.label}{' '}
                    {attr.winner === 'TIE' ? (
                      <span className="text-[#E8BD64] font-mono">(TIE)</span>
                    ) : (
                      <span className="text-[#8E9BB4] font-mono">
                        ({attr.diff > 0 ? `+${attr.diff}` : attr.diff})
                      </span>
                    )}
                  </span>
                  <span className={`font-mono font-bold ${bLead ? 'text-[#FFAA52]' : 'text-[#A0A9BC]'}`}>
                    {attr.valueB}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1 h-2">
                  <div className="bg-white/6 rounded-l-full overflow-hidden flex justify-end">
                    <div
                      className="h-full rounded-l-full transition-all"
                      style={{
                        width: `${Math.min(100, Math.max(0, attr.valueA))}%`,
                        backgroundColor: aLead ? '#32D5F5' : 'rgba(50,213,245,0.4)',
                      }}
                    />
                  </div>
                  <div className="bg-white/6 rounded-r-full overflow-hidden">
                    <div
                      className="h-full rounded-r-full transition-all"
                      style={{
                        width: `${Math.min(100, Math.max(0, attr.valueB))}%`,
                        backgroundColor: bLead ? '#FFAA52' : 'rgba(255,170,82,0.4)',
                      }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="lg:col-span-5 flex justify-center">
          <RadarChart
            size={250}
            series={[
              { label: m.teamA.displayName, color: '#32D5F5', values: m.teamA.avgAttributes },
              { label: m.teamB.displayName, color: '#FFAA52', values: m.teamB.avgAttributes },
            ]}
          />
        </div>
      </div>

      {/* Team Edge Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl bg-[#0D1324] border border-[#32D5F5]/25 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[#32D5F5]">{m.teamA.displayName}</span>
            {onSelectTeamDetail && (
              <button
                type="button"
                onClick={() => onSelectTeamDetail(m.teamA.playerId)}
                className="text-[10px] font-semibold text-[#A0A9BC] hover:text-[#32D5F5] underline cursor-pointer"
              >
                Team Report
              </button>
            )}
          </div>
          <p className="text-[#CBD5E1]">
            <span className="text-[#8E9BB4]">Strongest advantage:</span> {m.strongestAdvantageA}
          </p>
          <p className="text-[#CBD5E1]">
            <span className="text-[#8E9BB4]">Weakest area:</span> {m.biggestWeaknessA}
          </p>
          {intel.topContributorsA.length > 0 && (
            <p className="text-[#CBD5E1]">
              <span className="text-[#8E9BB4]">Top contributors:</span> {intel.topContributorsA.join(' · ')}
            </p>
          )}
          {m.keyCombosA.length > 0 && (
            <p className="text-[#CBD5E1]">
              <span className="text-[#8E9BB4]">Key combos:</span> {m.keyCombosA.join(' · ')}
            </p>
          )}
        </div>
        <div className="rounded-xl bg-[#0D1324] border border-[#FFAA52]/25 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[#FFAA52]">{m.teamB.displayName}</span>
            {onSelectTeamDetail && (
              <button
                type="button"
                onClick={() => onSelectTeamDetail(m.teamB.playerId)}
                className="text-[10px] font-semibold text-[#A0A9BC] hover:text-[#FFAA52] underline cursor-pointer"
              >
                Team Report
              </button>
            )}
          </div>
          <p className="text-[#CBD5E1]">
            <span className="text-[#8E9BB4]">Strongest advantage:</span> {m.strongestAdvantageB}
          </p>
          <p className="text-[#CBD5E1]">
            <span className="text-[#8E9BB4]">Weakest area:</span> {m.biggestWeaknessB}
          </p>
          {intel.topContributorsB.length > 0 && (
            <p className="text-[#CBD5E1]">
              <span className="text-[#8E9BB4]">Top contributors:</span> {intel.topContributorsB.join(' · ')}
            </p>
          )}
          {m.keyCombosB.length > 0 && (
            <p className="text-[#CBD5E1]">
              <span className="text-[#8E9BB4]">Key combos:</span> {m.keyCombosB.join(' · ')}
            </p>
          )}
        </div>
      </div>

      {/* Tactical Drivers / Counter Notes / Bright Spots */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl bg-[#0D1324] border border-white/10 p-3.5 space-y-1.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#36D399] font-semibold">
            Winning Drivers
          </div>
          <ul className="list-disc list-inside space-y-1 text-[#CBD5E1]">
            {intel.winningDrivers.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
          {intel.counterNotes.length > 0 && (
            <div className="pt-2 border-t border-white/6 space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#32D5F5] font-semibold">
                Pressure / Counter Notes
              </div>
              {intel.counterNotes.map((c) => (
                <p key={c} className="text-[11px] text-[#A0A9BC]">
                  • {c}
                </p>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#0D1324] border border-white/10 p-3.5 space-y-1.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#E8BD64] font-semibold">
            Bright Spots & Synergies
          </div>
          {intel.losingTeamBrightSpots.length > 0 ? (
            <ul className="list-disc list-inside space-y-1 text-[#CBD5E1]">
              {intel.losingTeamBrightSpots.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          ) : (
            <p className="text-[#A0A9BC]">No trailing-team category edge recorded in this pairing.</p>
          )}
          {intel.movieSynergies.length > 0 && (
            <div className="pt-2 border-t border-white/6 space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#CBB2FF] font-semibold">
                Movie Affiliations
              </div>
              {intel.movieSynergies.map((s) => (
                <p key={s} className="text-[11px] text-[#A0A9BC]">
                  • {s}
                </p>
              ))}
            </div>
          )}
          {intel.vulnerabilityNotes.length > 0 && (
            <div className="pt-2 border-t border-white/6 space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#FFAA52] font-semibold">
                Exploitable Gaps
              </div>
              {intel.vulnerabilityNotes.map((v) => (
                <p key={v} className="text-[11px] text-[#A0A9BC]">
                  • {v}
                </p>
              ))}
            </div>
          )}
        </div>
      </div>

      <p className="flex items-start gap-1.5 text-[11px] text-[#8E9BB4]">
        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <span>{intel.framingDisclaimer}</span>
      </p>
    </div>
  );
}

export function HeadToHeadSection({
  rankings,
  matchups,
  expectedPairingCount,
  matrix,
  teamReports,
  onSelectTeamDetail,
}: HeadToHeadSectionProps) {
  const reportById = useMemo(
    () => new Map(teamReports.map((r) => [r.team.playerId, r])),
    [teamReports],
  );
  const [compareA, setCompareA] = useState<number>(rankings[0]?.playerId ?? 0);
  const [compareB, setCompareB] = useState<number>(rankings[1]?.playerId ?? 0);
  const [expandedId, setExpandedId] = useState<string | null>(matchups[0]?.id ?? null);
  const [filterTeamId, setFilterTeamId] = useState<number | 'ALL'>('ALL');

  const selectedPair = useMemo(() => {
    if (compareA === compareB) return null;
    return (
      matchups.find(
        (m) =>
          (m.teamA.playerId === compareA && m.teamB.playerId === compareB) ||
          (m.teamA.playerId === compareB && m.teamB.playerId === compareA),
      ) ?? null
    );
  }, [matchups, compareA, compareB]);

  if (rankings.length < 2) {
    return (
      <section className="rounded-2xl bg-[#0D1324] border border-white/10 p-6">
        <div className="flex items-center gap-2.5 mb-2">
          <Swords className="w-5 h-5 text-[#32D5F5]" />
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F5F6FA]">
            One-versus-One Battles
          </h2>
        </div>
        <p className="text-sm text-[#A0A9BC]">
          At least two teams are required to generate head-to-head comparisons.
        </p>
      </section>
    );
  }

  const visibleMatchups =
    filterTeamId === 'ALL'
      ? matchups
      : matchups.filter(
          (m) => m.teamA.playerId === filterTeamId || m.teamB.playerId === filterTeamId,
        );

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#32D5F5] mb-1">
            {expectedPairingCount} Unique Pairing{expectedPairingCount === 1 ? '' : 's'} · Zero Reversed Duplicates
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F5F6FA] flex items-center gap-2.5">
            <Swords className="w-7 h-7 text-[#32D5F5]" />
            One-versus-One Battles
          </h2>
        </div>
      </div>

      {/* Interactive Compare Any Two Teams */}
      <div className="rounded-2xl bg-[#0D1324] border border-[#32D5F5]/30 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#F5F6FA]">Compare Any Two Teams</h3>
            <p className="text-[11px] text-[#A0A9BC]">
              Pick any two squads to inspect their full attribute split and tactical analysis.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={compareA}
              onChange={(e) => setCompareA(Number(e.target.value))}
              aria-label="Select first team"
              className="px-3 py-2 rounded-lg bg-[#141D32] border border-[#32D5F5]/40 text-xs font-semibold text-[#F5F6FA] focus:outline-none cursor-pointer"
            >
              {rankings.map((t) => (
                <option key={t.playerId} value={t.playerId}>
                  #{t.rank} {t.displayName}
                </option>
              ))}
            </select>
            <span className="font-mono text-xs text-[#8E9BB4]">vs</span>
            <select
              value={compareB}
              onChange={(e) => setCompareB(Number(e.target.value))}
              aria-label="Select second team"
              className="px-3 py-2 rounded-lg bg-[#141D32] border border-[#FFAA52]/40 text-xs font-semibold text-[#F5F6FA] focus:outline-none cursor-pointer"
            >
              {rankings.map((t) => (
                <option key={t.playerId} value={t.playerId}>
                  #{t.rank} {t.displayName}
                </option>
              ))}
            </select>
          </div>
        </div>

        {selectedPair ? (
          <div className="pt-3 border-t border-white/8">
            <MatchupDetailBody
              m={selectedPair}
              reportA={reportById.get(selectedPair.teamA.playerId)}
              reportB={reportById.get(selectedPair.teamB.playerId)}
              onSelectTeamDetail={onSelectTeamDetail}
            />
          </div>
        ) : (
          <p className="text-xs text-[#FFAA52]">Select two different teams to compare.</p>
        )}
      </div>

      {/* Tournament Head-to-Head Matrix Grid */}
      <div className="rounded-2xl bg-[#0D1324] border border-white/10 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#F5F6FA]">Head-to-Head Tournament Matrix</h3>
          <span className="text-[11px] text-[#A0A9BC]">
            Read row vs column · Overall W / L / D (category split underneath)
          </span>
        </div>
        <div className="overflow-x-auto clean-scroll">
          <table className="w-full text-left border-collapse min-w-[460px]">
            <thead>
              <tr className="border-b border-white/10 text-[11px] text-[#A0A9BC]">
                <th className="py-2.5 px-3 font-semibold">Team</th>
                {rankings.map((col) => (
                  <th key={col.playerId} className="py-2.5 px-2 text-center font-semibold">
                    <span className="inline-block max-w-[92px] truncate" title={col.displayName}>
                      {col.displayName}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6 text-xs">
              {rankings.map((row) => (
                <tr key={row.playerId}>
                  <td className="py-2.5 px-3 font-semibold text-[#F5F6FA] whitespace-nowrap">
                    <span
                      className="inline-block w-2 h-2 rounded-full mr-2"
                      style={{ backgroundColor: row.avatarColor }}
                    />
                    {row.displayName}
                  </td>
                  {rankings.map((col) => {
                    const cell = matrix.get(row.playerId)?.get(col.playerId);
                    if (!cell || cell.outcome === 'SELF') {
                      return (
                        <td key={col.playerId} className="py-2.5 px-2 text-center text-[#5B667E] font-mono">
                          —
                        </td>
                      );
                    }
                    const style =
                      cell.outcome === 'W'
                        ? 'bg-[#36D399]/14 text-[#36D399] border-[#36D399]/30'
                        : cell.outcome === 'L'
                          ? 'bg-[#FF526A]/12 text-[#FF8A9B] border-[#FF526A]/25'
                          : 'bg-[#E8BD64]/12 text-[#E8BD64] border-[#E8BD64]/30';
                    return (
                      <td key={col.playerId} className="py-2 px-1.5 text-center">
                        <div className={`inline-flex flex-col items-center px-2 py-1 rounded-lg border min-w-[54px] ${style}`}>
                          <span className="font-mono font-bold text-[11px]">{cell.outcome}</span>
                          <span className="font-mono text-[9px] opacity-80">{cell.categoryRecord}</span>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* All Unique Matchup Cards */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#F5F6FA]">All Unique Matchups ({visibleMatchups.length})</h3>
          {rankings.length > 2 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFilterTeamId('ALL')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                  filterTeamId === 'ALL'
                    ? 'bg-[#32D5F5]/20 text-[#32D5F5] border border-[#32D5F5]/40'
                    : 'bg-[#141D32] text-[#A0A9BC] border border-white/10 hover:text-[#F5F6FA]'
                }`}
              >
                All ({matchups.length})
              </button>
              {rankings.map((t) => (
                <button
                  key={t.playerId}
                  type="button"
                  onClick={() => setFilterTeamId(t.playerId)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer truncate max-w-[140px] ${
                    filterTeamId === t.playerId
                      ? 'bg-[#9B6DFF]/25 text-[#F5F6FA] border border-[#9B6DFF]/45'
                      : 'bg-[#141D32] text-[#A0A9BC] border border-white/10 hover:text-[#F5F6FA]'
                  }`}
                >
                  {t.displayName}
                </button>
              ))}
            </div>
          )}
        </div>

        {visibleMatchups.map((m) => {
          const isOpen = expandedId === m.id;
          const winnerLabel =
            m.overallWinner === 'DRAW'
              ? 'Matchup Draw'
              : `${m.overallWinner === 'A' ? m.teamA.displayName : m.teamB.displayName} leads (+${m.margin})`;

          return (
            <div
              key={m.id}
              className="rounded-2xl bg-[#0D1324] border border-white/10 overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setExpandedId(isOpen ? null : m.id)}
                className="w-full p-4 sm:p-5 flex flex-col gap-3 text-left hover:bg-[#11192E] transition-colors cursor-pointer"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                    <span
                      className={`font-display text-lg sm:text-xl font-bold truncate ${
                        m.overallWinner === 'A' ? 'text-[#36D399]' : 'text-[#F5F6FA]'
                      }`}
                    >
                      {m.teamA.displayName}
                    </span>
                    <span className="font-mono text-xs text-[#8E9BB4] shrink-0">vs</span>
                    <span
                      className={`font-display text-lg sm:text-xl font-bold truncate ${
                        m.overallWinner === 'B' ? 'text-[#36D399]' : 'text-[#F5F6FA]'
                      }`}
                    >
                      {m.teamB.displayName}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-[#141D32] border border-white/10 text-[#E8BD64]">
                      {winnerLabel}
                    </span>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-[#A0A9BC]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#A0A9BC]" />
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-[#A0A9BC]">
                  <span>
                    Index: <strong className="font-mono text-[#F5F6FA]">{m.teamA.championshipIndex}</strong> vs{' '}
                    <strong className="font-mono text-[#F5F6FA]">{m.teamB.championshipIndex}</strong>
                  </span>
                  <span>
                    Categories:{' '}
                    <strong className="font-mono text-[#32D5F5]">
                      {m.categoryWinsA}–{m.categoryWinsB}
                      {m.categoryTies ? ` (${m.categoryTies} tied)` : ''}
                    </strong>
                  </span>
                  <span className="text-[#CBD5E1]">{m.explanation}</span>
                </div>
              </button>

              {isOpen && (
                <div className="border-t border-white/8 p-4 sm:p-5 bg-[#0A1020]/70">
                  <MatchupDetailBody
                    m={m}
                    reportA={reportById.get(m.teamA.playerId)}
                    reportB={reportById.get(m.teamB.playerId)}
                    onSelectTeamDetail={onSelectTeamDetail}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
