import type {
  AuctionStats,
  CharacterRecord,
  ChampionshipResultsPayload,
  RoomPlayerSnapshot,
  RoomStateSnapshot,
  SpecialAward,
  TeamScoreBreakdown,
} from './types.ts';
import { formatAmount, roundMoney } from './format.ts';

export const SCORING_METHODOLOGY = [
  'Mean Character Attributes (70%): Average of Strength, Speed, Durability, Intelligence, Energy Projection, and Combat Skills across all characters won by the player.',
  'Team Synergy (15%): Base 50 for rosters of 2+ characters, +8 per pair sharing a team affiliation (max +24), +6 per distinct movie universe (max +18), and +8 for combining Hero with Antihero, Villain, or Combatant roles (capped at 100).',
  'Slot Completion (10%): Percentage of assigned auction slots filled (filled slots ÷ room character slots × 100).',
  'Purse Efficiency (5%): Remaining unspent budget as a percentage of the equal starting purse.',
  'All ratings, smart-steal highlights, and matchup comparisons are game-generated assessments based on movie-established feats, not official Marvel statistics.',
];

function stdDev(values: number[]): number {
  if (!values.length) return 100;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function computeSynergy(roster: CharacterRecord[]): number {
  if (roster.length === 0) return 0;
  if (roster.length === 1) return 35;

  let score = 50;
  let teamPairs = 0;
  for (let i = 0; i < roster.length; i++) {
    for (let j = i + 1; j < roster.length; j++) {
      if (roster[i].teamAffiliation === roster[j].teamAffiliation) teamPairs++;
    }
  }
  score += Math.min(24, teamPairs * 8);

  const universes = new Set(roster.map((c) => c.universe));
  score += Math.min(18, universes.size * 6);

  const categories = new Set(roster.map((c) => c.category));
  if (categories.has('Hero') && categories.size >= 2) score += 8;

  return Math.min(100, Math.round(score));
}

export function computeChampionshipResults(
  room: RoomStateSnapshot['room'],
  players: RoomPlayerSnapshot[],
  charactersMap: Map<string, CharacterRecord>,
  purchaseRows: Array<{
    id: number;
    playerId: number;
    characterId: string;
    purchasePrice: number;
    allocationType?: 'auction' | 'auto_allocated';
    purchasedAt: string;
    roundNumber?: number | null;
    startingPrice?: number | null;
    bidCount?: number | null;
  }>,
  extraMeta?: {
    unsoldCount?: number;
    totalBidsPlaced?: number;
    mostActiveBidder?: string | null;
    mostActiveBidCount?: number;
    totalRounds?: number;
    unsoldCharacters?: AuctionStats['unsoldCharacters'];
  },
): ChampionshipResultsPayload {
  const playerMap = new Map<number, RoomPlayerSnapshot>();
  players.forEach((p) => playerMap.set(p.id, p));

  const teams: TeamScoreBreakdown[] = players.map((p) => {
    const myPurchases = purchaseRows
      .filter((row) => row.playerId === p.id)
      .map((row) => {
        const character = charactersMap.get(row.characterId);
        return character
          ? {
              character,
              purchasePrice: row.purchasePrice,
              allocationType: row.allocationType ?? ('auction' as const),
              purchasedAt: row.purchasedAt,
            }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => a.character.globalRank - b.character.globalRank);

    const rosterChars = myPurchases.map((m) => m.character);
    const count = rosterChars.length;

    const avg = (
      key: keyof Pick<
        CharacterRecord,
        'strength' | 'speed' | 'durability' | 'intelligence' | 'energyProjection' | 'combatSkills'
      >,
    ) => {
      if (count === 0) return 0;
      return roundMoney(rosterChars.reduce((acc, c) => acc + c[key], 0) / count);
    };

    const avgAttributes = {
      strength: avg('strength'),
      speed: avg('speed'),
      durability: avg('durability'),
      intelligence: avg('intelligence'),
      energyProjection: avg('energyProjection'),
      combatSkills: avg('combatSkills'),
    };

    const attrValues = Object.values(avgAttributes);
    const meanAttributeScore = count
      ? roundMoney(attrValues.reduce((a, b) => a + b, 0) / attrValues.length)
      : 0;
    const synergyScore = computeSynergy(rosterChars);
    const slotCompletionScore = room.characterSlots > 0 ? roundMoney((count / room.characterSlots) * 100) : 0;
    const purseEfficiencyScore =
      room.startingPurse > 0 ? roundMoney((p.purseRemaining / room.startingPurse) * 100) : 0;

    const championshipIndex = roundMoney(
      meanAttributeScore * 0.7 +
        synergyScore * 0.15 +
        slotCompletionScore * 0.1 +
        purseEfficiencyScore * 0.05,
    );

    return {
      playerId: p.id,
      displayName: p.displayName,
      avatarColor: p.avatarColor,
      rank: 0,
      startingPurse: room.startingPurse,
      totalSpent: p.totalSpent,
      purseRemaining: p.purseRemaining,
      slotsFilled: count,
      maxSlots: room.characterSlots,
      avgAttributes,
      meanAttributeScore,
      synergyScore,
      slotCompletionScore,
      purseEfficiencyScore,
      championshipIndex,
      attributeBalanceStdDev: count ? roundMoney(stdDev(attrValues)) : 100,
      highestRankedCharacter: myPurchases.length ? myPurchases[0] : null,
      roster: myPurchases,
    };
  });

  teams.sort((a, b) => {
    if (b.championshipIndex !== a.championshipIndex) return b.championshipIndex - a.championshipIndex;
    if (b.slotsFilled !== a.slotsFilled) return b.slotsFilled - a.slotsFilled;
    return b.purseRemaining - a.purseRemaining;
  });

  teams.forEach((team, idx) => {
    team.rank = idx + 1;
  });

  const awards: SpecialAward[] = [];
  const teamsWithRoster = teams.filter((t) => t.slotsFilled > 0);

  if (teams.length > 0 && teams[0].slotsFilled > 0) {
    awards.push({
      id: 'champion',
      title: 'Champion',
      winnerName: teams[0].displayName,
      winnerPlayerId: teams[0].playerId,
      detail: 'Highest overall Championship Index',
      valueLabel: `${teams[0].championshipIndex.toFixed(1)} pts`,
    });
  }

  let mostExpensive: { player: RoomPlayerSnapshot; character: CharacterRecord; price: number } | null = null;
  let smartest: { player: RoomPlayerSnapshot; character: CharacterRecord; price: number; valueRatio: number } | null = null;
  let totalSpentAll = 0;

  for (const row of purchaseRows) {
    totalSpentAll += row.purchasePrice;
    const player = playerMap.get(row.playerId);
    const character = charactersMap.get(row.characterId);
    if (!player || !character) continue;
    if (!mostExpensive || row.purchasePrice > mostExpensive.price) {
      mostExpensive = { player, character, price: row.purchasePrice };
    }
    const charMean =
      (character.strength +
        character.speed +
        character.durability +
        character.intelligence +
        character.energyProjection +
        character.combatSkills) /
      6;
    const ratio = charMean / Math.max(0.5, row.purchasePrice);
    if (!smartest || ratio > smartest.valueRatio) {
      smartest = { player, character, price: row.purchasePrice, valueRatio: ratio };
    }
  }

  if (mostExpensive) {
    awards.push({
      id: 'most-expensive',
      title: 'Most Expensive Purchase',
      winnerName: mostExpensive.player.displayName,
      winnerPlayerId: mostExpensive.player.id,
      detail: mostExpensive.character.name,
      valueLabel: formatAmount(mostExpensive.price, room.currencySymbol, room.displayUnit),
    });
  }

  if (smartest) {
    awards.push({
      id: 'smartest-purchase',
      title: 'Smartest Purchase',
      winnerName: smartest.player.displayName,
      winnerPlayerId: smartest.player.id,
      detail: `${smartest.character.name} (${formatAmount(smartest.price, room.currencySymbol, room.displayUnit)})`,
      valueLabel: `${smartest.valueRatio.toFixed(1)} value ratio`,
    });
  }

  if (teamsWithRoster.length > 0) {
    const balanced = [...teamsWithRoster].sort((a, b) => a.attributeBalanceStdDev - b.attributeBalanceStdDev)[0];
    awards.push({
      id: 'best-balanced',
      title: 'Best Balanced Team',
      winnerName: balanced.displayName,
      winnerPlayerId: balanced.playerId,
      detail: 'Lowest spread across the six core attributes',
      valueLabel: `±${balanced.attributeBalanceStdDev.toFixed(1)} spread`,
    });

    const synergy = [...teamsWithRoster].sort((a, b) => b.synergyScore - a.synergyScore)[0];
    awards.push({
      id: 'best-synergy',
      title: 'Best Team Synergy',
      winnerName: synergy.displayName,
      winnerPlayerId: synergy.playerId,
      detail: 'Strongest team affiliation, universe reach & role mix',
      valueLabel: `${synergy.synergyScore} synergy`,
    });

    const ranked = [...teamsWithRoster]
      .filter((t) => t.highestRankedCharacter)
      .sort((a, b) => a.highestRankedCharacter!.character.globalRank - b.highestRankedCharacter!.character.globalRank)[0];
    if (ranked?.highestRankedCharacter) {
      awards.push({
        id: 'highest-ranked',
        title: 'Highest-Ranked Character',
        winnerName: ranked.displayName,
        winnerPlayerId: ranked.playerId,
        detail: ranked.highestRankedCharacter.character.name,
        valueLabel: `Rank #${ranked.highestRankedCharacter.character.globalRank}`,
      });
    }

    const bigSpender = [...teamsWithRoster].sort((a, b) => b.totalSpent - a.totalSpent)[0];
    awards.push({
      id: 'biggest-spender',
      title: 'Biggest Spender',
      winnerName: bigSpender.displayName,
      winnerPlayerId: bigSpender.playerId,
      detail: 'Largest share of starting purse deployed',
      valueLabel: formatAmount(bigSpender.totalSpent, room.currencySymbol, room.displayUnit),
    });

    const purseStrategy = [...teamsWithRoster].sort((a, b) => b.purseRemaining - a.purseRemaining)[0];
    awards.push({
      id: 'purse-strategy',
      title: 'Best Budget Strategy',
      winnerName: purseStrategy.displayName,
      winnerPlayerId: purseStrategy.playerId,
      detail: `${purseStrategy.slotsFilled}/${purseStrategy.maxSlots} slots filled with reserves kept`,
      valueLabel: formatAmount(purseStrategy.purseRemaining, room.currencySymbol, room.displayUnit),
    });
  }

  const purchaseHistory = purchaseRows
    .map((row) => {
      const player = playerMap.get(row.playerId);
      const character = charactersMap.get(row.characterId);
      if (!player || !character) return null;
      return {
        id: row.id,
        playerName: player.displayName,
        characterName: character.name,
        characterId: character.id,
        tier: character.tier,
        purchasePrice: row.purchasePrice,
        allocationType: row.allocationType ?? ('auction' as const),
        purchasedAt: row.purchasedAt,
        roundNumber: row.roundNumber ?? null,
        startingPrice: row.startingPrice ?? null,
        bidCount: row.bidCount ?? null,
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .sort((a, b) => new Date(b.purchasedAt).getTime() - new Date(a.purchasedAt).getTime());

  const stats: AuctionStats = {
    totalSpent: roundMoney(totalSpentAll),
    averagePrice: purchaseRows.length ? roundMoney(totalSpentAll / purchaseRows.length) : 0,
    highestBid: mostExpensive?.price ?? 0,
    mostExpensiveCharacter: mostExpensive?.character.name ?? null,
    mostExpensiveWinner: mostExpensive?.player.displayName ?? null,
    unsoldCount: extraMeta?.unsoldCount ?? 0,
    totalBidsPlaced: extraMeta?.totalBidsPlaced ?? 0,
    mostActiveBidder: extraMeta?.mostActiveBidder ?? null,
    mostActiveBidCount: extraMeta?.mostActiveBidCount ?? 0,
    smartestSteal: smartest
      ? {
          characterName: smartest.character.name,
          playerName: smartest.player.displayName,
          price: smartest.price,
          globalRank: smartest.character.globalRank,
        }
      : null,
    totalRounds: extraMeta?.totalRounds,
    unsoldCharacters: extraMeta?.unsoldCharacters,
  };

  return {
    room,
    leaderboard: teams,
    awards,
    stats,
    methodology: SCORING_METHODOLOGY,
    purchaseHistory,
  };
}
