import { useEffect, useState } from 'react';
import { RotateCw, Maximize2, X, Scale } from 'lucide-react';
import type { CharacterRecord, CharacterTier, DisplayUnit } from '../shared/types.ts';
import { formatAmount } from '../shared/format.ts';
import { soundEngine } from '../lib/sound.ts';
import { CharacterArtwork } from './CharacterEmblem.tsx';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock.ts';

const TIER_META: Record<CharacterTier, { label: string; color: string }> = {
  S: { label: 'S-Tier', color: '#E8BD64' },
  A: { label: 'A-Tier', color: '#32D5F5' },
  B: { label: 'B-Tier', color: '#9B6DFF' },
  C: { label: 'C-Tier', color: '#A0A9BC' },
};

const ATTRIBUTE_ROWS: Array<{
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

interface CharacterCard3DProps {
  character: CharacterRecord;
  currencySymbol?: string;
  displayUnit?: DisplayUnit;
  size?: 'grid' | 'stage' | 'compact';
  purchasePrice?: number;
  allocationType?: 'auction' | 'auto_allocated';
  defaultFlipped?: boolean;
  onCompare?: (character: CharacterRecord) => void;
  compareSelected?: boolean;
  eager?: boolean;
  className?: string;
}

export function CharacterCard3D({
  character,
  currencySymbol = '₹',
  displayUnit = 'crores',
  size = 'grid',
  purchasePrice,
  allocationType,
  defaultFlipped = false,
  onCompare,
  compareSelected = false,
  eager = false,
  className = '',
}: CharacterCard3DProps) {
  const [flipped, setFlipped] = useState(defaultFlipped);
  const [zoomed, setZoomed] = useState(false);
  useBodyScrollLock(zoomed);

  useEffect(() => {
    if (!zoomed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomed(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomed]);

  const tier = TIER_META[character.tier] ?? TIER_META.C;
  const accent = character.accentColor || '#9B6DFF';
  const secondary = character.secondaryColor || '#32D5F5';
  const priceToDisplay = purchasePrice ?? character.basePrice;

  const heightClass =
    size === 'stage'
      ? 'h-[500px] sm:h-[550px] w-full max-w-[390px]'
      : size === 'compact'
        ? 'h-[410px] w-full'
        : 'h-[470px] w-full';

  const handleFlip = () => {
    soundEngine.playCardFlip();
    setFlipped((prev) => !prev);
  };

  // Every card wears its OWN character-specific border, lighting, and accent gradient
  const cardFrameStyle = {
    borderColor: `${accent}B3`,
    boxShadow: `0 18px 44px -18px ${accent}52, 0 0 0 1px ${secondary}22 inset`,
    background: `linear-gradient(180deg, ${character.themeColor}CC 0%, #141D32 45%, #0D1324 100%)`,
  };

  return (
    <>
      <div className={`card-3d-scene ${heightClass} mx-auto ${className}`}>
        <div
          role="button"
          tabIndex={0}
          onClick={handleFlip}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleFlip();
            }
          }}
          aria-label={`${character.name} card. Tap to flip for full movie intelligence file.`}
          className={`card-3d-inner cursor-pointer ${flipped ? 'is-flipped' : ''}`}
        >
          {/* ================= FRONT FACE ================= */}
          <div
            className="card-3d-face border-2 flex flex-col"
            style={cardFrameStyle}
          >
            {/* Top metallic accent trim */}
            <div
              className="h-[3px] w-full shrink-0"
              style={{
                background: `linear-gradient(90deg, ${accent} 0%, ${secondary} 55%, ${accent} 100%)`,
              }}
            />

            {/* Portrait zone */}
            <div className={`relative ${size === 'stage' ? 'h-[48%]' : 'h-[45%]'} shrink-0`}>
              <CharacterArtwork character={character} compact={size === 'compact'} eager={eager} />

              {/* Top quiet metadata row */}
              <div className="absolute top-3 left-3.5 right-3.5 flex items-center justify-between gap-2 text-xs font-medium">
                <div className="flex items-center gap-1.5 text-[#F5F6FA] drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
                  <span
                    className="font-display text-base font-bold tracking-wide"
                    style={{ color: tier.color }}
                  >
                    {tier.label}
                  </span>
                  <span className="text-white/45" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[#F5F6FA]/95">
                    #{character.globalRank}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {onCompare && (
                    <button
                      type="button"
                      aria-label={compareSelected ? 'Remove from comparison' : 'Compare character'}
                      onClick={(e) => {
                        e.stopPropagation();
                        soundEngine.playClick();
                        onCompare(character);
                      }}
                      className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                        compareSelected
                          ? 'bg-[#32D5F5] text-[#070914]'
                          : 'bg-[#070914]/75 text-[#F5F6FA]/85 hover:text-[#F5F6FA] hover:bg-[#070914]'
                      }`}
                    >
                      <Scale className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Zoom portrait"
                    onClick={(e) => {
                      e.stopPropagation();
                      soundEngine.playClick();
                      setZoomed(true);
                    }}
                    className="p-1.5 rounded-md bg-[#070914]/75 text-[#F5F6FA]/85 hover:text-[#F5F6FA] hover:bg-[#070914] transition-colors cursor-pointer"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#070914]/75 text-[#A0A9BC] text-[11px] font-medium">
                    <RotateCw className="w-3 h-3" />
                    Flip
                  </span>
                </div>
              </div>

              {/* Character title overlay at base of portrait */}
              <div className="absolute bottom-2.5 left-4 right-4">
                <div
                  className="text-[11px] font-semibold tracking-wide uppercase truncate drop-shadow"
                  style={{ color: secondary }}
                >
                  {character.category} · {character.teamAffiliation}
                </div>
                <h3
                  className={`font-display font-bold tracking-tight text-[#F5F6FA] leading-[1.02] truncate drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)] ${
                    size === 'stage' ? 'text-4xl' : 'text-3xl'
                  }`}
                >
                  {character.name}
                </h3>
                <div className="text-xs text-[#F5F6FA]/85 truncate mt-0.5">
                  {character.realName}
                  {character.aliases[0] ? ` · "${character.aliases[0]}"` : ''}
                </div>
              </div>
            </div>

            {/* Attributes and movie details */}
            <div className="flex-1 flex flex-col justify-between p-4 bg-gradient-to-b from-[#141D32]/95 to-[#0D1324]">
              <div className="text-xs text-[#A0A9BC] leading-snug pb-2 border-b border-white/8">
                <div className="text-[#F5F6FA] font-medium truncate">
                  {character.movieTitle} ({character.movieYear})
                </div>
                <div className="truncate mt-0.5">
                  {character.actor} · {character.movieVersion}
                </div>
              </div>

              {/* SIX SEPARATE ATTRIBUTE RATINGS — ZERO OVERALL % SCORE */}
              <div className="space-y-1.5 my-2">
                {ATTRIBUTE_ROWS.map((attr) => {
                  const val = character[attr.key];
                  return (
                    <div
                      key={attr.key}
                      className="grid grid-cols-[110px_1fr_34px] items-center gap-2 text-[11px]"
                    >
                      <span className="text-[#A0A9BC] truncate">{attr.label}</span>
                      <div className="h-1.5 rounded-full bg-[#070914]/90 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${val}%`,
                            background: `linear-gradient(90deg, ${accent} 0%, ${secondary} 100%)`,
                          }}
                        />
                      </div>
                      <span className="font-mono tabular-nums text-right text-[#F5F6FA] font-semibold">
                        {val}%
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Footer price row */}
              <div className="flex items-center justify-between pt-2 border-t border-white/8 text-xs">
                <span className="text-[#A0A9BC]">
                  {allocationType === 'auto_allocated'
                    ? 'Auto-Allocated'
                    : purchasePrice !== undefined
                      ? 'Purchased For'
                      : 'Base Price'}
                </span>
                <span
                  className="font-mono tabular-nums font-bold text-sm"
                  style={{ color: '#E8BD64' }}
                >
                  {formatAmount(priceToDisplay, currencySymbol, displayUnit)}
                </span>
              </div>
            </div>
          </div>

          {/* ================= BACK FACE (INTELLIGENCE FILE) ================= */}
          <div
            className="card-3d-face card-3d-back border-2 flex flex-col p-4"
            style={{
              borderColor: `${accent}B3`,
              boxShadow: `0 18px 44px -18px ${accent}52`,
              background: `linear-gradient(180deg, ${character.themeColor}88 0%, #0D1324 34%, #070914 100%)`,
            }}
          >
            <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-white/10 shrink-0">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold" style={{ color: accent }}>
                  Intelligence File · {tier.label} · #{character.globalRank}
                </div>
                <h3 className="font-display text-2xl font-bold text-[#F5F6FA] leading-tight truncate">
                  {character.name}
                </h3>
                <div className="text-xs text-[#A0A9BC] truncate">
                  {character.realName} · {character.actor}
                </div>
              </div>
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#19243B] text-[#A0A9BC] text-[11px] shrink-0">
                <RotateCw className="w-3 h-3" />
                Front
              </span>
            </div>

            <div className="flex-1 overflow-y-auto clean-scroll pr-1 mt-3 space-y-3 text-xs leading-relaxed">
              <section>
                <div className="text-[11px] font-semibold mb-0.5" style={{ color: secondary }}>
                  Origin & Story
                </div>
                <p className="text-[#F5F6FA]/85">{character.origin}</p>
              </section>

              <section className="grid grid-cols-2 gap-3 pt-2 border-t border-white/6">
                <div>
                  <div className="text-[11px] font-semibold text-[#9B6DFF] mb-0.5">Movie Universe</div>
                  <div className="text-[#F5F6FA]/90">{character.universe}</div>
                </div>
                <div>
                  <div className="text-[11px] font-semibold text-[#9B6DFF] mb-0.5">Affiliation</div>
                  <div className="text-[#F5F6FA]/90">{character.teamAffiliation}</div>
                </div>
              </section>

              <section className="pt-2 border-t border-white/6">
                <div className="text-[11px] font-semibold text-[#E8BD64] mb-0.5">Movie Appearance</div>
                <div className="text-[#F5F6FA]/90">
                  {character.movieTitle} ({character.movieYear}) · {character.movieVersion}
                </div>
              </section>

              {character.aliases.length > 0 && (
                <section className="pt-2 border-t border-white/6">
                  <div className="text-[11px] font-semibold text-[#E8BD64] mb-0.5">Aliases</div>
                  <div className="text-[#F5F6FA]/85">{character.aliases.join(' · ')}</div>
                </section>
              )}

              <section className="pt-2 border-t border-white/6">
                <div className="text-[11px] font-semibold text-[#36D399] mb-0.5">Powers</div>
                <div className="text-[#F5F6FA]/85">{character.powers.join(' · ')}</div>
              </section>

              <section className="pt-2 border-t border-white/6">
                <div className="text-[11px] font-semibold" style={{ color: secondary }}>
                  Abilities
                </div>
                <div className="text-[#F5F6FA]/85">{character.abilities.join(' · ')}</div>
              </section>

              <section className="pt-2 border-t border-white/6">
                <div className="text-[11px] font-semibold text-[#E8BD64] mb-0.5">Weapons & Gear</div>
                <div className="text-[#F5F6FA]/85">{character.weapons.join(' · ')}</div>
              </section>

              <section className="pt-2 border-t border-white/6">
                <div className="text-[11px] font-semibold" style={{ color: accent }}>
                  Special Moves
                </div>
                <div className="text-[#F5F6FA]/85">{character.specialMoves.join(' · ')}</div>
              </section>

              <section className="pt-2 border-t border-white/6">
                <div className="text-[11px] font-semibold text-[#FF526A] mb-0.5">Weaknesses</div>
                <div className="text-[#F5F6FA]/85">{character.weaknesses.join(' · ')}</div>
              </section>

              <section className="pt-2 border-t border-white/6">
                <div className="text-[11px] font-semibold text-[#FFAA52] mb-0.5">Movie Feats</div>
                <ul className="space-y-1 text-[#F5F6FA]/85 list-disc pl-4">
                  {character.feats.map((feat) => (
                    <li key={feat}>{feat}</li>
                  ))}
                </ul>
              </section>

              <section className="pt-2 border-t border-white/6 pb-1">
                <div className="text-[11px] font-semibold text-[#A0A9BC] mb-0.5">Connections</div>
                <div className="text-[#F5F6FA]/80">{character.connections.join(' · ')}</div>
              </section>
            </div>

            <div className="pt-2 mt-1 border-t border-white/10 text-[10px] text-[#A0A9BC] flex items-center justify-between gap-2 shrink-0">
              <span
                className="truncate"
                title={(character.imageAttribution || character.imageSource).replace(/\[LICENSE:[^\]]+\]/gi, '').trim()}
              >
                {character.imageUrl ? character.imageSource : 'Illustrative Artwork · Verified movie photo pending'}
                {character.imageUrl && character.imageAttribution
                  ? ` · ${character.imageAttribution.replace(/\[LICENSE:[^\]]+\]/gi, '').trim()}`
                  : ''}
              </span>
              <span className="shrink-0 text-[#8E9BB4]">Game-assigned ratings</span>
            </div>
          </div>
        </div>
      </div>

      {/* Portrait Zoom Modal */}
      {zoomed && (
        <div
          className="fixed inset-0 z-50 bg-[#070914]/92 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setZoomed(false)}
        >
          <div
            className="relative w-full max-w-md max-h-[90dvh] aspect-[3/4] rounded-2xl overflow-hidden border-2"
            style={{
              borderColor: `${accent}CC`,
              boxShadow: `0 24px 60px -12px ${accent}66`,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <CharacterArtwork character={character} />
            <button
              type="button"
              onClick={() => setZoomed(false)}
              aria-label="Close zoom view"
              className="absolute top-3 right-3 p-2 rounded-lg bg-[#070914]/85 text-[#F5F6FA] hover:bg-[#19243B] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="absolute bottom-5 left-5 right-5">
              <div className="text-xs font-semibold" style={{ color: secondary }}>
                {tier.label} · Rank #{character.globalRank} · {character.universe}
              </div>
              <h3 className="font-display text-4xl font-bold text-[#F5F6FA]">{character.name}</h3>
              <p className="text-sm text-[#A0A9BC] mt-1">{character.shortDescription}</p>
              <p className="text-[11px] text-[#A0A9BC]/75 mt-2">
                {character.imageUrl ? character.imageSource : 'Illustrative Artwork (not a movie still)'}
                {character.imageUrl && character.imageAttribution
                  ? ` · ${character.imageAttribution.replace(/\[LICENSE:[^\]]+\]/gi, '').trim()}`
                  : ''}
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
