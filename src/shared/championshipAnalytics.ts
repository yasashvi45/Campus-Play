import type {
  CharacterRecord,
  CharacterTier,
  ChampionshipResultsPayload,
  TeamScoreBreakdown,
} from './types.ts';
import { formatAmount, roundMoney } from './format.ts';

export type AttrKey =
  | 'strength'
  | 'speed'
  | 'durability'
  | 'intelligence'
  | 'energyProjection'
  | 'combatSkills';

export const ATTR_META: Array<{ key: AttrKey; label: string; short: string; color: string }> = [
  { key: 'strength', label: 'Strength', short: 'STR', color: '#FF6B7A' },
  { key: 'speed', label: 'Speed', short: 'SPD', color: '#32D5F5' },
  { key: 'durability', label: 'Durability', short: 'DUR', color: '#E8BD64' },
  { key: 'intelligence', label: 'Intelligence', short: 'INT', color: '#9B6DFF' },
  { key: 'energyProjection', label: 'Energy Projection', short: 'ENG', color: '#36D399' },
  { key: 'combatSkills', label: 'Combat Skills', short: 'CMB', color: '#FFAA52' },
];

export type CombatRole =
  | 'Frontline'
  | 'Ranged / Energy'
  | 'Defensive'
  | 'Intelligence / Tactical'
  | 'Support / Balanced';

export interface RankedTeamEntry extends TeamScoreBreakdown {
  avgRating: number;
  bestAttribute: { key: AttrKey; label: string; short: string; value: number };
  weakestAttribute: { key: AttrKey; label: string; short: string; value: number };
  balanceLabel: string;
  purseUtilizationPct: number;
  avgPricePaid: number;
  efficiencyRatio: number; // meanAttr / max(1, avgPricePaid)
  strategyScore: number; // 0..100 composite of fill rate, balance, value efficiency, reserve discipline
  rankingExplanation: string;
  tiedWithPrevious: boolean;
  tieBreakerNote: string | null;
}

export interface HeadToHeadAttributeDiff {
  key: AttrKey;
  label: string;
  short: string;
  valueA: number;
  valueB: number;
  diff: number; // A - B
  winner: 'A' | 'B' | 'TIE';
}

export interface HeadToHeadMatchup {
  id: string;
  teamA: RankedTeamEntry;
  teamB: RankedTeamEntry;
  attributes: HeadToHeadAttributeDiff[];
  categoryWinsA: number;
  categoryWinsB: number;
  categoryTies: number;
  overallWinner: 'A' | 'B' | 'DRAW';
  margin: number;
  strongestAdvantageA: string;
  strongestAdvantageB: string;
  biggestWeaknessA: string;
  biggestWeaknessB: string;
  keyCombosA: string[];
  keyCombosB: string[];
  explanation: string;
}

export interface TournamentMatrixCell {
  outcome: 'W' | 'L' | 'D' | 'SELF';
  scoreA: number;
  scoreB: number;
  categoryRecord: string;
}

export interface TeamChemistryNote {
  sharedGroups: Array<{ affiliation: string; members: string[]; count: number }>;
  distinctUniverses: string[];
  roleMix: string[];
  narrative: string;
  rating: 'Exceptional' | 'Strong' | 'Balanced' | 'Mixed' | 'Insufficient Data';
}

export interface TeamWeaknessFlag {
  severity: 'High' | 'Moderate' | 'Low';
  area: string;
  evidence: string;
  exploitableNote: string;
}

export interface MemberAnalysis {
  character: CharacterRecord;
  purchasePrice: number;
  allocationType: 'auction' | 'auto_allocated';
  purchasedAt: string;
  roundNumber: number | null;
  bidCount: number | null;
  overallRating: number;
  valueEfficiency: number;
  bestQuality: { label: string; value: number };
  weakestQuality: { label: string; value: number };
  mainRole: CombatRole;
  whyHelpsTeam: string;
  valueVerdict: 'Elite Value' | 'Strong Buy' | 'Fair Price' | 'Premium Pick' | 'Overpay Risk' | 'Auto-Allocated';
  valueVerdictNote: string;
}

export interface TeamAnalysisReport {
  team: RankedTeamEntry;
  measuredStrengths: string[];
  measuredWeaknesses: string[];
  qualitativeObservations: string[];
  strongestCharacter: MemberAnalysis | null;
  mostImportantPurchase: MemberAnalysis | null;
  bestCombo: { names: [string, string]; reason: string } | null;
  mostValuableRole: CombatRole | null;
  composition: Record<CombatRole, number>;
  exploitableAreas: TeamWeaknessFlag[];
  chemistry: TeamChemistryNote;
  members: MemberAnalysis[];
}

export interface PurchaseAwardCard {
  id: string;
  title: string;
  characterName: string;
  characterId: string;
  tier: CharacterTier;
  teamName: string;
  price: number | null;
  priceLabel: string;
  rating: number | null;
  relevantAttributes: string;
  valueAssessment: string;
  explanation: string;
  isTeamAward?: boolean;
}

export interface ImprovedAward {
  id: string;
  title: string;
  winnerName: string;
  winnerPlayerId: number;
  highlight: string;
  valueLabel: string;
  basis: string;
}

export interface MissedOpportunityNote {
  characterId: string;
  name: string;
  tier: CharacterTier;
  globalRank: number;
  startingPrice: number;
  roundNumber: number | null;
  movieTitle: string;
  reason: string;
}

export interface ChampionshipAnalytics {
  rankings: RankedTeamEntry[];
  hasTies: boolean;
  matchups: HeadToHeadMatchup[];
  expectedPairingCount: number;
  matrix: Map<number, Map<number, TournamentMatrixCell>>;
  teamReports: TeamAnalysisReport[];
  purchaseAwards: PurchaseAwardCard[];
  lateRoundSteal: PurchaseAwardCard | null;
  improvedAwards: ImprovedAward[];
  intelligenceBullets: string[];
  missedOpportunities: MissedOpportunityNote[];
  dataLimitations: string[];
  bestActualPickSummary: string | null;
  shareableSummary: string;
}

export function charOverallRating(c: CharacterRecord): number {
  return roundMoney(
    (c.strength + c.speed + c.durability + c.intelligence + c.energyProjection + c.combatSkills) / 6,
  );
}

