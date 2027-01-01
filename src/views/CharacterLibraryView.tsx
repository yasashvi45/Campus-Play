import { useEffect, useMemo, useState } from 'react';
import { Search, Scale, X, ChevronDown, ChevronUp, FileCheck2, ShieldCheck } from 'lucide-react';
import type {
  CharacterCategory,
  CharacterCompletenessReport,
  CharacterRecord,
  CharacterTier,
} from '../shared/types.ts';
import { apiRequest } from '../lib/api.ts';
import { CharacterCard3D } from '../components/CharacterCard3D.tsx';
import { RadarChart } from '../components/RadarChart.tsx';
import { PremiumSelect } from '../components/PremiumSelect.tsx';
import { AdminCharacterManager } from '../components/AdminCharacterManager.tsx';

interface CharacterLibraryViewProps {
  characters: CharacterRecord[];
  loading: boolean;
  isAdmin?: boolean;
  onCatalogUpdated?: () => Promise<void> | void;
}

const CATEGORIES: Array<'ALL' | CharacterCategory> = ['ALL', 'Hero', 'Villain', 'Antihero', 'Combatant'];
const TIERS: Array<'ALL' | CharacterTier> = ['ALL', 'S', 'A', 'B', 'C'];

const COMPARE_ATTRS: Array<{
  key: keyof Pick<
    CharacterRecord,
    'strength' | 'speed' | 'durability' | 'intelligence' | 'energyProjection' | 'combatSkills'
  >;
  label: string;
}> = [
  { key: 'strength', label: 'Strength' },
  { key: 'speed', label: 'Speed' },
  { key: 'durability', label: 'Durability' },
  { key: 'intelligence', label: 'Intelligence' },
  { key: 'energyProjection', label: 'Energy Projection' },
  { key: 'combatSkills', label: 'Combat Skills' },
];

