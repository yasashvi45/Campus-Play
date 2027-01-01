/**
 * CAMPUS PLAY — MARVEL MOVIE INTELLIGENCE ENGINE
 *
 * 100% local, deterministic, explainable analysis engine.
 * Requires NO external AI APIs, NO API keys, and NO network calls.
 * Generates evidence-grounded character, attribute, team, and matchup
 * analysis strictly from verified theatrical movie records in the database.
 */

import type { CharacterRecord } from './types.ts';
import type {
  AttrKey,
  HeadToHeadMatchup,
  MemberAnalysis,
  TeamAnalysisReport,
} from './championshipAnalytics.ts';
import { ATTR_META, charAttrStdDev, charOverallRating } from './championshipAnalytics.ts';
import { roundMoney } from './format.ts';

export const ENGINE_NAME = 'Campus Play — Marvel Movie Intelligence Engine';

export type EvidenceQuality = 'High' | 'Moderate' | 'Limited';

export interface AttributeExplanation {
  key: AttrKey;
  label: string;
  short: string;
  score: number;
  bandLabel: string;
  meaning: string;
  supportingEvidence: string[];
  limitation: string;
  comparisonNote: string;
}

export interface CharacterDossier {
  characterId: string;
  identity: string;
  cinematicVersion: string;
  actor: string;
  movieAppearance: string;
  universe: string;
  mainPowers: string[];
  weaponsAndEquipment: string[];
  weaknesses: string[];
  notableFeats: string[];
  attributes: AttributeExplanation[];
  overallRating: number;
  ratingSummary: string;
  evidenceQuality: EvidenceQuality;
  evidenceNote: string;
  missingFields: string[];
}

export interface MatchupIntelligence {
  headline: string;
  competitiveness: 'Razor-Thin' | 'Competitive' | 'Clear Edge' | 'Decisive Margin';
  summary: string;
  winningDrivers: string[];
  bestIndividualInMatchup: {
    name: string;
    teamName: string;
    rating: number;
    movieVersion: string;
    keyStat: string;
  } | null;
  topContributorsA: string[];
  topContributorsB: string[];
  counterNotes: string[];
  losingTeamBrightSpots: string[];
  movieSynergies: string[];
  vulnerabilityNotes: string[];
  framingDisclaimer: string;
}

const ATTR_KEYWORDS: Record<AttrKey, RegExp> = {
  strength: /lift|strength|punch|throw|smash|crush|hold back|overpower|super[- ]?soldier|hulk|hammer|mjolnir|stormbreaker|raw force|tear apart/i,
  speed: /speed|fast|reflex|dodge|agil|flight|fly|sonic|hypersonic|mach|teleport|blink|web|swing|leap|acrobat|quicksilver|blitz|react/i,
  durability: /surviv|durab|endur|armor|suit|vibranium|heal|regen|tank|withstand|resist|unharmed|shield|blast|star|neutron|resilien|bullet|invulner/i,
  intelligence: /genius|invent|build|strateg|tactic|plan|hack|engineer|science|doctor|magic|spell|sorcer|calculate|predict|analyze|leader|detective|quantum|ai/i,
  energyProjection: /energy|beam|blast|lightning|fire|cosmic|magic|chaos|hex|plasma|repulsor|laser|optic|ray|telekin|portal|storm|nova|gamma|electricity|photon/i,
  combatSkills: /martial|fight|combat|sword|blade|assassin|duel|skill|train|spy|dagger|hand-to-hand|bow|marksman|archer|weapon|boxing|kung fu|wing chun|strike/i,
};

function scoreBand(score: number): { label: string; meaning: string } {
  if (score >= 90) return { label: 'Apex Tier', meaning: 'Reserved for top-end theatrical movie showings.' };
  if (score >= 80) return { label: 'Elite', meaning: 'Consistently outperforms most cinematic characters in this area.' };
  if (score >= 70) return { label: 'Strong', meaning: 'Clear above-average movie capability with notable highlights.' };
  if (score >= 55) return { label: 'Capable', meaning: 'Solid theatrical performance, though below specialized powerhouses.' };
  if (score >= 40) return { label: 'Grounded', meaning: 'Relies on skill, gear, or teamwork rather than raw dominance here.' };
  return { label: 'Limited', meaning: 'Not a primary theatrical strength compared to the wider roster.' };
}

