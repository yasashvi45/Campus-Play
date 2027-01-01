import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  Check,
  Crown,
  History,
  LayoutDashboard,
  Share2,
  Shield,
  ShoppingBag,
  Sparkles,
  Swords,
  Trophy,
  Users,
} from 'lucide-react';
import type { CharacterRecord, ChampionshipResultsPayload } from '../shared/types.ts';
import { buildChampionshipAnalytics } from '../shared/championshipAnalytics.ts';
import { ENGINE_NAME } from '../shared/movieIntelligence.ts';
import { formatAmount, roundMoney } from '../shared/format.ts';
import { soundEngine } from '../lib/sound.ts';
import { HeadToHeadSection } from '../components/results/HeadToHeadSection.tsx';
import { TeamDetailPage, TeamStrengthsPage } from '../components/results/TeamAnalysisSection.tsx';
import { BestBuysPage, PurchaseHistoryPage } from '../components/results/PurchasesAwardsSection.tsx';
import { CharacterDossierModal } from '../components/results/CharacterDossierModal.tsx';

type ResultsTab = 'overview' | 'rankings' | 'battles' | 'strengths' | 'buys' | 'team' | 'history';

const VALID_TABS: ResultsTab[] = ['overview', 'rankings', 'battles', 'strengths', 'buys', 'team', 'history'];

const PAGE_NAV: Array<{ id: ResultsTab; label: string; short: string; icon: typeof Crown }> = [
  { id: 'overview', label: 'Overview', short: 'Overview', icon: LayoutDashboard },
  { id: 'rankings', label: 'Team Rankings', short: 'Rankings', icon: Trophy },
  { id: 'battles', label: '1v1 Battles', short: '1v1', icon: Swords },
  { id: 'strengths', label: 'Strengths', short: 'Strengths', icon: Shield },
  { id: 'buys', label: 'Best Buys', short: 'Best Buys', icon: ShoppingBag },
  { id: 'team', label: 'Team Reports', short: 'Team', icon: Users },
  { id: 'history', label: 'History & Stats', short: 'History', icon: History },
];

function readInitialTab(): ResultsTab {
  if (typeof window === 'undefined') return 'overview';
  const param = new URLSearchParams(window.location.search).get('tab');
  return param && VALID_TABS.includes(param as ResultsTab) ? (param as ResultsTab) : 'overview';
}

function readInitialTeamId(): number | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('teamId');
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function syncUrlTab(tab: ResultsTab, teamId: number | null) {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('tab', tab);
    if (tab === 'team' && teamId) {
      url.searchParams.set('teamId', String(teamId));
    } else {
      url.searchParams.delete('teamId');
    }
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore history API restrictions
  }
}

interface ResultsViewProps {
  results: ChampionshipResultsPayload;
  isHost: boolean;
  onBackToRooms: () => void;
  onArchiveRoom: () => Promise<void>;
}