export function charAttrStdDev(c: CharacterRecord): number {
  const vals = [c.strength, c.speed, c.durability, c.intelligence, c.energyProjection, c.combatSkills];
  const mean = vals.reduce((a, b) => a + b, 0) / 6;
  const variance = vals.reduce((acc, v) => acc + (v - mean) ** 2, 0) / 6;
  return Math.sqrt(variance);
}

export function valueEfficiencyScore(overallRating: number, price: number): number {
  return roundMoney(overallRating / Math.max(0.5, price));
}

export function classifyCombatRole(c: CharacterRecord): CombatRole {
  const pairs: Array<{ role: CombatRole; score: number }> = [
    { role: 'Frontline', score: c.strength * 0.55 + c.combatSkills * 0.45 },
    { role: 'Ranged / Energy', score: c.energyProjection * 0.8 + c.speed * 0.2 },
    { role: 'Defensive', score: c.durability * 0.7 + c.strength * 0.3 },
    { role: 'Intelligence / Tactical', score: c.intelligence * 0.85 + c.combatSkills * 0.15 },
  ];
  pairs.sort((a, b) => b.score - a.score);
  const spread = charAttrStdDev(c);
  if (spread <= 8.5) return 'Support / Balanced';
  return pairs[0].role;
}

function getBestAndWeakestAttr(values: Record<AttrKey, number>) {
  const list = ATTR_META.map((m) => ({
    key: m.key,
    label: m.label,
    short: m.short,
    value: roundMoney(values[m.key] ?? 0),
  }));
  list.sort((a, b) => b.value - a.value);
  return { best: list[0], weakest: list[list.length - 1] };
}

function findSharedAffiliations(roster: Array<{ character: CharacterRecord }>) {
  const byAff = new Map<string, string[]>();
  for (const m of roster) {
    const aff = (m.character.teamAffiliation || '').trim();
    if (!aff || aff.toLowerCase() === 'solo' || aff.toLowerCase() === 'independent') continue;
    const list = byAff.get(aff) ?? [];
    list.push(m.character.name);
    byAff.set(aff, list);
  }
  return Array.from(byAff.entries())
    .filter(([, names]) => names.length >= 2)
    .map(([affiliation, members]) => ({ affiliation, members, count: members.length }))
    .sort((a, b) => b.count - a.count);
}

function buildComboSummary(roster: Array<{ character: CharacterRecord }>): string[] {
  const groups = findSharedAffiliations(roster);
  return groups.slice(0, 2).map((g) => `${g.affiliation} (${g.members.slice(0, 3).join(' + ')})`);
}

function balanceDescriptor(stdDev: number, count: number): string {
  if (count === 0) return 'No roster';
  if (count === 1) return 'Single fighter';
  if (stdDev <= 6) return 'Very balanced';
  if (stdDev <= 11) return 'Balanced';
  if (stdDev <= 16) return 'Specialist tilt';
  return 'Skewed';
}

function sortByRankWithTieBreaker(teams: TeamScoreBreakdown[]): TeamScoreBreakdown[] {
  return [...teams].sort((a, b) => {
    if (b.championshipIndex !== a.championshipIndex) return b.championshipIndex - a.championshipIndex;
    if (b.meanAttributeScore !== a.meanAttributeScore) return b.meanAttributeScore - a.meanAttributeScore;
    if (b.synergyScore !== a.synergyScore) return b.synergyScore - a.synergyScore;
    if (b.purseRemaining !== a.purseRemaining) return b.purseRemaining - a.purseRemaining;
    if (b.slotsFilled !== a.slotsFilled) return b.slotsFilled - a.slotsFilled;
    return a.displayName.localeCompare(b.displayName);
  });
}