function matchRelevantLines(lines: string[], regex: RegExp): string[] {
  return lines.filter((line) => regex.test(line));
}

export function evaluateEvidenceQuality(c: CharacterRecord): {
  quality: EvidenceQuality;
  missingFields: string[];
  note: string;
} {
  const missing: string[] = [];
  if (!c.feats || c.feats.length === 0) missing.push('notable movie feats');
  if (!c.powers || c.powers.length === 0) missing.push('demonstrated powers');
  if (!c.weaknesses || c.weaknesses.length === 0) missing.push('documented weaknesses');
  if (!c.weapons || c.weapons.length === 0) missing.push('weapons/equipment');
  if (!c.actor || !c.movieTitle) missing.push('verified movie/actor metadata');

  const richness =
    (c.feats?.length ?? 0) +
    (c.powers?.length ?? 0) +
    (c.abilities?.length ?? 0) +
    (c.weaknesses?.length ?? 0);

  if (richness >= 8 && c.feats.length >= 2 && c.weaknesses.length >= 1) {
    return {
      quality: 'High',
      missingFields: missing,
      note: 'Supported by multiple recorded theatrical movie feats, abilities, and limitations.',
    };
  }
  if (richness >= 4 && (c.feats.length >= 1 || c.powers.length >= 1)) {
    return {
      quality: 'Moderate',
      missingFields: missing,
      note: 'Partially documented from movie records; some granular attribute nuances rely on game-assigned scaling.',
    };
  }
  return {
    quality: 'Limited',
    missingFields: missing,
    note: 'Limited movie-evidence entries exist in the database for this record. Ratings remain game-assigned assessments without invented feats.',
  };
}

export function explainAttribute(c: CharacterRecord, key: AttrKey): AttributeExplanation {
  const meta = ATTR_META.find((m) => m.key === key)!;
  const score = c[key];
  const band = scoreBand(score);
  const regex = ATTR_KEYWORDS[key];

  const pool = [
    ...(c.feats ?? []),
    ...(c.powers ?? []),
    ...(c.abilities ?? []),
    ...(c.weapons ?? []),
    ...(c.specialMoves ?? []),
  ];
  const matched = Array.from(new Set(matchRelevantLines(pool, regex))).slice(0, 3);

  const supportingEvidence =
    matched.length > 0
      ? matched
      : c.feats.length > 0
        ? [`No direct ${meta.label.toLowerCase()}-specific feat tag recorded; broader movie baseline is anchored by: "${c.feats[0]}".`]
        : [`Limited specific ${meta.label.toLowerCase()} feat text is stored for this theatrical version.`];

  const weaknessMatch = (c.weaknesses ?? []).find((w) => regex.test(w)) ?? c.weaknesses?.[0] ?? null;
  const limitation = weaknessMatch
    ? `Movie-established limit: ${weaknessMatch}`
    : score < 60
      ? `Game-assigned score reflects a relatively modest ${meta.label.toLowerCase()} ceiling in theatrical appearances.`
      : 'No explicit movie limitation tag recorded for this specific attribute.';

  const otherScores = ATTR_META.filter((m) => m.key !== key).map((m) => c[m.key]);
  const avgOther = otherScores.reduce((a, b) => a + b, 0) / Math.max(1, otherScores.length);
  const comparisonNote =
    score - avgOther >= 10
      ? `${meta.label} is a standout signature stat (+${roundMoney(score - avgOther)} vs this character's other attributes).`
      : avgOther - score >= 10
        ? `${meta.label} trails this character's stronger areas (-${roundMoney(avgOther - score)} vs other attributes).`
        : `${meta.label} aligns closely with this character's overall profile.`;

  return {
    key,
    label: meta.label,
    short: meta.short,
    score,
    bandLabel: band.label,
    meaning: band.meaning,
    supportingEvidence,
    limitation,
    comparisonNote,
  };
}