export function ResultsView({
  results,
  isHost,
  onBackToRooms,
  onArchiveRoom,
}: ResultsViewProps) {
  const { room, stats, purchaseHistory } = results;
  const analytics = useMemo(() => buildChampionshipAnalytics(results), [results]);
  const { rankings } = analytics;
  const champion = rankings[0] ?? null;
  const runnerUp = rankings[1] ?? null;

  const [activeTab, setActiveTab] = useState<ResultsTab>(() => readInitialTab());
  const [selectedTeamId, setSelectedTeamId] = useState<number | null>(
    () => readInitialTeamId() ?? rankings[0]?.playerId ?? null,
  );
  const [archiving, setArchiving] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [inspectChar, setInspectChar] = useState<CharacterRecord | null>(null);

  useEffect(() => {
    if (soundEngine.canTriggerEvent('champion_fanfare', room.id, 4000)) {
      soundEngine.playChampion();
    }
  }, [room.id]);

  useEffect(() => {
    if (!selectedTeamId && rankings[0]) {
      setSelectedTeamId(rankings[0].playerId);
    }
  }, [rankings, selectedTeamId]);

  useEffect(() => {
    syncUrlTab(activeTab, selectedTeamId);
  }, [activeTab, selectedTeamId]);

  const navigateTab = (tab: ResultsTab, teamId?: number) => {
    if (teamId) setSelectedTeamId(teamId);
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openTeamDetail = (playerId: number) => {
    setSelectedTeamId(playerId);
    setActiveTab('team');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(analytics.shareableSummary);
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2400);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = analytics.shareableSummary;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopiedSummary(true);
        window.setTimeout(() => setCopiedSummary(false), 2400);
      } finally {
        document.body.removeChild(ta);
      }
    }
  };

  // Overview headline metrics derived purely from real auction data
  const totalRemainingPurse = useMemo(
    () => roundMoney(rankings.reduce((acc, r) => acc + r.purseRemaining, 0)),
    [rankings],
  );
  const highestRatedTeam = useMemo(
    () =>
      rankings.filter((r) => r.slotsFilled > 0).sort((a, b) => b.meanAttributeScore - a.meanAttributeScore)[0] ??
      null,
    [rankings],
  );
  const bestStrategyTeam = useMemo(
    () =>
      rankings.filter((r) => r.slotsFilled > 0).sort((a, b) => b.strategyScore - a.strategyScore)[0] ?? null,
    [rankings],
  );
  const bestPurchaseCard = useMemo(
    () =>
      analytics.purchaseAwards.find((c) => c.id === 'best-value') ??
      analytics.purchaseAwards.find((c) => c.id === 'best-overall') ??
      null,
    [analytics.purchaseAwards],
  );
  const mvpCharacter = useMemo(() => {
    const all = analytics.teamReports.flatMap((r) =>
      r.members.map((m) => ({ m, teamName: r.team.displayName })),
    );
    if (all.length === 0) return null;
    return all.sort((a, b) => b.m.overallRating - a.m.overallRating)[0];
  }, [analytics.teamReports]);

  return (
    <div className="max-w-[1280px] mx-auto w-full px-4 sm:px-8 py-6 sm:py-8 space-y-6 animate-page-in min-w-0">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onBackToRooms}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#141D32] border border-white/10 text-xs font-medium text-[#A0A9BC] hover:text-[#F5F6FA] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Rooms
          </button>
          {activeTab !== 'overview' && (
            <button
              type="button"
              onClick={() => navigateTab('overview')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#9B6DFF]/18 border border-[#9B6DFF]/40 text-xs font-semibold text-[#CBB2FF] hover:bg-[#9B6DFF]/28 cursor-pointer"
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              Back to Overview
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopySummary()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#141D32] border border-[#32D5F5]/35 text-xs font-semibold text-[#32D5F5] hover:bg-[#32D5F5]/12 transition-colors cursor-pointer"
          >
            {copiedSummary ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
            {copiedSummary ? 'Summary Copied!' : 'Share Summary'}
          </button>

          {isHost && room.status === 'COMPLETED' && (
            <button
              type="button"
              disabled={archiving}
              onClick={async () => {
                setArchiving(true);
                try {
                  await onArchiveRoom();
                } finally {
                  setArchiving(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#141D32] border border-white/12 text-xs font-semibold text-[#A0A9BC] hover:text-[#F5F6FA] disabled:opacity-50 cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5" />
              {archiving ? 'Archiving...' : 'Archive Room'}
            </button>
          )}
        </div>
      </div>

      {/* 7-Page Championship Centre Navigation */}
      <nav
        aria-label="Championship Centre pages"
        className="sticky top-16 z-30 -mx-4 sm:mx-0 px-4 sm:px-2 py-2 bg-[#070914]/94 backdrop-blur-md border-y sm:border border-white/10 sm:rounded-xl overflow-x-auto no-scrollbar"
      >
        <div className="flex items-center gap-1.5 min-w-max">
          {PAGE_NAV.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#9B6DFF] text-white shadow-sm'
                    : 'text-[#A0A9BC] hover:text-[#F5F6FA] hover:bg-white/6'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{item.label}</span>
                <span className="sm:hidden">{item.short}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* ==================== PAGE 1: CHAMPIONSHIP OVERVIEW ==================== */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="rounded-3xl bg-gradient-to-br from-[#141D32] via-[#0D1324] to-[#1A1328] border border-[#E8BD64]/35 p-6 sm:p-9 space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-2.5 max-w-2xl">
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono uppercase tracking-[0.16em] text-[#E8BD64]">
                  <Crown className="w-4 h-4" />
                  <span>Championship Centre · {room.roomCode}</span>
                  {room.status === 'ARCHIVED' && (
                    <span className="px-2 py-0.5 rounded bg-white/10 text-[#CBD5E1] text-[10px]">
                      Archived
                    </span>
                  )}
                </div>
                <h1 className="font-display text-4xl sm:text-6xl font-bold text-[#F5F6FA] leading-[0.98] break-words">
                  {champion ? champion.displayName : room.roomName}
                </h1>
                <p className="text-sm text-[#CBD5E1] leading-relaxed">
                  {champion
                    ? runnerUp
                      ? `${champion.displayName} claims ${room.roomName} with ${champion.championshipIndex} Index pts, ahead of runner-up ${runnerUp.displayName} (${runnerUp.championshipIndex} pts) across ${rankings.length} competing squads.`
                      : `${champion.displayName} tops ${room.roomName} with a ${champion.championshipIndex} Championship Index.`
                    : `${room.roomName} — Championship results summary.`}
                </p>
              </div>

              {champion && (
                <div className="grid grid-cols-2 gap-2.5 shrink-0 min-w-[240px]">
                  <div className="rounded-2xl bg-[#070914]/75 border border-[#E8BD64]/40 px-4 py-3 text-center">
                    <div className="text-[9px] font-mono uppercase tracking-wider text-[#E8BD64]">Champion</div>
                    <div className="font-mono text-2xl font-extrabold text-[#E8BD64] mt-0.5">
                      {champion.championshipIndex}
                    </div>
                    <div className="text-[11px] text-[#CBD5E1] truncate">{champion.displayName}</div>
                  </div>
                  <div className="rounded-2xl bg-[#070914]/75 border border-white/12 px-4 py-3 text-center">
                    <div className="text-[9px] font-mono uppercase tracking-wider text-[#A0A9BC]">Runner-Up</div>
                    <div className="font-mono text-2xl font-extrabold text-[#32D5F5] mt-0.5">
                      {runnerUp ? runnerUp.championshipIndex : '—'}
                    </div>
                    <div className="text-[11px] text-[#CBD5E1] truncate">
                      {runnerUp ? runnerUp.displayName : 'Single team'}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Key Room Stats Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-4 border-t border-white/10">
              {[
                { label: 'Teams', value: String(rankings.length), color: '#F5F6FA' },
                { label: 'Fighters Sold', value: String(purchaseHistory.length), color: '#36D399' },
                {
                  label: 'Total Spend',
                  value: formatAmount(stats.totalSpent, room.currencySymbol, room.displayUnit),
                  color: '#E8BD64',
                },
                {
                  label: 'Remaining Purse',
                  value: formatAmount(totalRemainingPurse, room.currencySymbol, room.displayUnit),
                  color: '#32D5F5',
                },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-xl bg-[#070914]/60 border border-white/8 p-3 text-center"
                >
                  <div className="font-mono text-lg sm:text-xl font-bold truncate" style={{ color: kpi.color }}>
                    {kpi.value}
                  </div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#8E9BB4] mt-0.5">
                    {kpi.label}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Championship Highlights */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-[#0D1324] border border-white/10 p-4 space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#32D5F5] font-semibold">
                Highest-Rated Team
              </div>
              <div className="font-display text-xl font-bold text-[#F5F6FA] truncate">
                {highestRatedTeam ? highestRatedTeam.displayName : '—'}
              </div>
              <div className="text-xs font-mono text-[#A0A9BC]">
                {highestRatedTeam ? `${highestRatedTeam.meanAttributeScore} avg attributes` : 'No roster data'}
              </div>
            </div>

            <div className="rounded-2xl bg-[#0D1324] border border-white/10 p-4 space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#E8BD64] font-semibold">
                Best Purchase
              </div>
              <div className="font-display text-xl font-bold text-[#F5F6FA] truncate">
                {bestPurchaseCard ? bestPurchaseCard.characterName : '—'}
              </div>
              <div className="text-xs text-[#A0A9BC] truncate">
                {bestPurchaseCard ? `${bestPurchaseCard.teamName} · ${bestPurchaseCard.priceLabel}` : 'No purchases yet'}
              </div>
            </div>

            <div className="rounded-2xl bg-[#0D1324] border border-white/10 p-4 space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#36D399] font-semibold">
                Auction MVP
              </div>
              <div className="font-display text-xl font-bold text-[#F5F6FA] truncate">
                {mvpCharacter ? mvpCharacter.m.character.name : '—'}
              </div>
              <div className="text-xs text-[#A0A9BC] truncate">
                {mvpCharacter ? `${mvpCharacter.m.overallRating} AVG · ${mvpCharacter.teamName}` : 'No fighters sold'}
              </div>
            </div>

            <div className="rounded-2xl bg-[#0D1324] border border-white/10 p-4 space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#CBB2FF] font-semibold">
                Best Strategy
              </div>
              <div className="font-display text-xl font-bold text-[#F5F6FA] truncate">
                {bestStrategyTeam ? bestStrategyTeam.displayName : '—'}
              </div>
              <div className="text-xs font-mono text-[#A0A9BC]">
                {bestStrategyTeam ? `${bestStrategyTeam.strategyScore}/100 strategy` : 'No roster data'}
              </div>
            </div>
          </div>

          {/* Dedicated Page Navigation Cards */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-mono uppercase tracking-[0.16em] text-[#A0A9BC] font-semibold">
                Explore Championship Pages
              </h2>
              <span className="inline-flex items-center gap-1 text-[11px] text-[#8E9BB4]">
                <Sparkles className="w-3.5 h-3.5 text-[#CBB2FF]" />
                {ENGINE_NAME}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {[
                {
                  tab: 'rankings' as ResultsTab,
                  title: 'Final Team Rankings',
                  desc: 'Full Index breakdown, mean attributes, synergy, slot completion, efficiency, and tie-breakers.',
                  accent: '#E8BD64',
                  icon: Trophy,
                },
                {
                  tab: 'battles' as ResultsTab,
                  title: 'One-versus-One Battles',
                  desc: `Compare any two teams, inspect the tournament matrix, and read all ${analytics.expectedPairingCount} unique matchups.`,
                  accent: '#32D5F5',
                  icon: Swords,
                },
                {
                  tab: 'strengths' as ResultsTab,
                  title: 'Strengths & Weaknesses',
                  desc: 'Category leaders for all six attributes, balance rankings, and exploitable team gaps.',
                  accent: '#9B6DFF',
                  icon: Shield,
                },
                {
                  tab: 'buys' as ResultsTab,
                  title: 'Best Auction Buys',
                  desc: 'Top picks, bargains, overpays, attribute winners, late-round steals, and unsold opportunities.',
                  accent: '#36D399',
                  icon: ShoppingBag,
                },
                {
                  tab: 'team' as ResultsTab,
                  title: 'Team Detail Reports',
                  desc: 'Individual squads, compositions, recommendations, and expandable 14-point movie dossiers.',
                  accent: '#FFAA52',
                  icon: Users,
                },
                {
                  tab: 'history' as ResultsTab,
                  title: 'Purchase History & Stats',
                  desc: 'Searchable transaction log, room-wide stats, and transparent 70/15/10/5 scoring formulas.',
                  accent: '#CBD5E1',
                  icon: History,
                },
              ].map((card) => {
                const Icon = card.icon;
                return (
                  <button
                    key={card.tab}
                    type="button"
                    onClick={() => navigateTab(card.tab)}
                    className="text-left rounded-2xl bg-[#0D1324] border border-white/10 hover:border-white/25 hover:bg-[#11192E] p-5 flex flex-col gap-2.5 transition-all cursor-pointer group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Icon className="w-5 h-5" style={{ color: card.accent }} />
                      <ArrowRight className="w-4 h-4 text-[#8E9BB4] group-hover:translate-x-0.5 transition-transform" />
                    </div>
                    <div className="font-display text-xl font-bold text-[#F5F6FA]">{card.title}</div>
                    <p className="text-xs text-[#A0A9BC] leading-relaxed">{card.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ==================== PAGE 2: FINAL TEAM RANKINGS ==================== */}
      {activeTab === 'rankings' && (
        <section className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#E8BD64] mb-1">
                {analytics.hasTies ? 'Tie-Breaker Applied · Click Any Team for Full Report' : 'Click Any Team for Full Detail Report'}
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F5F6FA] flex items-center gap-2.5">
                <Trophy className="w-7 h-7 text-[#E8BD64]" />
                Final Team Rankings
              </h2>
            </div>
            <span className="text-[11px] text-[#A0A9BC]">
              70% Attributes · 15% Synergy · 10% Slot Fill · 5% Efficiency
            </span>
          </div>

          {/* Mobile Compact Cards */}
          <div className="grid grid-cols-1 gap-3 lg:hidden">
            {rankings.map((team) => (
              <button
                key={team.playerId}
                type="button"
                onClick={() => openTeamDetail(team.playerId)}
                className={`text-left rounded-2xl bg-[#0D1324] border p-4 space-y-3 cursor-pointer ${
                  team.rank === 1 ? 'border-[#E8BD64]/45' : 'border-white/10'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-8 h-8 rounded-lg flex items-center justify-center font-mono text-sm font-bold text-[#070914] shrink-0"
                      style={{ backgroundColor: team.avatarColor }}
                    >
                      #{team.rank}
                    </span>
                    <div className="min-w-0">
                      <div className="font-display text-xl font-bold text-[#F5F6FA] truncate leading-none">
                        {team.displayName}
                      </div>
                      <div className="text-[11px] text-[#A0A9BC] mt-1">
                        {team.slotsFilled}/{team.maxSlots} fighters · {team.synergyScore} syn · {team.slotCompletionScore}% fill
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-xl font-extrabold text-[#E8BD64]">
                      {team.championshipIndex}
                    </div>
                    <div className="text-[10px] font-mono text-[#8E9BB4]">INDEX</div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-[11px] bg-[#141D32]/70 rounded-xl p-2.5 font-mono">
                  <div>
                    <span className="text-[#8E9BB4] block text-[9px]">AVG ATTR</span>
                    <span className="text-[#32D5F5]">{team.meanAttributeScore}</span>
                  </div>
                  <div>
                    <span className="text-[#8E9BB4] block text-[9px]">SPENT</span>
                    <span className="text-[#F5F6FA]">
                      {formatAmount(team.totalSpent, room.currencySymbol, room.displayUnit)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#8E9BB4] block text-[9px]">LEFT</span>
                    <span className="text-[#36D399]">
                      {formatAmount(team.purseRemaining, room.currencySymbol, room.displayUnit)}
                    </span>
                  </div>
                </div>

                <div className="text-xs text-[#CBD5E1] space-y-1">
                  <div>
                    <span className="text-[#36D399] font-semibold">Best:</span> {team.bestAttribute.label} ({team.bestAttribute.value}) ·{' '}
                    <span className="text-[#FF8A9B] font-semibold">Weakest:</span> {team.weakestAttribute.label} ({team.weakestAttribute.value})
                  </div>
                  <p className="text-[11px] text-[#A0A9BC]">{team.rankingExplanation}</p>
                  {team.tieBreakerNote && (
                    <p className="text-[11px] text-[#E8BD64]">{team.tieBreakerNote}</p>
                  )}
                </div>
              </button>
            ))}
          </div>

          {/* Desktop Complete Table */}
          <div className="hidden lg:block rounded-2xl bg-[#0D1324] border border-white/10 overflow-x-auto clean-scroll">
            <table className="w-full text-left border-collapse min-w-[1040px]">
              <thead>
                <tr className="border-b border-white/10 text-[11px] font-semibold text-[#8E9BB4]">
                  <th className="py-3.5 px-4">Rank · Team & Reason</th>
                  <th className="py-3.5 px-2.5 text-right">Index</th>
                  <th className="py-3.5 px-2.5 text-right">Attrs</th>
                  <th className="py-3.5 px-2.5 text-right">Synergy</th>
                  <th className="py-3.5 px-2.5 text-center">Fill</th>
                  <th className="py-3.5 px-2.5 text-right">Eff.</th>
                  <th className="py-3.5 px-2.5 text-right">Spent</th>
                  <th className="py-3.5 px-2.5 text-right">Remaining</th>
                  <th className="py-3.5 px-3">Best / Weakest</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6 text-xs">
                {rankings.map((team) => (
                  <tr
                    key={team.playerId}
                    onClick={() => openTeamDetail(team.playerId)}
                    className="hover:bg-[#141D32]/65 transition-colors align-top cursor-pointer"
                  >
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="w-7 h-7 rounded-lg flex items-center justify-center font-mono text-xs font-bold text-[#070914] shrink-0"
                          style={{ backgroundColor: team.avatarColor }}
                        >
                          #{team.rank}
                        </span>
                        <div>
                          <div className="font-semibold text-sm text-[#F5F6FA] hover:text-[#32D5F5]">
                            {team.displayName}
                          </div>
                          <div className="text-[11px] text-[#A0A9BC] max-w-[290px]">
                            {team.rankingExplanation}
                          </div>
                          {team.tieBreakerNote && (
                            <div className="text-[10px] text-[#E8BD64] mt-0.5">{team.tieBreakerNote}</div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-2.5 text-right font-mono text-base font-extrabold text-[#E8BD64]">
                      {team.championshipIndex}
                    </td>
                    <td className="py-3.5 px-2.5 text-right font-mono text-[#32D5F5]">
                      {team.meanAttributeScore}
                    </td>
                    <td className="py-3.5 px-2.5 text-right font-mono text-[#CBB2FF]">
                      {team.synergyScore}
                    </td>
                    <td className="py-3.5 px-2.5 text-center font-mono text-[#CBD5E1]">
                      {team.slotsFilled}/{team.maxSlots}
                    </td>
                    <td className="py-3.5 px-2.5 text-right font-mono text-[#36D399]">
                      {team.purseEfficiencyScore}%
                    </td>
                    <td className="py-3.5 px-2.5 text-right font-mono text-[#F5F6FA]">
                      {formatAmount(team.totalSpent, room.currencySymbol, room.displayUnit)}
                    </td>
                    <td className="py-3.5 px-2.5 text-right font-mono text-[#36D399]">
                      {formatAmount(team.purseRemaining, room.currencySymbol, room.displayUnit)}
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="text-[#36D399] font-medium">
                        {team.bestAttribute.short} {team.bestAttribute.value}
                      </div>
                      <div className="text-[#FF8A9B] text-[11px]">
                        {team.weakestAttribute.short} {team.weakestAttribute.value}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ==================== PAGE 3: ONE-VERSUS-ONE BATTLES ==================== */}
      {activeTab === 'battles' && (
        <HeadToHeadSection
          rankings={rankings}
          matchups={analytics.matchups}
          expectedPairingCount={analytics.expectedPairingCount}
          matrix={analytics.matrix}
          teamReports={analytics.teamReports}
          onSelectTeamDetail={openTeamDetail}
        />
      )}

      {/* ==================== PAGE 4: TEAM STRENGTH & WEAKNESS ==================== */}
      {activeTab === 'strengths' && (
        <TeamStrengthsPage
          reports={analytics.teamReports}
          onSelectTeamDetail={openTeamDetail}
        />
      )}

      {/* ==================== PAGE 5: BEST AUCTION BUYS ==================== */}
      {activeTab === 'buys' && (
        <BestBuysPage
          purchaseAwards={analytics.purchaseAwards}
          lateRoundSteal={analytics.lateRoundSteal}
          improvedAwards={analytics.improvedAwards}
          missedOpportunities={analytics.missedOpportunities}
          bestActualPickSummary={analytics.bestActualPickSummary}
          dataLimitations={analytics.dataLimitations}
        />
      )}

      {/* ==================== PAGE 6: TEAM DETAIL REPORTS ==================== */}
      {activeTab === 'team' && (
        <TeamDetailPage
          reports={analytics.teamReports}
          selectedTeamId={selectedTeamId}
          onSelectTeam={(id) => setSelectedTeamId(id)}
          currencySymbol={room.currencySymbol}
          displayUnit={room.displayUnit}
          onInspectCharacter={setInspectChar}
        />
      )}

      {/* ==================== PAGE 7: PURCHASE HISTORY & STATISTICS ==================== */}
      {activeTab === 'history' && (
        <PurchaseHistoryPage
          results={results}
          intelligenceBullets={analytics.intelligenceBullets}
          dataLimitations={analytics.dataLimitations}
        />
      )}

      {/* Local Movie Intelligence Engine 14-Point Character Dossier Modal */}
      {inspectChar && (
        <CharacterDossierModal
          character={inspectChar}
          roomId={room.id}
          currencySymbol={room.currencySymbol}
          displayUnit={room.displayUnit}
          onClose={() => setInspectChar(null)}
        />
      )}
    </div>
  );
}