export function CharacterLibraryView({
  characters,
  loading,
  isAdmin = false,
  onCatalogUpdated,
}: CharacterLibraryViewProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'ALL' | CharacterCategory>('ALL');
  const [universe, setUniverse] = useState<string>('ALL');
  const [movieFilter, setMovieFilter] = useState<string>('ALL');
  const [tier, setTier] = useState<'ALL' | CharacterTier>('ALL');
  const [artworkFilter, setArtworkFilter] = useState<'ALL' | 'verified' | 'awaiting_artwork'>('ALL');
  const [sortBy, setSortBy] = useState<string>('rank');

  const [report, setReport] = useState<CharacterCompletenessReport | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);

  const [comparePair, setComparePair] = useState<CharacterRecord[]>([]);
  const [compareModalOpen, setCompareModalOpen] = useState(false);

  const refreshReport = () => {
    apiRequest<CharacterCompletenessReport>('/api/characters/report')
      .then((res) => setReport(res))
      .catch(() => {});
  };

  useEffect(() => {
    refreshReport();
  }, []);

  useEffect(() => {
    if (!compareModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCompareModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [compareModalOpen]);

  const universes = useMemo(
    () => ['ALL', ...Array.from(new Set(characters.map((c) => c.universe))).sort()],
    [characters],
  );

  const movies = useMemo(
    () =>
      [
        'ALL',
        ...Array.from(
          new Set(
            characters
              .filter((c) => universe === 'ALL' || c.universe === universe)
              .map((c) => c.movieTitle),
          ),
        ).sort(),
      ],
    [characters, universe],
  );

  const hasActiveFilters =
    Boolean(search.trim()) ||
    category !== 'ALL' ||
    universe !== 'ALL' ||
    movieFilter !== 'ALL' ||
    tier !== 'ALL' ||
    artworkFilter !== 'ALL';

  const resetFilters = () => {
    setSearch('');
    setCategory('ALL');
    setUniverse('ALL');
    setMovieFilter('ALL');
    setTier('ALL');
    setArtworkFilter('ALL');
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = characters.filter((c) => {
      if (category !== 'ALL' && c.category !== category) return false;
      if (universe !== 'ALL' && c.universe !== universe) return false;
      if (movieFilter !== 'ALL' && c.movieTitle !== movieFilter) return false;
      if (tier !== 'ALL' && c.tier !== tier) return false;
      if (artworkFilter !== 'ALL' && c.verificationStatus !== artworkFilter) return false;
      if (q) {
        const hay = [
          c.name,
          c.realName,
          c.movieTitle,
          c.universe,
          c.actor,
          c.teamAffiliation,
          ...c.aliases,
          ...c.powers,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    switch (sortBy) {
      case 'name':
        sorted.sort((a, b) => a.name.localeCompare(b.name));
        break;
      case 'movie':
        sorted.sort((a, b) => a.movieTitle.localeCompare(b.movieTitle));
        break;
      case 'tier': {
        const order = { S: 0, A: 1, B: 2, C: 3 };
        sorted.sort((a, b) => order[a.tier] - order[b.tier] || a.globalRank - b.globalRank);
        break;
      }
      case 'strength':
        sorted.sort((a, b) => b.strength - a.strength);
        break;
      case 'intelligence':
        sorted.sort((a, b) => b.intelligence - a.intelligence);
        break;
      case 'speed':
        sorted.sort((a, b) => b.speed - a.speed);
        break;
      case 'energyProjection':
        sorted.sort((a, b) => b.energyProjection - a.energyProjection);
        break;
      case 'combatSkills':
        sorted.sort((a, b) => b.combatSkills - a.combatSkills);
        break;
      default:
        sorted.sort((a, b) => a.globalRank - b.globalRank);
    }
    return sorted;
  }, [characters, search, category, universe, movieFilter, tier, artworkFilter, sortBy]);

  const toggleCompare = (char: CharacterRecord) => {
    setComparePair((prev) => {
      if (prev.some((c) => c.id === char.id)) {
        return prev.filter((c) => c.id !== char.id);
      }
      if (prev.length >= 2) {
        return [prev[1], char];
      }
      const next = [...prev, char];
      if (next.length === 2) setCompareModalOpen(true);
      return next;
    });
  };

  return (
    <div className="max-w-[1440px] mx-auto px-5 sm:px-8 py-10 animate-page-in space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-white/10">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#32D5F5] mb-1">
            Combat-Only Movie Roster
          </p>
          <h1 className="font-display text-4xl sm:text-5xl font-bold text-[#F5F6FA] leading-none">
            Character Library
          </h1>
          <p className="text-sm text-[#A0A9BC] mt-2">
            Tap any 3D card to inspect its movie intelligence file, or tap the scale icon to compare two fighters side by side.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setAdminOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E8BD64]/16 border border-[#E8BD64]/45 text-xs font-semibold text-[#E8BD64] hover:bg-[#E8BD64]/25 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Manage Database
            </button>
          )}
          {report && (
            <button
              type="button"
              onClick={() => setReportOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#141D32] border border-white/10 text-xs font-semibold text-[#F5F6FA] hover:border-[#32D5F5]/50 cursor-pointer"
            >
              <FileCheck2 className="w-3.5 h-3.5 text-[#32D5F5]" />
              Completeness Report
              {reportOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}
          <div className="text-sm font-mono tabular-nums text-[#E8BD64]">
            {filtered.length} / {characters.length}
          </div>
        </div>
      </div>

      {/* Collapsible Franchise Completeness Report */}
      {report && reportOpen && (
        <section className="rounded-2xl bg-[#0D1324] border border-[#32D5F5]/30 p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#F5F6FA]">
                Franchise Completeness & Artwork Status
              </h2>
              <p className="text-xs text-[#A0A9BC] mt-0.5">{report.excludedPolicyNote}</p>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono">
              <span className="text-[#36D399]">{report.verifiedWithArtwork} verified art</span>
              <span className="text-[#FFAA52]">{report.awaitingArtwork} pending art</span>
              <span className="text-[#A0A9BC]">{report.disabledCharacters ?? 0} excluded</span>
              <span className={report.duplicateImageCount ? 'text-[#FF526A]' : 'text-[#36D399]'}>
                {report.duplicateImageCount ?? 0} duplicate URLs
              </span>
              <span className={report.tmdbConfigured ? 'text-[#36D399]' : 'text-[#FFAA52]'}>
                TMDB {report.tmdbConfigured ? 'ready' : 'key not set'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {report.byUniverse.map((u) => (
              <div key={u.universe} className="rounded-xl bg-[#141D32] border border-white/8 p-3.5">
                <div className="text-xs font-semibold text-[#F5F6FA] truncate">{u.universe}</div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono text-[#A0A9BC]">
                  <span>{u.total} fighters</span>
                  <span>
                    <span className="text-[#36D399]">{u.verified} art</span>
                    {' · '}
                    <span className="text-[#FFAA52]">{u.awaitingArtwork} emblem</span>
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-x-6 gap-y-2 pt-2 border-t border-white/8 text-xs text-[#A0A9BC]">
            <span>
              Roles: Hero ({report.byCategory.Hero}), Villain ({report.byCategory.Villain}), Antihero (
              {report.byCategory.Antihero}), Combatant ({report.byCategory.Combatant})
            </span>
            <span>
              Tiers: S ({report.byTier.S}), A ({report.byTier.A}), B ({report.byTier.B}), C ({report.byTier.C})
            </span>
            <span className="text-[#8E9BB4]">
              Note: Movie titles, years, actors, and real names reflect theatrical films; combat ratings, tiers, ranks, and base prices are game-assigned for balanced bidding.
            </span>
          </div>
        </section>
      )}

      {/* Search & Filters */}
      <div className="rounded-2xl bg-[#0D1324] border border-white/10 p-4 space-y-4">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#A0A9BC] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search hero, actor, movie, power, or universe..."
              className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#141D32] border border-white/10 text-sm text-[#F5F6FA] placeholder-[#A0A9BC]/60 focus:border-[#32D5F5] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 lg:w-[460px] xl:w-[680px] shrink-0">
            <PremiumSelect
              compact
              sheetTitle="Movie Universe"
              value={universe}
              options={universes.map((u) => ({
                value: u,
                label: u === 'ALL' ? 'All Franchises' : u,
              }))}
              onChange={(v) => {
                setUniverse(v);
                setMovieFilter('ALL');
              }}
            />

            <PremiumSelect
              compact
              sheetTitle="Theatrical Movie"
              value={movieFilter}
              options={movies.map((m) => ({
                value: m,
                label: m === 'ALL' ? 'All Movies' : m,
              }))}
              onChange={(v) => setMovieFilter(v)}
            />

            <PremiumSelect
              compact
              sheetTitle="Artwork Status"
              value={artworkFilter}
              options={[
                { value: 'ALL', label: 'All Artwork' },
                { value: 'verified', label: 'Verified Art' },
                { value: 'awaiting_artwork', label: 'Awaiting Art' },
              ]}
              onChange={(v) => setArtworkFilter(v)}
            />

            <PremiumSelect
              compact
              sheetTitle="Sort Fighters"
              value={sortBy}
              options={[
                { value: 'rank', label: 'Global Rank' },
                { value: 'tier', label: 'Tier' },
                { value: 'name', label: 'Name (A-Z)' },
                { value: 'movie', label: 'Movie' },
                { value: 'strength', label: 'Strength' },
                { value: 'intelligence', label: 'Intelligence' },
                { value: 'speed', label: 'Speed' },
                { value: 'energyProjection', label: 'Energy Projection' },
                { value: 'combatSkills', label: 'Combat Skills' },
              ]}
              onChange={(v) => setSortBy(v)}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-white/6">
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  category === cat
                    ? 'bg-[#9B6DFF] text-white'
                    : 'bg-[#141D32] text-[#A0A9BC] hover:text-[#F5F6FA]'
                }`}
              >
                {cat === 'ALL' ? 'All Roles' : cat}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {TIERS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTier(t)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  tier === t
                    ? 'bg-[#E8BD64] text-[#070914]'
                    : 'bg-[#141D32] text-[#A0A9BC] hover:text-[#F5F6FA]'
                }`}
              >
                {t === 'ALL' ? 'All Tiers' : `${t}-Tier`}
              </button>
            ))}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-white/12 text-[#A0A9BC] hover:text-[#F5F6FA] hover:border-white/30 transition-colors cursor-pointer ml-1"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Active Comparison Bar */}
      {comparePair.length > 0 && (
        <div className="rounded-xl bg-[#141D32] border border-[#32D5F5]/45 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-[#F5F6FA]">
            <Scale className="w-4 h-4 text-[#32D5F5]" />
            <span>
              Selected to compare:{' '}
              <strong>{comparePair.map((c) => c.name).join(' vs ')}</strong>
              {comparePair.length === 1 ? ' — pick one more fighter' : ''}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {comparePair.length === 2 && (
              <button
                type="button"
                onClick={() => setCompareModalOpen(true)}
                className="px-3.5 py-1.5 rounded-lg bg-[#32D5F5] text-[#070914] text-xs font-bold cursor-pointer"
              >
                Compare Now
              </button>
            )}
            <button
              type="button"
              onClick={() => setComparePair([])}
              className="px-2.5 py-1.5 rounded-lg text-xs text-[#A0A9BC] hover:text-[#F5F6FA] cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Cards Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-[470px] rounded-2xl bg-[#0D1324] animate-pulse border border-white/6" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-20 text-center rounded-2xl bg-[#0D1324] border border-white/8">
          <h3 className="font-display text-2xl font-bold text-[#F5F6FA]">No matching fighters</h3>
          <p className="text-sm text-[#A0A9BC] mt-1">
            Adjust your search query or clear one of the active filters.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {filtered.map((char) => (
            <CharacterCard3D
              key={char.id}
              character={char}
              onCompare={toggleCompare}
              compareSelected={comparePair.some((c) => c.id === char.id)}
            />
          ))}
        </div>
      )}

      {/* Side-by-Side Comparison Modal */}
      {compareModalOpen && comparePair.length === 2 && (
        <div
          className="fixed inset-0 z-50 bg-[#070914]/90 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          onClick={() => setCompareModalOpen(false)}
        >
          <div
            className="w-full max-w-3xl max-h-[90dvh] overflow-y-auto clean-scroll rounded-2xl bg-[#0D1324] border border-white/15 p-4 sm:p-6 space-y-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/10">
              <div>
                <p className="text-xs font-semibold text-[#32D5F5] uppercase tracking-wider">
                  Side-by-Side Fighter Comparison
                </p>
                <h3 className="font-display text-3xl font-bold text-[#F5F6FA]">
                  {comparePair[0].name} <span className="text-[#A0A9BC]">vs</span> {comparePair[1].name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCompareModalOpen(false)}
                aria-label="Close comparison"
                className="p-2 rounded-lg bg-[#141D32] text-[#A0A9BC] hover:text-[#F5F6FA] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[260px_1fr] gap-6 items-center">
              <div className="flex justify-center">
                <RadarChart
                  series={[
                    {
                      label: comparePair[0].name,
                      color: comparePair[0].accentColor || '#E8BD64',
                      values: comparePair[0],
                    },
                    {
                      label: comparePair[1].name,
                      color: comparePair[1].accentColor || '#32D5F5',
                      values: comparePair[1],
                    },
                  ]}
                  size={250}
                />
              </div>

              <div className="space-y-3">
                {COMPARE_ATTRS.map((attr) => {
                  const a = comparePair[0][attr.key];
                  const b = comparePair[1][attr.key];
                  return (
                    <div key={attr.key} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span
                          className="font-mono font-bold tabular-nums"
                          style={{ color: comparePair[0].accentColor }}
                        >
                          {a}%
                        </span>
                        <span className="text-[#A0A9BC] font-medium">{attr.label}</span>
                        <span
                          className="font-mono font-bold tabular-nums"
                          style={{ color: comparePair[1].accentColor }}
                        >
                          {b}%
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 h-2">
                        <div className="bg-[#141D32] rounded-l-full overflow-hidden flex justify-end">
                          <div
                            className="h-full rounded-l-full"
                            style={{ width: `${a}%`, backgroundColor: comparePair[0].accentColor }}
                          />
                        </div>
                        <div className="bg-[#141D32] rounded-r-full overflow-hidden">
                          <div
                            className="h-full rounded-r-full"
                            style={{ width: `${b}%`, backgroundColor: comparePair[1].accentColor }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-white/10 text-xs">
              {comparePair.map((fighter) => (
                <div
                  key={fighter.id}
                  className="rounded-xl bg-[#141D32] border p-4 space-y-2"
                  style={{ borderColor: `${fighter.accentColor}66` }}
                >
                  <div className="font-display text-xl font-bold text-[#F5F6FA]">
                    {fighter.name} <span className="text-xs font-mono text-[#A0A9BC]">#{fighter.globalRank}</span>
                  </div>
                  <div className="text-[#A0A9BC]">
                    {fighter.movieTitle} ({fighter.movieYear}) · {fighter.universe}
                  </div>
                  <div>
                    <span className="text-[#E8BD64] font-semibold">Signature Move: </span>
                    <span className="text-[#F5F6FA]/85">{fighter.specialMoves[0] ?? '—'}</span>
                  </div>
                  <div>
                    <span className="text-[#FF526A] font-semibold">Weakness: </span>
                    <span className="text-[#F5F6FA]/85">{fighter.weaknesses[0] ?? '—'}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {isAdmin && (
        <AdminCharacterManager
          open={adminOpen}
          onClose={() => setAdminOpen(false)}
          onCatalogUpdated={async () => {
            refreshReport();
            await onCatalogUpdated?.();
          }}
        />
      )}
    </div>
  );
}