export function analyzeCharacter(c: CharacterRecord): CharacterDossier {
  const overall = charOverallRating(c);
  const spread = charAttrStdDev(c);
  const evidence = evaluateEvidenceQuality(c);
  const attributes = ATTR_META.map((m) => explainAttribute(c, m.key));
  const sortedAttrs = [...attributes].sort((a, b) => b.score - a.score);
  const top = sortedAttrs[0];
  const low = sortedAttrs[sortedAttrs.length - 1];

  const weaponsAndEquipment = Array.from(new Set([...(c.weapons ?? []), ...(c.specialMoves ?? [])]));
  const mainPowers = Array.from(new Set([...(c.powers ?? []), ...(c.abilities ?? [])]));

  const ratingSummary = `${c.name} (${c.movieVersion}) carries a ${overall} game-assigned mean rating across the six theatrical attributes (spread ±${roundMoney(spread)}). ${
    top.label
  } (${top.score}, ${top.bandLabel}) drives the profile, while ${low.label} (${low.score}, ${low.bandLabel}) is the lowest-rated dimension. These scores are Campus Play assessments inspired by ${c.movieTitle} (${c.movieYear}) — not official Marvel power levels.`;

  return {
    characterId: c.id,
    identity: `${c.name} (${c.realName})`,
    cinematicVersion: c.movieVersion,
    actor: c.actor,
    movieAppearance: `${c.movieTitle} (${c.movieYear})`,
    universe: c.universe,
    mainPowers,
    weaponsAndEquipment,
    weaknesses: c.weaknesses ?? [],
    notableFeats: c.feats ?? [],
    attributes,
    overallRating: overall,
    ratingSummary,
    evidenceQuality: evidence.quality,
    evidenceNote: evidence.note,
    missingFields: evidence.missingFields,
  };
}

