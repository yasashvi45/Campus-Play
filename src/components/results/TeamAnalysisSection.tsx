import { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Brain,
  Flame,
  Gauge,
  Layers,
  Scale,
  Shield,
  Sparkles,
  Swords,
  Users,
  Zap,
} from 'lucide-react';
import type { CharacterRecord, DisplayUnit } from '../../shared/types.ts';
import type { CombatRole, TeamAnalysisReport } from '../../shared/championshipAnalytics.ts';
import { buildTeamRecommendations, ENGINE_NAME } from '../../shared/movieIntelligence.ts';
import { formatAmount } from '../../shared/format.ts';
import { CharacterArtwork } from '../CharacterEmblem.tsx';

const ROLE_ORDER: CombatRole[] = [
  'Frontline',
  'Ranged / Energy',
  'Defensive',
  'Intelligence / Tactical',
  'Support / Balanced',
];

const VERDICT_STYLE: Record<string, string> = {
  'Elite Value': 'bg-[#36D399]/18 text-[#36D399] border-[#36D399]/40',
  'Strong Buy': 'bg-[#32D5F5]/16 text-[#32D5F5] border-[#32D5F5]/35',
  'Fair Price': 'bg-white/8 text-[#CBD5E1] border-white/15',
  'Premium Pick': 'bg-[#E8BD64]/16 text-[#E8BD64] border-[#E8BD64]/35',
  'Overpay Risk': 'bg-[#FF526A]/15 text-[#FF8A9B] border-[#FF526A]/35',
  'Auto-Allocated': 'bg-[#9B6DFF]/16 text-[#CBB2FF] border-[#9B6DFF]/35',
};

/* ==================== PAGE 4: TEAM STRENGTH & WEAKNESS ==================== */

interface TeamStrengthsPageProps {
  reports: TeamAnalysisReport[];
  onSelectTeamDetail: (playerId: number) => void;
}