export function buildChampionshipAnalytics(
  results: ChampionshipResultsPayload,
): ChampionshipAnalytics {
  const { room, leaderboard, stats, purchaseHistory } = results;
  const currency = room.currencySymbol;
  const unit = room.displayUnit;
  const purse = Math.max(0.01, room.startingPurse || 1);

  // Map purchase metadata by `${playerName}::${characterId}` for real round/bid lookup
  const metaByCharId = new Map<string, (typeof purchaseHistory)[number]>();
  for (const ph of purchaseHistory) {
    metaByCharId.set(ph.characterId, ph);
  }

  // Gather all real purchases strictly from this room's teams
  const allPurchases: Array<{
    team: TeamScoreBreakdown;
    character: CharacterRecord;
    price: number;
    allocationType: 'auction' | 'auto_allocated';
    purchasedAt: string;
    roundNumber: number | null;
    startingPrice: number | null;
    bidCount: number | null;
    rating: number;
    valueEff: number;
    stdDev: number;
  }> = [];

  for (const team of leaderboard) {
    for (const r of team.roster) {
      const meta = metaByCharId.get(r.character.id);
      const rating = charOverallRating(r.character);
      allPurchases.push({
        team,
        character: r.character,
        price: r.purchasePrice,
        allocationType: r.allocationType,
        purchasedAt: r.purchasedAt,
        roundNumber: meta?.roundNumber ?? null,
        startingPrice: meta?.startingPrice ?? null,
        bidCount: meta?.bidCount ?? null,
        rating,
        valueEff: valueEfficiencyScore(rating, r.purchasePrice),
        stdDev: charAttrStdDev(r.character),
      });
    }
  }

  const medianEfficiency = (() => {
    const effs = allPurchases.map((p) => p.valueEff).sort((a, b) => a - b);
    if (effs.length === 0) return 0;
    const mid = Math.floor(effs.length / 2);
    return effs.length % 2 === 0 ? (effs[mid - 1] + effs[mid]) / 2 : effs[mid];
  })();

  const medianRating = (() => {
    const rats = allPurchases.map((p) => p.rating).sort((a, b) => a - b);
    if (rats.length === 0) return 0;
    const mid = Math.floor(rats.length / 2);
    return rats.length % 2 === 0 ? (rats[mid - 1] + rats[mid]) / 2 : rats[mid];
  })();

  const maxEfficiency = allPurchases.reduce((m, p) => Math.max(m, p.valueEff), 0.01);

  // ==================== PHASE 3: COMPLETE TEAM RANKINGS ====================
  const sortedTeams = sortByRankWithTieBreaker(leaderboard);
  const rankings: RankedTeamEntry[] = sortedTeams.map((t, idx) => {
    const { best, weakest } = getBestAndWeakestAttr(t.avgAttributes);
    const utilization = Math.min(100, roundMoney((t.totalSpent / purse) * 100));
    const avgPaid = t.slotsFilled > 0 ? roundMoney(t.totalSpent / t.slotsFilled) : 0;
    const effRatio = t.slotsFilled > 0 ? roundMoney(t.meanAttributeScore / Math.max(0.5, avgPaid)) : 0;
    const teamEffNorm =
      t.slotsFilled > 0
        ? Math.min(
            100,
            Math.round(
              ((t.roster.reduce((acc, m) => acc + valueEfficiencyScore(charOverallRating(m.character), m.purchasePrice), 0) /
                t.slotsFilled) /
                maxEfficiency) *
                100,
            ),
          )
        : 0;
    const fillPct = t.maxSlots > 0 ? Math.min(100, (t.slotsFilled / t.maxSlots) * 100) : 0;
    const balanceNorm = t.slotsFilled > 0 ? Math.max(0, Math.min(100, 100 - t.attributeBalanceStdDev * 3.2)) : 0;
    const strategyScore =
      t.slotsFilled === 0
        ? 0
        : Math.round(fillPct * 0.3 + teamEffNorm * 0.35 + balanceNorm * 0.2 + t.purseEfficiencyScore * 0.15);

    const prev = idx > 0 ? sortedTeams[idx - 1] : null;
    const tiedScore = prev !== null && prev.championshipIndex === t.championshipIndex;
    let tieBreakerNote: string | null = null;
    if (tiedScore && prev) {
      if (prev.meanAttributeScore !== t.meanAttributeScore) {
        tieBreakerNote = `Tied on Index (${t.championshipIndex}); ordered by Mean Attributes (${prev.meanAttributeScore} vs ${t.meanAttributeScore}).`;
      } else if (prev.synergyScore !== t.synergyScore) {
        tieBreakerNote = `Tied on Index & Attributes; ordered by Team Synergy (${prev.synergyScore} vs ${t.synergyScore}).`;
      } else if (prev.purseRemaining !== t.purseRemaining) {
        tieBreakerNote = `Tied on Index, Attributes & Synergy; ordered by Purse Remaining.`;
      } else if (prev.slotsFilled !== t.slotsFilled) {
        tieBreakerNote = `Tied on primary metrics; ordered by Roster Size (${prev.slotsFilled} vs ${t.slotsFilled}).`;
      } else {
        tieBreakerNote = `Exact tie across all scoring metrics (ordered alphabetically).`;
      }
    }

    const explanation =
      t.slotsFilled === 0
        ? 'No characters acquired in this room yet.'
        : idx === 0
          ? `Leads with ${t.meanAttributeScore} avg attributes, ${t.synergyScore} synergy, and ${t.slotsFilled}/${t.maxSlots} slots filled. Strongest edge: ${best.label} (${best.value}).`
          : `Placed #${idx + 1} (${roundMoney(sortedTeams[0].championshipIndex - t.championshipIndex)} pts behind leader). Edge in ${best.label} (${best.value}); softest area is ${weakest.label} (${weakest.value}).`;

    return {
      ...t,
      rank: idx + 1,
      avgRating: t.meanAttributeScore,
      bestAttribute: best,
      weakestAttribute: weakest,
      balanceLabel: balanceDescriptor(t.attributeBalanceStdDev, t.slotsFilled),
      purseUtilizationPct: utilization,
      avgPricePaid: avgPaid,
      efficiencyRatio: effRatio,
      strategyScore,
      rankingExplanation: explanation,
      tiedWithPrevious: tiedScore,
      tieBreakerNote,
    };
  });

  const hasTies = rankings.some((r) => r.tiedWithPrevious);

  // ==================== PHASE 2: UNIQUE 1v1 BATTLES & MATRIX ====================
  const expectedPairingCount = (rankings.length * (rankings.length - 1)) / 2;
  const matchups: HeadToHeadMatchup[] = [];
  const matrix = new Map<number, Map<number, TournamentMatrixCell>>();

  for (const r of rankings) {
    const row = new Map<number, TournamentMatrixCell>();
    row.set(r.playerId, {
      outcome: 'SELF',
      scoreA: r.championshipIndex,
      scoreB: r.championshipIndex,
      categoryRecord: '—',
    });
    matrix.set(r.playerId, row);
  }

  for (let i = 0; i < rankings.length; i++) {
    for (let j = i + 1; j < rankings.length; j++) {
      const a = rankings[i];
      const b = rankings[j];
      let winsA = 0;
      let winsB = 0;
      let ties = 0;

      const attributes: HeadToHeadAttributeDiff[] = ATTR_META.map((m) => {
        const valA = roundMoney(a.avgAttributes[m.key]);
        const valB = roundMoney(b.avgAttributes[m.key]);
        const diff = roundMoney(valA - valB);
        let winner: 'A' | 'B' | 'TIE' = 'TIE';
        if (diff > 0.01) {
          winsA++;
          winner = 'A';
        } else if (diff < -0.01) {
          winsB++;
          winner = 'B';
        } else {
          ties++;
        }
        return { key: m.key, label: m.label, short: m.short, valueA: valA, valueB: valB, diff, winner };
      });

      const byDiffDesc = [...attributes].sort((x, y) => y.diff - x.diff);
      const topA = byDiffDesc[0];
      const topB = byDiffDesc[byDiffDesc.length - 1];

      const overallWinner: 'A' | 'B' | 'DRAW' =
        a.championshipIndex > b.championshipIndex
          ? 'A'
          : b.championshipIndex > a.championshipIndex
            ? 'B'
            : 'DRAW';
      const margin = roundMoney(Math.abs(a.championshipIndex - b.championshipIndex));

      const advA =
        topA.diff > 0
          ? `${topA.label} (+${topA.diff})`
          : 'No numerical category lead';
      const advB =
        topB.diff < 0
          ? `${topB.label} (+${Math.abs(topB.diff)})`
          : 'No numerical category lead';

      const weakA = topB.diff < 0 ? `${topB.label} (${topB.valueA} vs ${topB.valueB})` : 'No category deficit';
      const weakB = topA.diff > 0 ? `${topA.label} (${topA.valueB} vs ${topA.valueA})` : 'No category deficit';

      let explanation = '';
      if (overallWinner === 'DRAW') {
        explanation = `Evenly matched draw at ${a.championshipIndex} Championship Index. Attribute category split: ${winsA}–${winsB}${ties ? ` (${ties} tied)` : ''}.`;
      } else {
        const wTeam = overallWinner === 'A' ? a : b;
        const lTeam = overallWinner === 'A' ? b : a;
        const wCats = overallWinner === 'A' ? winsA : winsB;
        const lCats = overallWinner === 'A' ? winsB : winsA;
        const catClause =
          wCats > lCats
            ? `winning ${wCats} of 6 attribute categories`
            : wCats === lCats
              ? `despite a ${wCats}–${lCats} category tie (synergy/slots/purse broke it)`
              : `despite trailing ${wCats}–${lCats} in raw attributes (synergy, slot fill & efficiency pushed them ahead)`;
        explanation = `${wTeam.displayName} takes the matchup over ${lTeam.displayName} by ${margin} Index pts, ${catClause}. Key gap: ${
          overallWinner === 'A' ? advA : advB
        }.`;
      }

      matchups.push({
        id: `${a.playerId}-vs-${b.playerId}`,
        teamA: a,
        teamB: b,
        attributes,
        categoryWinsA: winsA,
        categoryWinsB: winsB,
        categoryTies: ties,
        overallWinner,
        margin,
        strongestAdvantageA: advA,
        strongestAdvantageB: advB,
        biggestWeaknessA: weakA,
        biggestWeaknessB: weakB,
        keyCombosA: buildComboSummary(a.roster),
        keyCombosB: buildComboSummary(b.roster),
        explanation,
      });

      matrix.get(a.playerId)?.set(b.playerId, {
        outcome: overallWinner === 'A' ? 'W' : overallWinner === 'B' ? 'L' : 'D',
        scoreA: a.championshipIndex,
        scoreB: b.championshipIndex,
        categoryRecord: `${winsA}-${winsB}${ties ? `-${ties}` : ''}`,
      });
      matrix.get(b.playerId)?.set(a.playerId, {
        outcome: overallWinner === 'B' ? 'W' : overallWinner === 'A' ? 'L' : 'D',
        scoreA: b.championshipIndex,
        scoreB: a.championshipIndex,
        categoryRecord: `${winsB}-${winsA}${ties ? `-${ties}` : ''}`,
      });
    }
  }

  // ==================== PHASE 4 & 6: TEAM REPORTS & MEMBER ANALYSIS ====================
  const leagueAvg = (() => {
    const out: Record<AttrKey, number> = {
      strength: 0,
      speed: 0,
      durability: 0,
      intelligence: 0,
      energyProjection: 0,
      combatSkills: 0,
    };
    const withRoster = rankings.filter((r) => r.slotsFilled > 0);
    if (!withRoster.length) return out;
    for (const m of ATTR_META) {
      out[m.key] = roundMoney(withRoster.reduce((acc, r) => acc + r.avgAttributes[m.key], 0) / withRoster.length);
    }
    return out;
  })();

  const teamReports: TeamAnalysisReport[] = rankings.map((team) => {
    const composition: Record<CombatRole, number> = {
      Frontline: 0,
      'Ranged / Energy': 0,
      Defensive: 0,
      'Intelligence / Tactical': 0,
      'Support / Balanced': 0,
    };

    const members: MemberAnalysis[] = team.roster.map((r) => {
      const c = r.character;
      const meta = metaByCharId.get(c.id);
      const overall = charOverallRating(c);
      const eff = valueEfficiencyScore(overall, r.purchasePrice);
      const role = classifyCombatRole(c);
      composition[role]++;

      const attrList = ATTR_META.map((m) => ({ label: m.label, value: c[m.key] })).sort(
        (a, b) => b.value - a.value,
      );
      const bestQ = attrList[0];
      const weakQ = attrList[attrList.length - 1];

      let verdict: MemberAnalysis['valueVerdict'] = 'Fair Price';
      let verdictNote = 'Price aligns with room-average efficiency.';
      if (r.allocationType === 'auto_allocated') {
        verdict = 'Auto-Allocated';
        verdictNote = 'Assigned automatically after auction phase ended.';
      } else if (eff >= medianEfficiency * 1.35 && overall >= medianRating * 0.92) {
        verdict = 'Elite Value';
        verdictNote = `${eff} rating/unit — significantly ahead of room median (${roundMoney(medianEfficiency)}).`;
      } else if (eff >= medianEfficiency * 1.1) {
        verdict = 'Strong Buy';
        verdictNote = `Above-average value efficiency (${eff} rating/unit).`;
      } else if (r.purchasePrice >= (stats.averagePrice || 1) * 1.35 && overall >= medianRating) {
        verdict = 'Premium Pick';
        verdictNote = `High outlay paid for top-tier movie output (${overall} avg).`;
      } else if (eff < medianEfficiency * 0.72 && r.purchasePrice > (stats.averagePrice || 1)) {
        verdict = 'Overpay Risk';
        verdictNote = `Below median value efficiency (${eff} vs ${roundMoney(medianEfficiency)} room median).`;
      }

      const whyHelps = `Anchors ${role.toLowerCase()} needs with ${bestQ.label} (${bestQ.value})${
        c.teamAffiliation ? ` and ${c.teamAffiliation} chemistry` : ''
      }.`;

      return {
        character: c,
        purchasePrice: r.purchasePrice,
        allocationType: r.allocationType,
        purchasedAt: r.purchasedAt,
        roundNumber: meta?.roundNumber ?? null,
        bidCount: meta?.bidCount ?? null,
        overallRating: overall,
        valueEfficiency: eff,
        bestQuality: bestQ,
        weakestQuality: weakQ,
        mainRole: role,
        whyHelpsTeam: whyHelps,
        valueVerdict: verdict,
        valueVerdictNote: verdictNote,
      };
    });

    const strongestCharacter =
      members.length > 0 ? [...members].sort((a, b) => b.overallRating - a.overallRating)[0] : null;
    const mostImportantPurchase =
      members.length > 0
        ? [...members].sort((a, b) => b.overallRating * 0.65 + b.valueEfficiency * 0.35 - (a.overallRating * 0.65 + a.valueEfficiency * 0.35))[0]
        : null;

    const sharedGroups = findSharedAffiliations(team.roster);
    const bestCombo =
      sharedGroups.length > 0
        ? {
            names: [sharedGroups[0].members[0], sharedGroups[0].members[1]] as [string, string],
            reason: `Both share ${sharedGroups[0].affiliation} affiliation in their theatrical appearances.`,
          }
        : members.length >= 2
          ? {
              names: [members[0].character.name, members[1].character.name] as [string, string],
              reason: `Highest combined complementary ratings on the squad (${members[0].mainRole} + ${members[1].mainRole}).`,
            }
          : null;

    const mostValuableRole = (Object.entries(composition) as Array<[CombatRole, number]>)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

    const measuredStrengths: string[] = [];
    const measuredWeaknesses: string[] = [];
    const qualitativeObservations: string[] = [];
    const exploitableAreas: TeamWeaknessFlag[] = [];

    if (team.slotsFilled > 0) {
      for (const m of ATTR_META) {
        const val = team.avgAttributes[m.key];
        const avg = leagueAvg[m.key];
        if (val >= 78 || (rankings.length >= 2 && val - avg >= 4)) {
          measuredStrengths.push(`${m.label}: ${val} (room avg ${avg})`);
        }
        if (val < 65 || (rankings.length >= 2 && avg - val >= 4)) {
          measuredWeaknesses.push(`${m.label}: ${val} (room avg ${avg})`);
          exploitableAreas.push({
            severity: val < 55 ? 'High' : avg - val >= 8 ? 'High' : 'Moderate',
            area: `${m.label} Gap`,
            evidence: `Team averages ${val} vs room avg ${avg}.`,
            exploitableNote: `Opponents with strong ${m.label.toLowerCase()} specialists can pressure this squad.`,
          });
        }
      }
      if (measuredStrengths.length === 0) {
        measuredStrengths.push(`Top measured stat is ${team.bestAttribute.label} (${team.bestAttribute.value}).`);
      }
      if (measuredWeaknesses.length === 0) {
        measuredWeaknesses.push(`Lowest measured stat is ${team.weakestAttribute.label} (${team.weakestAttribute.value}).`);
      }

      if (team.slotsFilled < team.maxSlots) {
        exploitableAreas.push({
          severity: team.maxSlots - team.slotsFilled >= 2 ? 'High' : 'Moderate',
          area: 'Incomplete Roster',
          evidence: `Filled ${team.slotsFilled} of ${team.maxSlots} assigned slots.`,
          exploitableNote: 'Missing slots directly reduce Slot Completion (10% of Index) and depth.',
        });
      }

      if (composition['Ranged / Energy'] === 0 && members.length >= 3) {
        qualitativeObservations.push('Relies mostly on close-quarters or tactical fighters with limited long-range energy pressure.');
      }
      if (composition['Intelligence / Tactical'] === 0 && members.length >= 3) {
        qualitativeObservations.push('Lacks a dedicated movie strategist/scientist archetype for high-prep matchups.');
      }
      if (composition.Defensive === 0 && composition.Frontline === 0 && members.length >= 3) {
        qualitativeObservations.push('Light on heavy frontline durability anchors.');
      }
      if (team.attributeBalanceStdDev <= 8 && members.length >= 2) {
        qualitativeObservations.push('Well-rounded attribute profile with minimal single-stat drop-offs.');
      }
      if (sharedGroups.length > 0) {
        qualitativeObservations.push(`On-screen ${sharedGroups[0].affiliation} familiarity gives cohesive tactical pairing narrative.`);
      }
      if (qualitativeObservations.length === 0) {
        qualitativeObservations.push(`Primary squad identity leans toward ${mostValuableRole ?? 'mixed combat roles'}.`);
      }
    }

    const distinctUniverses = Array.from(new Set(team.roster.map((r) => r.character.universe)));
    const roleMix = Array.from(new Set(team.roster.map((r) => r.character.category)));
    const chemRating: TeamChemistryNote['rating'] =
      team.slotsFilled < 2
        ? 'Insufficient Data'
        : sharedGroups.length >= 2 || (sharedGroups.length >= 1 && distinctUniverses.length >= 2)
          ? 'Exceptional'
          : sharedGroups.length === 1
            ? 'Strong'
            : distinctUniverses.length >= 2 && roleMix.length >= 2
              ? 'Balanced'
              : 'Mixed';

    const chemNarrative =
      team.slotsFilled < 2
        ? 'At least two characters are required to evaluate movie-based team chemistry.'
        : sharedGroups.length > 0
          ? `Shared movie ties through ${sharedGroups.map((g) => `${g.affiliation} (${g.count})`).join(', ')}. Distinct from numeric Championship Index.`
          : `Cross-universe roster (${distinctUniverses.join(', ')}) combining ${roleMix.join(' & ')} archetypes without direct canon team overlap.`;

    return {
      team,
      measuredStrengths,
      measuredWeaknesses,
      qualitativeObservations,
      strongestCharacter,
      mostImportantPurchase,
      bestCombo,
      mostValuableRole,
      composition,
      exploitableAreas,
      chemistry: {
        sharedGroups,
        distinctUniverses,
        roleMix,
        narrative: chemNarrative,
        rating: chemRating,
      },
      members,
    };
  });

  // ==================== PHASE 5: 12 BEST AUCTION PURCHASES ====================
  const purchaseAwards: PurchaseAwardCard[] = [];
  const makeCard = (
    id: string,
    title: string,
    p: (typeof allPurchases)[number],
    relevantAttributes: string,
    valueAssessment: string,
    explanation: string,
  ): PurchaseAwardCard => ({
    id,
    title,
    characterName: p.character.name,
    characterId: p.character.id,
    tier: p.character.tier,
    teamName: p.team.displayName,
    price: p.price,
    priceLabel: formatAmount(p.price, currency, unit),
    rating: p.rating,
    relevantAttributes,
    valueAssessment,
    explanation,
  });

  if (allPurchases.length > 0) {
    const bestOverall = [...allPurchases].sort((a, b) => b.rating - a.rating || a.price - b.price)[0];
    purchaseAwards.push(
      makeCard(
        'best-overall',
        'Best Overall Auction Pick',
        bestOverall,
        `AVG ${bestOverall.rating} · Rank #${bestOverall.character.globalRank}`,
        bestOverall.valueEff >= medianEfficiency ? 'Strong value' : 'Premium anchor',
        `Highest average of all 6 movie-based combat attributes acquired in this room.`,
      ),
    );

    const bestValue = [...allPurchases].sort((a, b) => b.valueEff - a.valueEff || b.rating - a.rating)[0];
    purchaseAwards.push(
      makeCard(
        'best-value',
        'Best Value-for-Money Purchase',
        bestValue,
        `AVG ${bestValue.rating} · ${bestValue.valueEff} rating/unit`,
        'Top efficiency',
        `Highest efficiency ratio (Overall Rating ÷ Price) across all room purchases.`,
      ),
    );

    const biggestBargain = [...allPurchases].sort((a, b) => {
      const scoreA = a.rating / Math.max(0.5, a.price) - a.character.globalRank * 0.02;
      const scoreB = b.rating / Math.max(0.5, b.price) - b.character.globalRank * 0.02;
      return scoreB - scoreA;
    })[0];
    purchaseAwards.push(
      makeCard(
        'biggest-bargain',
        'Biggest Bargain',
        biggestBargain,
        `Rank #${biggestBargain.character.globalRank} · AVG ${biggestBargain.rating}`,
        `${biggestBargain.valueEff} rating/unit`,
        `Combined top catalogue rank with a low acquisition cost relative to output.`,
      ),
    );

    const mostExpensive = [...allPurchases].sort((a, b) => b.price - a.price || b.rating - a.rating)[0];
    purchaseAwards.push(
      makeCard(
        'most-expensive',
        'Most Expensive Purchase',
        mostExpensive,
        `AVG ${mostExpensive.rating} · ${Math.round((mostExpensive.price / purse) * 100)}% of purse`,
        mostExpensive.valueEff >= medianEfficiency ? 'Justified marquee' : 'Heavy commitment',
        `Commanded the highest winning bid of the auction.`,
      ),
    );

    if (allPurchases.length >= 2) {
      const overpay = [...allPurchases]
        .filter((p) => p.price >= (stats.averagePrice || 0))
        .sort((a, b) => a.valueEff - b.valueEff || b.price - a.price)[0];
      if (overpay && overpay.valueEff < medianEfficiency) {
        purchaseAwards.push(
          makeCard(
            'most-expensive-underperforming',
            'Most Expensive Underperforming',
            overpay,
            `AVG ${overpay.rating} · ${overpay.valueEff} rating/unit`,
            'Low efficiency',
            `Highest-cost buy sitting below the room median value efficiency (${roundMoney(medianEfficiency)}).`,
          ),
        );
      }
    }

    const bestDef = [...allPurchases].sort(
      (a, b) =>
        b.character.durability * 0.65 +
        b.character.strength * 0.35 -
        (a.character.durability * 0.65 + a.character.strength * 0.35),
    )[0];
    purchaseAwards.push(
      makeCard(
        'best-defensive',
        'Best Defensive Purchase',
        bestDef,
        `DUR ${bestDef.character.durability} · STR ${bestDef.character.strength}`,
        'Resilience anchor',
        `Top combined Durability (65%) and Strength (35%) resilience score.`,
      ),
    );

    const bestOff = [...allPurchases].sort(
      (a, b) =>
        b.character.energyProjection +
        b.character.strength +
        b.character.combatSkills -
        (a.character.energyProjection + a.character.strength + a.character.combatSkills),
    )[0];
    purchaseAwards.push(
      makeCard(
        'best-offensive',
        'Best Offensive Purchase',
        bestOff,
        `STR ${bestOff.character.strength} · ENG ${bestOff.character.energyProjection} · CMB ${bestOff.character.combatSkills}`,
        'High threat output',
        `Highest combined Strength, Energy Projection, and Combat Skills total.`,
      ),
    );

    const bestBalanced = [...allPurchases].sort(
      (a, b) => b.rating - b.stdDev * 0.45 - (a.rating - a.stdDev * 0.45),
    )[0];
    purchaseAwards.push(
      makeCard(
        'best-balanced',
        'Best Balanced Character',
        bestBalanced,
        `AVG ${bestBalanced.rating} · Spread ±${roundMoney(bestBalanced.stdDev)}`,
        'All-rounder',
        `Strongest average rating penalized by attribute standard deviation for minimal weak links.`,
      ),
    );

    const bestInt = [...allPurchases].sort(
      (a, b) => b.character.intelligence - a.character.intelligence || b.rating - a.rating,
    )[0];
    purchaseAwards.push(
      makeCard(
        'best-intelligence',
        'Best Intelligence Purchase',
        bestInt,
        `INT ${bestInt.character.intelligence} · AVG ${bestInt.rating}`,
        'Tactical mind',
        `Highest Intelligence attribute among all purchased characters.`,
      ),
    );

    const bestEng = [...allPurchases].sort(
      (a, b) => b.character.energyProjection - a.character.energyProjection || b.rating - a.rating,
    )[0];
    purchaseAwards.push(
      makeCard(
        'best-energy',
        'Best Energy Projection',
        bestEng,
        `ENG ${bestEng.character.energyProjection} · AVG ${bestEng.rating}`,
        'Ranged firepower',
        `Highest Energy Projection attribute among all purchased characters.`,
      ),
    );

    const bestCmb = [...allPurchases].sort(
      (a, b) => b.character.combatSkills - a.character.combatSkills || b.rating - a.rating,
    )[0];
    purchaseAwards.push(
      makeCard(
        'best-combat',
        'Best Combat Skills',
        bestCmb,
        `CMB ${bestCmb.character.combatSkills} · AVG ${bestCmb.rating}`,
        'Master fighter',
        `Highest Combat Skills attribute among all purchased characters.`,
      ),
    );
  }

  const withRosterTeams = rankings.filter((r) => r.slotsFilled > 0);
  if (withRosterTeams.length > 0) {
    const budgetTeam = [...withRosterTeams].sort(
      (a, b) => b.strategyScore - a.strategyScore || b.purseRemaining - a.purseRemaining,
    )[0];
    purchaseAwards.push({
      id: 'best-budget-strategy',
      title: 'Best Budget Strategy',
      characterName: budgetTeam.displayName,
      characterId: '',
      tier: 'A',
      teamName: `${budgetTeam.slotsFilled}/${budgetTeam.maxSlots} slots filled`,
      price: budgetTeam.purseRemaining,
      priceLabel: `${formatAmount(budgetTeam.purseRemaining, currency, unit)} saved`,
      rating: budgetTeam.strategyScore,
      relevantAttributes: `Strategy ${budgetTeam.strategyScore}/100 · Eff ${budgetTeam.efficiencyRatio}`,
      valueAssessment: 'Team-level discipline',
      explanation: `Strongest blend of slot fill rate, value efficiency, attribute balance, and remaining purse discipline.`,
      isTeamAward: true,
    });
  }

  // Late-round steal ONLY if real round numbers exist
  const purchasesWithRound = allPurchases.filter((p) => p.roundNumber !== null);
  let lateRoundSteal: PurchaseAwardCard | null = null;
  if (purchasesWithRound.length >= 2) {
    const maxRound = Math.max(...purchasesWithRound.map((p) => p.roundNumber ?? 0));
    const lateThreshold = Math.max(1, Math.floor(maxRound * 0.6));
    const lateCandidates = purchasesWithRound
      .filter((p) => (p.roundNumber ?? 0) >= lateThreshold)
      .sort((a, b) => b.valueEff - a.valueEff);
    if (lateCandidates.length > 0) {
      const pick = lateCandidates[0];
      lateRoundSteal = makeCard(
        'late-round-steal',
        'Late-Round Steal',
        pick,
        `Round #${pick.roundNumber} · AVG ${pick.rating}`,
        `${pick.valueEff} rating/unit`,
        `Acquired in the back stretch (Round ${pick.roundNumber} of ${maxRound}) with top efficiency.`,
      );
    }
  }

  // ==================== PHASE 7: IMPROVED NON-REPETITIVE AWARDS ====================
  const improvedAwards: ImprovedAward[] = [];
  const winCounts = new Map<number, number>();
  const pickUnique = (
    id: string,
    title: string,
    candidates: RankedTeamEntry[],
    valueLabel: (t: RankedTeamEntry) => string,
    basis: string,
    highlight: (t: RankedTeamEntry) => string,
  ) => {
    if (candidates.length === 0) return;
    // Prefer teams with fewer awards so honors distribute fairly when scores are close
    const sorted = [...candidates];
    const winner =
      sorted.find((c, idx) => idx === 0 && (winCounts.get(c.playerId) ?? 0) < 2) ??
      sorted.find((c) => (winCounts.get(c.playerId) ?? 0) === 0 && rankings.length >= 3) ??
      sorted[0];
    winCounts.set(winner.playerId, (winCounts.get(winner.playerId) ?? 0) + 1);
    improvedAwards.push({
      id,
      title,
      winnerName: winner.displayName,
      winnerPlayerId: winner.playerId,
      highlight: highlight(winner),
      valueLabel: valueLabel(winner),
      basis,
    });
  };

  if (withRosterTeams.length > 0) {
    pickUnique(
      'most-balanced',
      'Most Balanced Squad',
      [...withRosterTeams].sort((a, b) => a.attributeBalanceStdDev - b.attributeBalanceStdDev),
      (t) => `±${t.attributeBalanceStdDev} spread`,
      'Lowest standard deviation across the 6 averaged team attributes.',
      (t) => t.balanceLabel,
    );

    pickUnique(
      'best-defensive-squad',
      'Best Defensive Squad',
      [...withRosterTeams].sort(
        (a, b) => b.avgAttributes.durability - a.avgAttributes.durability,
      ),
      (t) => `${t.avgAttributes.durability} avg DUR`,
      'Highest team-average Durability rating.',
      (t) => `Backed by ${t.slotsFilled} fighter(s)`,
    );

    pickUnique(
      'best-offensive-squad',
      'Best Offensive Squad',
      [...withRosterTeams].sort(
        (a, b) =>
          b.avgAttributes.strength +
          b.avgAttributes.energyProjection -
          (a.avgAttributes.strength + a.avgAttributes.energyProjection),
      ),
      (t) => `${roundMoney((t.avgAttributes.strength + t.avgAttributes.energyProjection) / 2)} avg`,
      'Highest combined team-average Strength & Energy Projection.',
      (t) => `STR ${t.avgAttributes.strength} · ENG ${t.avgAttributes.energyProjection}`,
    );

    pickUnique(
      'best-versatility',
      'Most Versatile Team',
      [...withRosterTeams].sort((a, b) => b.synergyScore - a.synergyScore),
      (t) => `${t.synergyScore} synergy`,
      'Top affiliation overlap, universe breadth & hero/antihero/villain role mix.',
      (t) => `${new Set(t.roster.map((r) => r.character.universe)).size} universe(s)`,
    );

    pickUnique(
      'best-budget-efficiency',
      'Best Budget Efficiency',
      [...withRosterTeams].sort((a, b) => b.efficiencyRatio - a.efficiencyRatio),
      (t) => `${t.efficiencyRatio} rating/unit`,
      'Highest mean attribute score achieved per unit of average spend.',
      (t) => `Avg spend ${formatAmount(t.avgPricePaid, currency, unit)}`,
    );

    pickUnique(
      'best-strategy',
      'Best Strategic Auction',
      [...withRosterTeams].sort((a, b) => b.strategyScore - a.strategyScore),
      (t) => `${t.strategyScore}/100`,
      'Weighted composite: slot fill (30%), purchase efficiency (35%), balance (20%), purse discipline (15%).',
      (t) => `${t.slotsFilled}/${t.maxSlots} slots filled`,
    );

    if (allPurchases.length > 0) {
      const topChar = [...allPurchases].sort((a, b) => b.rating - a.rating)[0];
      improvedAwards.push({
        id: 'strongest-individual',
        title: 'Strongest Individual Character',
        winnerName: topChar.team.displayName,
        winnerPlayerId: topChar.team.playerId,
        highlight: topChar.character.name,
        valueLabel: `${topChar.rating} AVG`,
        basis: 'Highest mean of all 6 movie-based attributes for a single owned fighter.',
      });

      const bestBuy = [...allPurchases].sort((a, b) => b.valueEff - a.valueEff)[0];
      improvedAwards.push({
        id: 'most-valuable-purchase',
        title: 'Most Valuable Purchase',
        winnerName: bestBuy.team.displayName,
        winnerPlayerId: bestBuy.team.playerId,
        highlight: bestBuy.character.name,
        valueLabel: `${bestBuy.valueEff} eff`,
        basis: 'Best Overall Rating ÷ Purchase Price ratio across all room acquisitions.',
      });
    }

    if (rankings.length >= 2) {
      const bestCatLead = [...rankings]
        .map((t) => {
          const oppMatchups = matchups.filter((m) => m.teamA.playerId === t.playerId || m.teamB.playerId === t.playerId);
          const totalCatWins = oppMatchups.reduce(
            (acc, m) => acc + (m.teamA.playerId === t.playerId ? m.categoryWinsA : m.categoryWinsB),
            0,
          );
          return { t, totalCatWins };
        })
        .sort((a, b) => b.totalCatWins - a.totalCatWins)[0];
      if (bestCatLead && bestCatLead.totalCatWins > 0) {
        improvedAwards.push({
          id: 'highest-attribute-advantage',
          title: 'Highest Attribute Advantage',
          winnerName: bestCatLead.t.displayName,
          winnerPlayerId: bestCatLead.t.playerId,
          highlight: `Across ${rankings.length - 1} matchup(s)`,
          valueLabel: `${bestCatLead.totalCatWins} cat wins`,
          basis: 'Most individual attribute category victories summed across all unique 1v1 matchups.',
        });
      }
    }
  }

  // ==================== PHASE 13: INTELLIGENCE, MISSED OPPORTUNITIES & SHARE ====================
  const intelligenceBullets: string[] = [];
  if (allPurchases.length > 0) {
    intelligenceBullets.push(
      `Room cleared ${allPurchases.length} purchase(s) totaling ${formatAmount(stats.totalSpent, currency, unit)} (avg ${formatAmount(stats.averagePrice, currency, unit)} per fighter).`,
    );
    intelligenceBullets.push(
      `Median purchase efficiency was ${roundMoney(medianEfficiency)} rating pts per ${unit} spent.`,
    );
  }
  if (stats.totalBidsPlaced > 0) {
    intelligenceBullets.push(
      `${stats.totalBidsPlaced} total bid(s) placed${
        stats.mostActiveBidder ? `; most active bidder was ${stats.mostActiveBidder} (${stats.mostActiveBidCount} bids)` : ''
      }.`,
    );
  }
  if (stats.unsoldCount > 0) {
    intelligenceBullets.push(
      `${stats.unsoldCount} auction round(s) ended UNSOLD${
        stats.unsoldCharacters?.length
          ? ` (${stats.unsoldCharacters.length} unique unpurchased character(s) recorded).`
          : '.'
      }`,
    );
  }
  if (hasTies) {
    intelligenceBullets.push(
      'One or more teams tied on Championship Index; documented tie-breakers determined exact placement.',
    );
  }

  const missedOpportunities: MissedOpportunityNote[] = (stats.unsoldCharacters ?? [])
    .slice(0, 6)
    .map((u) => ({
      characterId: u.characterId,
      name: u.name,
      tier: u.tier,
      globalRank: u.globalRank,
      startingPrice: u.startingPrice,
      roundNumber: u.roundNumber,
      movieTitle: u.movieTitle,
      reason: `Went unsold at ${formatAmount(u.startingPrice, currency, unit)} starting bid${
        u.roundNumber ? ` in Round #${u.roundNumber}` : ''
      }.`,
    }));

  const dataLimitations: string[] = [
    'All character attributes and overall ratings are game-assigned assessments inspired by theatrical Marvel movie feats — not official canon power levels.',
    'Historical per-round player purse snapshots are not stored in the database, so "Best Possible Pick" reflects actual completed purchases and recorded unsold lots rather than speculative affordability simulations.',
  ];
  if (purchasesWithRound.length === 0 && allPurchases.length > 0) {
    dataLimitations.push('Round numbers were unavailable for legacy purchases in this room, so Late-Round Steal is omitted.');
  }

  const bestActualPickSummary =
    allPurchases.length > 0
      ? (() => {
          const top = [...allPurchases].sort((a, b) => b.valueEff * 0.55 + b.rating * 0.45 - (a.valueEff * 0.55 + a.rating * 0.45))[0];
          return `Best real-world pick in this auction: ${top.character.name} (${top.team.displayName}) at ${formatAmount(top.price, currency, unit)} — ${top.rating} AVG, ${top.valueEff} rating/unit.`;
        })()
      : null;

  const champ = rankings[0];
  const shareLines = [
    `🏆 Campus Play — Marvel Auction Results`,
    `Room: ${room.roomName} (${room.roomCode})`,
    '',
    ...(champ
      ? [
          `👑 Champion: ${champ.displayName} — ${champ.championshipIndex} pts (${champ.slotsFilled}/${champ.maxSlots} slots)`,
          '',
        ]
      : []),
    'Standings:',
    ...rankings.map(
      (r) =>
        `${r.rank}. ${r.displayName}: ${r.championshipIndex} pts · ${r.slotsFilled}/${r.maxSlots} fighters · Spent ${formatAmount(r.totalSpent, currency, unit)}`,
    ),
    ...(stats.totalSpent > 0
      ? [
          '',
          `Total Auction Spend: ${formatAmount(stats.totalSpent, currency, unit)} (${allPurchases.length} sold, ${stats.unsoldCount} unsold)`,
        ]
      : []),
  ];

  return {
    rankings,
    hasTies,
    matchups,
    expectedPairingCount,
    matrix,
    teamReports,
    purchaseAwards,
    lateRoundSteal,
    improvedAwards,
    intelligenceBullets,
    missedOpportunities,
    dataLimitations,
    bestActualPickSummary,
    shareableSummary: shareLines.join('\n'),
  };
}