export function analyzeMatchup(
  matchup: HeadToHeadMatchup,
  reportA?: TeamAnalysisReport,
  reportB?: TeamAnalysisReport,
): MatchupIntelligence {
  const { teamA, teamB, overallWinner, margin, attributes, categoryWinsA, categoryWinsB, categoryTies } = matchup;

  const competitiveness: MatchupIntelligence['competitiveness'] =
    margin < 2
      ? 'Razor-Thin'
      : margin < 6
        ? 'Competitive'
        : margin < 12
          ? 'Clear Edge'
          : 'Decisive Margin';

  const winnerTeam = overallWinner === 'A' ? teamA : overallWinner === 'B' ? teamB : null;
  const loserTeam = overallWinner === 'A' ? teamB : overallWinner === 'B' ? teamA : null;

  const headline =
    overallWinner === 'DRAW'
      ? `${teamA.displayName} and ${teamB.displayName} finish level at ${teamA.championshipIndex} pts`
      : `${winnerTeam!.displayName} leads ${loserTeam!.displayName} by ${margin} Index pts (${competitiveness})`;

  // Top individual fighter across both squads
  const combinedMembers: Array<{ m: MemberAnalysis; teamName: string }> = [
    ...(reportA?.members ?? []).map((m) => ({ m, teamName: teamA.displayName })),
    ...(reportB?.members ?? []).map((m) => ({ m, teamName: teamB.displayName })),
  ];
  const bestCombined =
    combinedMembers.length > 0
      ? [...combinedMembers].sort((x, y) => y.m.overallRating - x.m.overallRating)[0]
      : null;

  const bestIndividualInMatchup = bestCombined
    ? {
        name: bestCombined.m.character.name,
        teamName: bestCombined.teamName,
        rating: bestCombined.m.overallRating,
        movieVersion: `${bestCombined.m.character.movieTitle} (${bestCombined.m.character.movieYear})`,
        keyStat: `${bestCombined.m.bestQuality.label} ${bestCombined.m.bestQuality.value}`,
      }
    : null;

  const topContributorsA = (reportA?.members ?? [])
    .slice()
    .sort((a, b) => b.overallRating - a.overallRating)
    .slice(0, 2)
    .map((m) => `${m.character.name} (${m.overallRating} avg, ${m.mainRole})`);

  const topContributorsB = (reportB?.members ?? [])
    .slice()
    .sort((a, b) => b.overallRating - a.overallRating)
    .slice(0, 2)
    .map((m) => `${m.character.name} (${m.overallRating} avg, ${m.mainRole})`);

  const winningDrivers: string[] = [];
  if (overallWinner === 'A') {
    attributes
      .filter((a) => a.winner === 'A')
      .sort((x, y) => y.diff - x.diff)
      .slice(0, 3)
      .forEach((a) => winningDrivers.push(`${teamA.displayName} leads ${a.label} by +${a.diff} (${a.valueA} vs ${a.valueB}).`));
    if (teamA.synergyScore > teamB.synergyScore) {
      winningDrivers.push(`Higher Team Synergy (+${teamA.synergyScore - teamB.synergyScore}: ${teamA.synergyScore} vs ${teamB.synergyScore}).`);
    }
    if (teamA.slotCompletionScore > teamB.slotCompletionScore) {
      winningDrivers.push(`Stronger Roster Completion (${teamA.slotsFilled}/${teamA.maxSlots} vs ${teamB.slotsFilled}/${teamB.maxSlots} slots).`);
    }
  } else if (overallWinner === 'B') {
    attributes
      .filter((a) => a.winner === 'B')
      .sort((x, y) => x.diff - y.diff)
      .slice(0, 3)
      .forEach((a) => winningDrivers.push(`${teamB.displayName} leads ${a.label} by +${Math.abs(a.diff)} (${a.valueB} vs ${a.valueA}).`));
    if (teamB.synergyScore > teamA.synergyScore) {
      winningDrivers.push(`Higher Team Synergy (+${teamB.synergyScore - teamA.synergyScore}: ${teamB.synergyScore} vs ${teamA.synergyScore}).`);
    }
    if (teamB.slotCompletionScore > teamA.slotCompletionScore) {
      winningDrivers.push(`Stronger Roster Completion (${teamB.slotsFilled}/${teamB.maxSlots} vs ${teamA.slotsFilled}/${teamA.maxSlots} slots).`);
    }
  } else {
    winningDrivers.push(`Both teams reached an identical Championship Index of ${teamA.championshipIndex}.`);
  }

  const counterNotes: string[] = [];
  if (reportA && reportB && reportA.strongestCharacter && reportB.strongestCharacter) {
    const aWeak = attributes.filter((a) => a.winner === 'B').sort((x, y) => x.diff - y.diff)[0];
    if (aWeak) {
      counterNotes.push(
        `${teamB.displayName}'s ${aWeak.label.toLowerCase()} profile (${aWeak.valueB} avg) directly pressures ${teamA.displayName}'s lower ${aWeak.label.toLowerCase()} (${aWeak.valueA} avg).`,
      );
    }
    const bWeak = attributes.filter((a) => a.winner === 'A').sort((x, y) => y.diff - x.diff)[0];
    if (bWeak) {
      counterNotes.push(
        `${teamA.displayName}'s ${bWeak.label.toLowerCase()} advantage (${bWeak.valueA} avg) targets ${teamB.displayName}'s softer ${bWeak.label.toLowerCase()} (${bWeak.valueB} avg).`,
      );
    }
  }

  const losingTeamBrightSpots: string[] = [];
  if (loserTeam) {
    const loserIsA = overallWinner === 'B';
    attributes
      .filter((a) => (loserIsA ? a.winner === 'A' : a.winner === 'B'))
      .forEach((a) => {
        const val = loserIsA ? a.valueA : a.valueB;
        const opp = loserIsA ? a.valueB : a.valueA;
        losingTeamBrightSpots.push(`${loserTeam.displayName} actually outperforms in ${a.label} (${val} vs ${opp}).`);
      });
    if (loserTeam.purseEfficiencyScore > winnerTeam!.purseEfficiencyScore) {
      losingTeamBrightSpots.push(
        `${loserTeam.displayName} preserved more budget efficiency (${loserTeam.purseEfficiencyScore}% vs ${winnerTeam!.purseEfficiencyScore}%).`,
      );
    }
  }

  const movieSynergies: string[] = [];
  if (reportA && reportA.chemistry.sharedGroups.length > 0) {
    movieSynergies.push(
      `${teamA.displayName}: ${reportA.chemistry.sharedGroups.map((g) => `${g.affiliation} (${g.members.slice(0, 3).join(', ')})`).join('; ')}.`,
    );
  }
  if (reportB && reportB.chemistry.sharedGroups.length > 0) {
    movieSynergies.push(
      `${teamB.displayName}: ${reportB.chemistry.sharedGroups.map((g) => `${g.affiliation} (${g.members.slice(0, 3).join(', ')})`).join('; ')}.`,
    );
  }

  const vulnerabilityNotes: string[] = [];
  for (const [name, rep] of [
    [teamA.displayName, reportA],
    [teamB.displayName, reportB],
  ] as const) {
    const topFlag = rep?.exploitableAreas[0];
    if (topFlag) {
      vulnerabilityNotes.push(`${name}: ${topFlag.area} — ${topFlag.evidence}`);
    }
  }

  const summary =
    overallWinner === 'DRAW'
      ? `Across six normalized team attributes, the split is ${categoryWinsA}–${categoryWinsB}${categoryTies ? ` with ${categoryTies} tied` : ''}. Neither team gains an edge in the Championship Index.`
      : `${winnerTeam!.displayName} holds the higher Championship Index (${winnerTeam!.championshipIndex} vs ${loserTeam!.championshipIndex}). Attribute categories finished ${categoryWinsA}–${categoryWinsB}${
          categoryTies ? ` (${categoryTies} tied)` : ''
        }. ${
          winningDrivers[0] ?? 'Balanced contributions across roster scoring factors produced the margin.'
        }`;

  return {
    headline,
    competitiveness,
    summary,
    winningDrivers,
    bestIndividualInMatchup,
    topContributorsA,
    topContributorsB,
    counterNotes,
    losingTeamBrightSpots,
    movieSynergies,
    vulnerabilityNotes,
    framingDisclaimer:
      'Comparative squad analysis based on game-assigned movie attributes, synergy, slot completion, and purse efficiency — not a guaranteed head-to-head fight simulation.',
  };
}