export function TeamStrengthsPage({ reports, onSelectTeamDetail }: TeamStrengthsPageProps) {
  const activeReports = useMemo(() => reports.filter((r) => r.team.slotsFilled > 0), [reports]);

  const leaderCards = useMemo(() => {
    if (activeReports.length === 0) return [];
    const pickMax = (
      id: string,
      label: string,
      icon: typeof Shield,
      color: string,
      score: (r: TeamAnalysisReport) => number,
      valueFmt: (r: TeamAnalysisReport) => string,
      basis: string,
    ) => {
      const winner = [...activeReports].sort((a, b) => score(b) - score(a))[0];
      return { id, label, icon, color, winner, valueLabel: valueFmt(winner), basis };
    };

    const mostBalanced = [...activeReports].sort(
      (a, b) => a.team.attributeBalanceStdDev - b.team.attributeBalanceStdDev,
    )[0];

    return [
      pickMax(
        'overall',
        'Best Overall Squad',
        Sparkles,
        '#E8BD64',
        (r) => r.team.championshipIndex,
        (r) => `${r.team.championshipIndex} Index`,
        'Highest combined Championship Index.',
      ),
      pickMax(
        'strongest',
        'Strongest Team',
        Flame,
        '#FF6B7A',
        (r) => r.team.avgAttributes.strength,
        (r) => `${r.team.avgAttributes.strength} avg STR`,
        'Highest squad-average Strength.',
      ),
      pickMax(
        'fastest',
        'Fastest Team',
        Gauge,
        '#32D5F5',
        (r) => r.team.avgAttributes.speed,
        (r) => `${r.team.avgAttributes.speed} avg SPD`,
        'Highest squad-average Speed.',
      ),
      pickMax(
        'durable',
        'Most Durable Team',
        Shield,
        '#E8BD64',
        (r) => r.team.avgAttributes.durability,
        (r) => `${r.team.avgAttributes.durability} avg DUR`,
        'Highest squad-average Durability.',
      ),
      pickMax(
        'smartest',
        'Most Intelligent Team',
        Brain,
        '#9B6DFF',
        (r) => r.team.avgAttributes.intelligence,
        (r) => `${r.team.avgAttributes.intelligence} avg INT`,
        'Highest squad-average Intelligence.',
      ),
      pickMax(
        'energy',
        'Best Energy Projection',
        Zap,
        '#36D399',
        (r) => r.team.avgAttributes.energyProjection,
        (r) => `${r.team.avgAttributes.energyProjection} avg ENG`,
        'Highest squad-average Energy Projection.',
      ),
      pickMax(
        'combat',
        'Best Combat Team',
        Swords,
        '#FFAA52',
        (r) => r.team.avgAttributes.combatSkills,
        (r) => `${r.team.avgAttributes.combatSkills} avg CMB`,
        'Highest squad-average Combat Skills.',
      ),
      {
        id: 'balanced',
        label: 'Most Balanced Squad',
        icon: Scale,
        color: '#36D399',
        winner: mostBalanced,
        valueLabel: `±${mostBalanced.team.attributeBalanceStdDev} spread`,
        basis: 'Lowest attribute standard deviation across the six stats.',
      },
    ];
  }, [activeReports]);

  return (
    <section className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#9B6DFF] mb-1">
          Category Leaders · Weakest Attributes · Vulnerability Flags
        </p>
        <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F5F6FA] flex items-center gap-2.5">
          <Shield className="w-7 h-7 text-[#9B6DFF]" />
          Team Strength & Weakness
        </h2>
      </div>

      {activeReports.length === 0 ? (
        <div className="rounded-2xl bg-[#0D1324] border border-white/10 p-6 text-sm text-[#A0A9BC]">
          No acquired rosters yet. Complete auction rounds to generate strength and weakness leaders.
        </div>
      ) : (
        <>
          {/* Category Leader Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {leaderCards.map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => onSelectTeamDetail(card.winner.team.playerId)}
                  className="text-left rounded-2xl bg-[#0D1324] border border-white/10 hover:border-white/25 p-4 space-y-2 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider font-semibold" style={{ color: card.color }}>
                      {card.label}
                    </span>
                    <Icon className="w-4 h-4 shrink-0" style={{ color: card.color }} />
                  </div>
                  <div className="font-display text-xl font-bold text-[#F5F6FA] truncate">
                    {card.winner.team.displayName}
                  </div>
                  <div className="font-mono text-xs font-bold text-[#E8BD64]">{card.valueLabel}</div>
                  <p className="text-[11px] text-[#A0A9BC] leading-snug">{card.basis}</p>
                </button>
              );
            })}
          </div>

          {/* Per-Team Strengths, Weakest Attribute & Vulnerabilities */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-[#F5F6FA]">Team Profile & Vulnerability Summary</h3>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {reports.map((rep) => (
                <div
                  key={rep.team.playerId}
                  className="rounded-2xl bg-[#0D1324] border border-white/10 p-4 sm:p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-9 h-9 rounded-xl flex items-center justify-center font-mono text-sm font-bold text-[#070914] shrink-0"
                        style={{ backgroundColor: rep.team.avatarColor }}
                      >
                        #{rep.team.rank}
                      </span>
                      <div className="min-w-0">
                        <div className="font-display text-xl font-bold text-[#F5F6FA] truncate">
                          {rep.team.displayName}
                        </div>
                        <div className="text-[11px] text-[#A0A9BC] font-mono">
                          {rep.team.championshipIndex} Index · {rep.team.slotsFilled}/{rep.team.maxSlots} fighters · {rep.chemistry.rating} chemistry
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectTeamDetail(rep.team.playerId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#141D32] border border-white/12 text-[11px] font-semibold text-[#32D5F5] hover:bg-[#32D5F5]/12 cursor-pointer shrink-0"
                    >
                      Detail
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>

                  {rep.team.slotsFilled === 0 ? (
                    <p className="text-xs text-[#A0A9BC]">No fighters acquired yet.</p>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div className="rounded-xl bg-[#0A1020] border border-[#36D399]/25 p-3 space-y-1">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#36D399] font-semibold">
                            Strongest Area
                          </div>
                          <div className="font-semibold text-[#F5F6FA]">
                            {rep.team.bestAttribute.label} ({rep.team.bestAttribute.value})
                          </div>
                          <ul className="list-disc list-inside text-[11px] text-[#A0A9BC] space-y-0.5">
                            {rep.measuredStrengths.slice(0, 2).map((s) => (
                              <li key={s}>{s}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="rounded-xl bg-[#0A1020] border border-[#FF526A]/25 p-3 space-y-1">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#FF8A9B] font-semibold">
                            Weakest Area
                          </div>
                          <div className="font-semibold text-[#F5F6FA]">
                            {rep.team.weakestAttribute.label} ({rep.team.weakestAttribute.value})
                          </div>
                          <ul className="list-disc list-inside text-[11px] text-[#A0A9BC] space-y-0.5">
                            {rep.measuredWeaknesses.slice(0, 2).map((w) => (
                              <li key={w}>{w}</li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      {rep.exploitableAreas.length > 0 && (
                        <div className="rounded-xl bg-[#1A1320]/70 border border-[#FFAA52]/30 p-3 space-y-1.5">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#FFAA52]">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Team Vulnerabilities ({rep.exploitableAreas.length})
                          </div>
                          <div className="space-y-1 text-[11px] text-[#CBD5E1]">
                            {rep.exploitableAreas.slice(0, 3).map((flag) => (
                              <div key={flag.area} className="flex items-baseline justify-between gap-2">
                                <span>
                                  <strong className="text-[#F5F6FA]">{flag.area}:</strong> {flag.evidence}
                                </span>
                                <span
                                  className={`shrink-0 text-[9px] font-mono uppercase px-1.5 py-0.5 rounded ${
                                    flag.severity === 'High'
                                      ? 'bg-[#FF526A]/18 text-[#FF8A9B]'
                                      : 'bg-[#FFAA52]/18 text-[#FFAA52]'
                                  }`}
                                >
                                  {flag.severity}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

/* ==================== PAGE 6: TEAM DETAIL REPORTS ==================== */

interface TeamDetailPageProps {
  reports: TeamAnalysisReport[];
  selectedTeamId: number | null;
  onSelectTeam: (playerId: number) => void;
  currencySymbol: string;
  displayUnit: DisplayUnit;
  onInspectCharacter: (character: CharacterRecord) => void;
}

export function TeamDetailPage({
  reports,
  selectedTeamId,
  onSelectTeam,
  currencySymbol,
  displayUnit,
  onInspectCharacter,
}: TeamDetailPageProps) {
  const rep = reports.find((r) => r.team.playerId === selectedTeamId) ?? reports[0] ?? null;
  const recommendations = useMemo(() => (rep ? buildTeamRecommendations(rep) : []), [rep]);

  const rivalComparisons = useMemo(() => {
    if (!rep) return [];
    return reports
      .filter((other) => other.team.playerId !== rep.team.playerId)
      .map((other) => {
        const diff = Number((rep.team.championshipIndex - other.team.championshipIndex).toFixed(2));
        return { other, diff };
      });
  }, [rep, reports]);

  if (!rep) {
    return (
      <section className="rounded-2xl bg-[#0D1324] border border-white/10 p-6 text-sm text-[#A0A9BC]">
        No teams available to inspect yet.
      </section>
    );
  }

  const indexParts = [
    { label: 'Mean Attributes (70%)', raw: rep.team.meanAttributeScore, contrib: Number((rep.team.meanAttributeScore * 0.7).toFixed(2)), color: '#32D5F5' },
    { label: 'Team Synergy (15%)', raw: rep.team.synergyScore, contrib: Number((rep.team.synergyScore * 0.15).toFixed(2)), color: '#9B6DFF' },
    { label: 'Slot Completion (10%)', raw: rep.team.slotCompletionScore, contrib: Number((rep.team.slotCompletionScore * 0.1).toFixed(2)), color: '#36D399' },
    { label: 'Purse Efficiency (5%)', raw: rep.team.purseEfficiencyScore, contrib: Number((rep.team.purseEfficiencyScore * 0.05).toFixed(2)), color: '#E8BD64' },
  ];

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#36D399] mb-1">
            Full Squad · Movie Intelligence Dossiers · Strategy Notes
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F5F6FA] flex items-center gap-2.5">
            <Users className="w-7 h-7 text-[#36D399]" />
            Team Detail Report
          </h2>
        </div>
        <select
          value={rep.team.playerId}
          onChange={(e) => onSelectTeam(Number(e.target.value))}
          aria-label="Choose team report"
          className="px-3.5 py-2 rounded-xl bg-[#0D1324] border border-white/15 text-xs font-semibold text-[#F5F6FA] focus:border-[#32D5F5] focus:outline-none cursor-pointer"
        >
          {reports.map((r) => (
            <option key={r.team.playerId} value={r.team.playerId}>
              #{r.team.rank} {r.team.displayName} ({r.team.championshipIndex} pts)
            </option>
          ))}
        </select>
      </div>

      {/* Team Hero Summary */}
      <div className="rounded-2xl bg-gradient-to-br from-[#0D1324] to-[#141D32] border border-white/12 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <span
              className="w-12 h-12 rounded-2xl flex items-center justify-center font-mono text-lg font-extrabold text-[#070914] shrink-0"
              style={{ backgroundColor: rep.team.avatarColor }}
            >
              #{rep.team.rank}
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-3xl font-bold text-[#F5F6FA] truncate">
                {rep.team.displayName}
              </h3>
              <p className="text-xs text-[#A0A9BC] mt-0.5">{rep.team.rankingExplanation}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 shrink-0 font-mono text-center">
            <div className="rounded-xl bg-[#070914]/70 border border-[#E8BD64]/35 px-3 py-2">
              <div className="text-lg font-extrabold text-[#E8BD64]">{rep.team.championshipIndex}</div>
              <div className="text-[9px] text-[#8E9BB4]">INDEX</div>
            </div>
            <div className="rounded-xl bg-[#070914]/70 border border-white/10 px-3 py-2">
              <div className="text-lg font-bold text-[#F5F6FA]">
                {rep.team.slotsFilled}/{rep.team.maxSlots}
              </div>
              <div className="text-[9px] text-[#8E9BB4]">SLOTS</div>
            </div>
            <div className="rounded-xl bg-[#070914]/70 border border-white/10 px-3 py-2">
              <div className="text-sm font-bold text-[#32D5F5] mt-0.5">
                {formatAmount(rep.team.totalSpent, currencySymbol, displayUnit)}
              </div>
              <div className="text-[9px] text-[#8E9BB4]">SPENT</div>
            </div>
            <div className="rounded-xl bg-[#070914]/70 border border-white/10 px-3 py-2">
              <div className="text-sm font-bold text-[#36D399] mt-0.5">
                {formatAmount(rep.team.purseRemaining, currencySymbol, displayUnit)}
              </div>
              <div className="text-[9px] text-[#8E9BB4]">REMAINING</div>
            </div>
          </div>
        </div>

        {/* Exact Championship Index Contribution Breakdown */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-4 border-t border-white/8">
          {indexParts.map((part) => (
            <div key={part.label} className="rounded-xl bg-[#070914]/60 border border-white/8 p-3">
              <div className="text-[10px] font-mono text-[#8E9BB4]">{part.label}</div>
              <div className="flex items-baseline justify-between gap-2 mt-1">
                <span className="font-mono text-sm font-bold" style={{ color: part.color }}>
                  {part.raw}
                </span>
                <span className="font-mono text-[11px] text-[#CBD5E1]">+{part.contrib} pts</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Role Composition + Budget Efficiency + Chemistry */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
        <div className="rounded-2xl bg-[#0D1324] border border-white/10 p-4 space-y-3">
          <div className="flex items-center gap-1.5 font-bold text-[#F5F6FA]">
            <Layers className="w-4 h-4 text-[#32D5F5]" />
            Role Composition
          </div>
          <div className="grid grid-cols-2 gap-2">
            {ROLE_ORDER.map((role) => (
              <div key={role} className="rounded-lg bg-[#141D32] border border-white/8 px-2.5 py-2 flex items-center justify-between gap-2">
                <span className="text-[11px] text-[#CBD5E1] truncate">{role}</span>
                <span className="font-mono font-bold text-[#F5F6FA]">{rep.composition[role]}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl bg-[#0D1324] border border-white/10 p-4 space-y-2.5">
          <div className="font-bold text-[#F5F6FA]">Budget & Efficiency</div>
          <div className="grid grid-cols-2 gap-2 font-mono">
            <div className="rounded-lg bg-[#141D32] p-2.5">
              <div className="text-[9px] text-[#8E9BB4]">AVG COST</div>
              <div className="text-xs font-bold text-[#F5F6FA]">
                {formatAmount(rep.team.avgPricePaid, currencySymbol, displayUnit)}
              </div>
            </div>
            <div className="rounded-lg bg-[#141D32] p-2.5">
              <div className="text-[9px] text-[#8E9BB4]">AVG RATING</div>
              <div className="text-xs font-bold text-[#32D5F5]">{rep.team.avgRating}</div>
            </div>
            <div className="rounded-lg bg-[#141D32] p-2.5">
              <div className="text-[9px] text-[#8E9BB4]">UTILIZATION</div>
              <div className="text-xs font-bold text-[#E8BD64]">{rep.team.purseUtilizationPct}%</div>
            </div>
            <div className="rounded-lg bg-[#141D32] p-2.5">
              <div className="text-[9px] text-[#8E9BB4]">RATING / UNIT</div>
              <div className="text-xs font-bold text-[#36D399]">{rep.team.efficiencyRatio}</div>
            </div>
          </div>
          <p className="text-[11px] text-[#A0A9BC]">
            Strategy Score: <strong className="font-mono text-[#F5F6FA]">{rep.team.strategyScore}/100</strong> · Balance: {rep.team.balanceLabel} (±{rep.team.attributeBalanceStdDev})
          </p>
        </div>

        <div className="rounded-2xl bg-[#0D1324] border border-[#E8BD64]/25 p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-bold text-[#E8BD64]">
              <Sparkles className="w-4 h-4" />
              Movie Synergy ({rep.chemistry.rating})
            </span>
          </div>
          <p className="text-[11px] text-[#CBD5E1] leading-relaxed">{rep.chemistry.narrative}</p>
          {rep.chemistry.sharedGroups.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {rep.chemistry.sharedGroups.map((g) => (
                <span
                  key={g.affiliation}
                  className="px-2 py-0.5 rounded bg-[#E8BD64]/12 border border-[#E8BD64]/30 text-[10px] text-[#E8BD64]"
                >
                  {g.affiliation} ({g.count})
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Strengths / Weaknesses / Strategic Recommendations */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
        <div className="rounded-2xl bg-[#0D1324] border border-[#36D399]/25 p-4 space-y-2">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#36D399] font-semibold">
            Measured Strengths
          </div>
          <ul className="list-disc list-inside space-y-1 text-[#CBD5E1]">
            {rep.measuredStrengths.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl bg-[#0D1324] border border-[#FF526A]/25 p-4 space-y-2">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#FF8A9B] font-semibold">
            Measured Weaknesses
          </div>
          <ul className="list-disc list-inside space-y-1 text-[#CBD5E1]">
            {rep.measuredWeaknesses.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl bg-[#0D1324] border border-[#9B6DFF]/30 p-4 space-y-2">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#CBB2FF] font-semibold">
            Strategic Recommendations
          </div>
          <ul className="list-disc list-inside space-y-1 text-[#CBD5E1]">
            {recommendations.map((rec) => (
              <li key={rec}>{rec}</li>
            ))}
          </ul>
        </div>
      </div>

      {/* Full Squad with Movie Intelligence Dossier Launchers */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#F5F6FA]">
            Full Squad ({rep.members.length} Fighter{rep.members.length === 1 ? '' : 's'})
          </h3>
          <span className="text-[11px] text-[#A0A9BC]">
            Powered locally by {ENGINE_NAME}
          </span>
        </div>

        {rep.members.length === 0 ? (
          <div className="rounded-2xl bg-[#0D1324] border border-white/10 p-6 text-sm text-[#A0A9BC]">
            No characters acquired by this team.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {rep.members.map((m) => (
              <div
                key={m.character.id}
                className="rounded-2xl bg-[#0D1324] border border-white/10 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 border border-white/10 bg-[#141D32]">
                      <CharacterArtwork character={m.character} compact />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-sm text-[#F5F6FA] truncate">
                          {m.character.name}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/8 text-[#CBD5E1]">
                          {m.character.tier}-Tier
                        </span>
                      </div>
                      <div className="text-[11px] text-[#A0A9BC] truncate mt-0.5">
                        {m.character.actor} · {m.character.movieTitle} ({m.character.movieYear})
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#141D32] text-[#CBD5E1]">
                          {m.mainRole}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                            VERDICT_STYLE[m.valueVerdict] ?? VERDICT_STYLE['Fair Price']
                          }`}
                        >
                          {m.valueVerdict}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 font-mono">
                    <div className="text-xs font-bold text-[#E8BD64]">
                      {formatAmount(m.purchasePrice, currencySymbol, displayUnit)}
                    </div>
                    <div className="text-[10px] text-[#32D5F5]">{m.overallRating} AVG</div>
                  </div>
                </div>

                <div className="grid grid-cols-6 gap-1.5 text-center font-mono">
                  {[
                    ['STR', m.character.strength],
                    ['SPD', m.character.speed],
                    ['DUR', m.character.durability],
                    ['INT', m.character.intelligence],
                    ['ENG', m.character.energyProjection],
                    ['CMB', m.character.combatSkills],
                  ].map(([lbl, val]) => (
                    <div key={String(lbl)} className="rounded-lg bg-[#141D32] border border-white/6 py-1">
                      <div className="text-[8px] text-[#8E9BB4]">{lbl}</div>
                      <div className="text-[11px] font-bold text-[#F5F6FA]">{val}</div>
                    </div>
                  ))}
                </div>

                <p className="text-[11px] text-[#A0A9BC]">{m.whyHelpsTeam}</p>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/6">
                  <span className="text-[10px] font-mono text-[#8E9BB4]">
                    {m.valueEfficiency} rating/unit{m.roundNumber ? ` · Round #${m.roundNumber}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => onInspectCharacter(m.character)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#19243B] border border-[#9B6DFF]/35 text-[11px] font-semibold text-[#CBB2FF] hover:bg-[#9B6DFF] hover:text-white transition-colors cursor-pointer"
                  >
                    Open 14-Point Dossier
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Rival Comparisons */}
      {rivalComparisons.length > 0 && (
        <div className="rounded-2xl bg-[#0D1324] border border-white/10 p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#F5F6FA]">Rival Comparisons</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            {rivalComparisons.map(({ other, diff }) => (
              <button
                key={other.team.playerId}
                type="button"
                onClick={() => onSelectTeam(other.team.playerId)}
                className="text-left rounded-xl bg-[#141D32] border border-white/8 hover:border-white/20 p-3 flex items-center justify-between gap-2 cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-[#F5F6FA] truncate">
                    #{other.team.rank} {other.team.displayName}
                  </div>
                  <div className="text-[10px] text-[#A0A9BC] font-mono">
                    {other.team.championshipIndex} pts vs {rep.team.championshipIndex} pts
                  </div>
                </div>
                <span
                  className={`font-mono text-xs font-bold shrink-0 ${
                    diff > 0 ? 'text-[#36D399]' : diff < 0 ? 'text-[#FF8A9B]' : 'text-[#E8BD64]'
                  }`}
                >
                  {diff > 0 ? `+${diff}` : diff === 0 ? 'EVEN' : diff}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