export function buildTeamRecommendations(report: TeamAnalysisReport): string[] {
  const recs: string[] = [];
  const { team, composition, exploitableAreas, chemistry } = report;

  if (team.slotsFilled < team.maxSlots) {
    recs.push(
      `Prioritize filling the remaining ${team.maxSlots - team.slotsFilled} roster slot(s) next auction to capture the full 10% Slot Completion weighting.`,
    );
  }
  const highFlag = exploitableAreas.find((e) => e.severity === 'High');
  if (highFlag) {
    recs.push(
      `Target ${highFlag.area.replace(' Gap', '')} specialists in future drafts (${highFlag.evidence}).`,
    );
  }
  if (composition['Ranged / Energy'] === 0 && team.slotsFilled >= 2) {
    recs.push('Add at least one high-Energy-Projection fighter to balance close-range pressure with ranged versatility.');
  }
  if (composition['Intelligence / Tactical'] === 0 && team.slotsFilled >= 2) {
    recs.push('Consider adding a movie strategist/scientist character to strengthen the Intelligence dimension.');
  }
  if (chemistry.sharedGroups.length === 0 && team.slotsFilled >= 2) {
    recs.push('Pairing 2+ characters from the same theatrical affiliation boosts the Team Synergy factor (+8 pts per pair, up to +24).');
  }
  if (team.purseRemaining > team.startingPurse * 0.4 && team.slotsFilled < team.maxSlots) {
    recs.push('Significant unspent purse remained — deploying more budget on S/A-tier anchors can raise the 70%-weighted attribute average.');
  }
  if (recs.length === 0) {
    recs.push('Balanced roster construction with filled slots, strong attribute floor, and solid movie chemistry. Focus on snagging high-efficiency mid-round bargains to widen margins.');
  }
  return recs;
}
