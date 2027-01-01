import { useState, useEffect } from 'react';
import type { CardVisualStyle, CharacterRecord } from '../shared/types.ts';

interface CharacterVisualProps {
  character: CharacterRecord;
  className?: string;
  compact?: boolean;
  eager?: boolean;
}

function renderTextureLayer(style: CardVisualStyle, accent: string, secondary: string) {
  switch (style) {
    case 'armor':
      return (
        <div
          className="absolute inset-0 opacity-25"
          style={{
            backgroundImage: `linear-gradient(30deg, ${accent}24 1px, transparent 1px), linear-gradient(150deg, ${secondary}1E 1px, transparent 1px)`,
            backgroundSize: '26px 26px',
          }}
        />
      );
    case 'lightning':
      return (
        <svg viewBox="0 0 240 240" className="absolute inset-0 w-full h-full opacity-30 pointer-events-none" aria-hidden="true">
          <path d="M180 0 L150 62 L174 68 L138 140" stroke={accent} strokeWidth="2.2" fill="none" />
          <path d="M40 20 L66 78 L48 84 L82 150" stroke={secondary} strokeWidth="1.4" fill="none" />
          <circle cx="120" cy="96" r="80" stroke={accent} strokeOpacity="0.18" fill="none" strokeDasharray="8 10" />
        </svg>
      );
    case 'mystic':
      return (
        <svg viewBox="0 0 240 240" className="absolute inset-0 w-full h-full opacity-25 pointer-events-none" aria-hidden="true">
          <circle cx="120" cy="110" r="86" stroke={accent} strokeWidth="1.2" fill="none" />
          <circle cx="120" cy="110" r="66" stroke={secondary} strokeWidth="1" strokeDasharray="5 6" fill="none" />
          <rect x="74" y="64" width="92" height="92" transform="rotate(45 120 110)" stroke={accent} strokeWidth="0.9" fill="none" />
        </svg>
      );
    case 'chaos':
      return (
        <div
          className="absolute inset-0 opacity-35"
          style={{
            backgroundImage: `radial-gradient(ellipse at 25% 30%, ${accent}48 0%, transparent 55%), radial-gradient(ellipse at 80% 70%, ${secondary}35 0%, transparent 52%)`,
          }}
        />
      );
    case 'web':
      return (
        <svg viewBox="0 0 240 240" className="absolute inset-0 w-full h-full opacity-20 pointer-events-none" aria-hidden="true">
          <circle cx="120" cy="98" r="35" stroke={secondary} strokeWidth="0.9" fill="none" />
          <circle cx="120" cy="98" r="68" stroke={accent} strokeWidth="0.9" fill="none" />
          <circle cx="120" cy="98" r="102" stroke={secondary} strokeWidth="0.8" fill="none" />
          <line x1="120" y1="0" x2="120" y2="240" stroke={secondary} strokeWidth="0.8" />
          <line x1="0" y1="98" x2="240" y2="98" stroke={secondary} strokeWidth="0.8" />
          <line x1="20" y1="0" x2="220" y2="200" stroke={accent} strokeWidth="0.7" />
          <line x1="220" y1="0" x2="20" y2="200" stroke={accent} strokeWidth="0.7" />
        </svg>
      );
    case 'cosmic':
    case 'flame':
      return (
        <div
          className="absolute inset-0 opacity-35"
          style={{
            backgroundImage: `radial-gradient(circle at 20% 25%, ${accent}40 0%, transparent 45%), radial-gradient(circle at 82% 22%, ${secondary}38 0%, transparent 42%), radial-gradient(circle at 1.5px 1.5px, rgba(245,246,250,0.65) 1px, transparent 0)`,
            backgroundSize: '100% 100%, 100% 100%, 28px 28px',
          }}
        />
      );
    case 'gamma':
    case 'symbiote':
      return (
        <div
          className="absolute inset-0 opacity-30"
          style={{
            backgroundImage: `repeating-linear-gradient(-45deg, transparent, transparent 16px, ${accent}18 16px, ${accent}18 18px)`,
          }}
        />
      );
    case 'tech':
    case 'kinetic':
    case 'mutant':
    case 'blade':
    case 'shadow':
    default:
      return (
        <div
          className="absolute inset-0 opacity-22"
          style={{
            backgroundImage: `linear-gradient(125deg, transparent 22%, ${accent}22 46%, transparent 70%), radial-gradient(circle at 1px 1px, ${secondary}55 1px, transparent 0)`,
            backgroundSize: '100% 100%, 20px 20px',
          }}
        />
      );
  }
}

function renderEmblemPath(key: string, accent: string, secondary: string) {
  switch (key) {
    case 'arc':
      return (
        <g stroke={accent} strokeWidth="2.5" fill="none">
          <circle cx="60" cy="60" r="36" strokeOpacity="0.48" stroke={secondary} />
          <polygon points="60,86 30,36 90,36" fill={accent} fillOpacity="0.18" strokeWidth="3" />
          <polygon points="60,72 44,44 76,44" stroke={secondary} strokeWidth="2" />
          <circle cx="60" cy="54" r="6.5" fill={secondary} stroke="none" />
        </g>
      );
    case 'bolt':
      return (
        <g>
          <circle cx="60" cy="60" r="37" fill="none" stroke={secondary} strokeOpacity="0.35" strokeWidth="2" strokeDasharray="6 4" />
          <path d="M68 20 L36 64 H58 L48 100 L86 52 H64 Z" fill={accent} fillOpacity="0.28" stroke={accent} strokeWidth="2.5" strokeLinejoin="round" />
        </g>
      );
    case 'chaos':
      return (
        <g stroke={accent} fill="none" strokeWidth="2.4">
          <polygon points="60,18 96,40 96,80 60,102 24,80 24,40" fill={accent} fillOpacity="0.14" stroke={secondary} />
          <path d="M35 42 L60 76 L85 42" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="60" cy="58" r="14" strokeOpacity="0.72" />
        </g>
      );
    case 'gauntlet':
      return (
        <g stroke={accent} strokeWidth="2.3" fill="none">
          <polygon points="60,20 92,48 80,96 40,96 28,48" fill={accent} fillOpacity="0.16" />
          <circle cx="42" cy="52" r="4.5" fill="#9B6DFF" stroke="none" />
          <circle cx="54" cy="48" r="4.5" fill="#32D5F5" stroke="none" />
          <circle cx="66" cy="48" r="4.5" fill="#FF526A" stroke="none" />
          <circle cx="78" cy="52" r="4.5" fill="#FFAA52" stroke="none" />
          <circle cx="60" cy="68" r="6" fill="#E8BD64" stroke="none" />
          <circle cx="46" cy="76" r="4" fill="#36D399" stroke="none" />
        </g>
      );
    case 'mandala':
      return (
        <g stroke={accent} strokeWidth="2" fill="none">
          <circle cx="60" cy="60" r="39" />
          <circle cx="60" cy="60" r="26" stroke={secondary} strokeDasharray="4 4" />
          <rect x="41" y="41" width="38" height="38" transform="rotate(45 60 60)" fill={accent} fillOpacity="0.12" />
          <rect x="41" y="41" width="38" height="38" strokeOpacity="0.75" />
          <circle cx="60" cy="60" r="7" fill={secondary} fillOpacity="0.5" />
        </g>
      );
    case 'shield':
      return (
        <g stroke={accent} strokeWidth="2.5" fill="none">
          <circle cx="60" cy="60" r="39" fill={accent} fillOpacity="0.18" />
          <circle cx="60" cy="60" r="28" stroke={secondary} strokeOpacity="0.82" />
          <circle cx="60" cy="60" r="18" fill={accent} fillOpacity="0.28" />
          <polygon points="60,46 64,56 75,56 66,63 69,73 60,67 51,73 54,63 45,56 56,56" fill="#F5F6FA" stroke="none" />
        </g>
      );
    case 'claws':
      return (
        <g stroke={accent} strokeWidth="3.6" strokeLinecap="round">
          <path d="M36 26 Q42 60 32 95" />
          <path d="M60 20 Q63 60 56 99" stroke={secondary} />
          <path d="M84 26 Q82 60 76 95" />
          <circle cx="60" cy="60" r="40" strokeOpacity="0.25" strokeWidth="1.8" fill="none" />
        </g>
      );
    case 'web':
      return (
        <g stroke={secondary} strokeWidth="1.9" fill="none" strokeOpacity="0.82">
          <circle cx="60" cy="60" r="14" stroke={accent} />
          <circle cx="60" cy="60" r="27" />
          <circle cx="60" cy="60" r="40" strokeOpacity="0.45" />
          <line x1="60" y1="18" x2="60" y2="102" />
          <line x1="18" y1="60" x2="102" y2="60" />
          <line x1="30" y1="30" x2="90" y2="90" />
          <line x1="90" y1="30" x2="30" y2="90" />
          <ellipse cx="60" cy="60" rx="8" ry="12" fill={accent} fillOpacity="0.38" stroke={accent} />
        </g>
      );
    case 'panther':
      return (
        <g stroke={accent} strokeWidth="2.4" fill="none">
          <path d="M28 54 Q60 96 92 54" strokeOpacity="0.55" stroke={secondary} />
          <path d="M34 48 L44 64 M48 44 L54 68 M60 42 L60 70 M72 44 L66 68 M86 48 L76 64" strokeWidth="3.2" strokeLinecap="round" />
          <polygon points="60,22 86,44 74,88 46,88 34,44" fill={accent} fillOpacity="0.14" strokeOpacity="0.55" />
        </g>
      );
    case 'star':
      return (
        <g stroke={accent} strokeWidth="2.2" fill="none">
          <circle cx="60" cy="60" r="36" strokeOpacity="0.35" stroke={secondary} />
          <polygon points="60,20 70,48 100,48 76,66 85,96 60,78 35,96 44,66 20,48 50,48" fill={accent} fillOpacity="0.24" />
        </g>
      );
    case 'crown':
      return (
        <g stroke={accent} strokeWidth="2.5" fill="none" strokeLinejoin="round">
          <path d="M24 84 L32 42 L50 60 L60 28 L70 60 L88 42 L96 84 Z" fill={accent} fillOpacity="0.2" />
          <line x1="24" y1="90" x2="96" y2="90" stroke={secondary} strokeOpacity="0.7" />
        </g>
      );
    case 'horns':
      return (
        <g stroke={accent} strokeWidth="2.8" fill="none" strokeLinecap="round">
          <path d="M54 88 C30 82 22 48 34 26 C38 44 46 56 54 60" fill={accent} fillOpacity="0.18" />
          <path d="M66 88 C90 82 98 48 86 26 C82 44 74 56 66 60" fill={accent} fillOpacity="0.18" />
          <line x1="48" y1="68" x2="72" y2="68" stroke={secondary} />
        </g>
      );
    case 'flame':
    case 'phoenix':
      return (
        <g stroke={accent} strokeWidth="2.4" fill="none">
          <path d="M60 18 C78 42 90 54 88 74 C85 90 73 99 60 99 C47 99 35 90 32 74 C30 54 42 42 60 18 Z" fill={accent} fillOpacity="0.22" />
          <path d="M60 42 C70 55 75 64 74 76 C73 85 66 91 60 91 C54 91 47 85 46 76 C45 64 50 55 60 42 Z" fill={secondary} fillOpacity="0.4" stroke="none" />
        </g>
      );
    case 'hourglass':
      return (
        <g stroke={accent} strokeWidth="2.6" fill="none" strokeLinejoin="round">
          <polygon points="36,28 84,28 64,60 84,92 36,92 56,60" fill={accent} fillOpacity="0.24" />
          <circle cx="60" cy="60" r="38" stroke={secondary} strokeOpacity="0.32" strokeWidth="1.6" />
        </g>
      );
    case 'bow':
      return (
        <g stroke={accent} strokeWidth="2.6" fill="none" strokeLinecap="round">
          <path d="M40 24 C78 36 78 84 40 96" />
          <line x1="40" y1="24" x2="40" y2="96" stroke={secondary} strokeOpacity="0.55" strokeWidth="1.5" />
          <line x1="26" y1="60" x2="94" y2="60" stroke={secondary} />
          <polyline points="84,52 96,60 84,68" />
        </g>
      );
    case 'magnet':
      return (
        <g stroke={accent} strokeWidth="3.2" fill="none" strokeLinecap="round">
          <path d="M36 28 V66 C36 84 84 84 84 66 V28" />
          <line x1="36" y1="28" x2="46" y2="28" stroke={secondary} />
          <line x1="74" y1="28" x2="84" y2="28" stroke={secondary} />
          <path d="M24 58 C24 38 40 22 60 22" stroke={secondary} strokeOpacity="0.32" strokeWidth="1.5" />
        </g>
      );
    case 'mind':
      return (
        <g stroke={accent} strokeWidth="2" fill="none">
          <line x1="24" y1="60" x2="96" y2="60" stroke={secondary} strokeOpacity="0.42" />
          <circle cx="60" cy="60" r="10" fill={accent} fillOpacity="0.34" />
          <circle cx="60" cy="60" r="22" strokeOpacity="0.72" />
          <circle cx="60" cy="60" r="34" stroke={secondary} strokeOpacity="0.42" strokeDasharray="6 4" />
        </g>
      );
    case 'rings':
      return (
        <g fill="none" strokeWidth="2.4">
          <circle cx="44" cy="48" r="14" stroke={accent} />
          <circle cx="76" cy="48" r="14" stroke={secondary} />
          <circle cx="60" cy="70" r="16" stroke={accent} />
          <circle cx="60" cy="60" r="38" stroke={secondary} strokeOpacity="0.28" strokeDasharray="4 6" />
        </g>
      );
    case 'wings':
      return (
        <g stroke={accent} strokeWidth="2.2" fill="none" strokeLinejoin="round">
          <path d="M60 48 L18 28 L26 48 L16 62 L38 66 L54 58 Z" fill={accent} fillOpacity="0.22" />
          <path d="M60 48 L102 28 L94 48 L104 62 L82 66 L66 58 Z" fill={accent} fillOpacity="0.22" />
          <circle cx="60" cy="54" r="12" fill={secondary} fillOpacity="0.28" stroke={secondary} />
          <polygon points="60,46 62.8,52 69,52.5 64.2,56.6 65.6,62.8 60,59.5 54.4,62.8 55.8,56.6 51,52.5 57.2,52" fill="#F5F6FA" stroke="none" />
          <path d="M60 66 L48 92 L60 85 L72 92 Z" fill={secondary} fillOpacity="0.35" stroke={secondary} />
        </g>
      );
    case 'fist':
      return (
        <g stroke={accent} strokeWidth="2.4" fill="none" strokeLinejoin="round">
          <polygon points="60,16 96,38 96,82 60,104 24,82 24,38" fill={accent} fillOpacity="0.14" strokeOpacity="0.55" stroke={secondary} />
          <rect x="34" y="46" width="52" height="30" rx="10" fill={accent} fillOpacity="0.28" />
          <line x1="46" y1="46" x2="46" y2="62" stroke={secondary} strokeWidth="2.2" />
          <line x1="59" y1="46" x2="59" y2="62" stroke={secondary} strokeWidth="2.2" />
          <line x1="72" y1="46" x2="72" y2="62" stroke={secondary} strokeWidth="2.2" />
          <path d="M40 76 V88 H80 V76" stroke={secondary} strokeWidth="2.4" />
        </g>
      );
    case 'sword':
      return (
        <g stroke={accent} strokeWidth="2.3" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="60" cy="60" r="36" stroke={secondary} strokeOpacity="0.28" strokeDasharray="5 5" />
          <polygon points="60,14 66,28 64,74 56,74 54,28" fill={accent} fillOpacity="0.26" />
          <line x1="40" y1="74" x2="80" y2="74" stroke={secondary} strokeWidth="3.5" />
          <line x1="60" y1="74" x2="60" y2="98" stroke={secondary} strokeWidth="3.2" />
          <circle cx="60" cy="100" r="4" fill={accent} />
        </g>
      );
    case 'bomb':
      return (
        <g stroke={accent} strokeWidth="2.2" fill="none">
          <circle cx="60" cy="62" r="28" fill={accent} fillOpacity="0.22" />
          <circle cx="60" cy="62" r="16" stroke={secondary} strokeDasharray="5 4" />
          <circle cx="60" cy="62" r="6" fill={secondary} stroke="none" />
          <line x1="60" y1="24" x2="60" y2="100" stroke={secondary} strokeOpacity="0.55" />
          <line x1="22" y1="62" x2="98" y2="62" stroke={secondary} strokeOpacity="0.55" />
        </g>
      );
    case 'blade':
      return (
        <g stroke={accent} strokeWidth="2.4" fill="none" strokeLinejoin="round">
          <path d="M26 94 L88 22 L94 28 L34 98 Z" fill={accent} fillOpacity="0.22" />
          <line x1="32" y1="68" x2="52" y2="86" stroke={secondary} strokeWidth="3.2" strokeLinecap="round" />
          <circle cx="60" cy="60" r="38" stroke={secondary} strokeOpacity="0.25" strokeDasharray="6 6" />
        </g>
      );
    case 'claw':
      return (
        <g stroke={accent} strokeWidth="3.2" strokeLinecap="round" fill="none">
          <path d="M30 22 C44 46 46 72 34 98" />
          <path d="M52 18 C62 46 62 72 52 100" stroke={secondary} />
          <path d="M74 22 C82 46 80 72 70 98" />
          <path d="M90 30 C94 52 92 72 84 94" strokeOpacity="0.65" />
        </g>
      );
    default:
      return (
        <g stroke={accent} strokeWidth="2.4" fill="none" strokeLinejoin="round">
          <polygon points="60,20 88,36 88,76 60,98 32,76 32,36" fill={accent} fillOpacity="0.16" />
          <line x1="60" y1="30" x2="60" y2="86" strokeWidth="2.8" stroke={secondary} />
          <line x1="42" y1="54" x2="78" y2="54" strokeWidth="2.4" />
        </g>
      );
  }
}

export function CharacterArtwork({
  character,
  className = '',
  compact = false,
  eager = false,
}: CharacterVisualProps) {
  const secondary = character.secondaryColor || '#32D5F5';
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [character.imageUrl, character.id]);

  const showRealImage = Boolean(character.imageUrl && !imgError);

  const tmdbSrcSet = (() => {
    const url = character.imageUrl ?? '';
    const match = url.match(/^(https:\/\/image\.tmdb\.org\/t\/p\/)(?:w\d+|original)(\/.+)$/i);
    if (!match) return undefined;
    const [, prefix, path] = match;
    return `${prefix}w342${path} 342w, ${prefix}w500${path} 500w, ${prefix}w780${path} 780w`;
  })();

  const imgSizes = compact
    ? '(max-width: 640px) 160px, 240px'
    : '(max-width: 640px) 92vw, (max-width: 1024px) 46vw, 340px';

  return (
    <div
      className={`relative w-full h-full overflow-hidden ${className}`}
      style={{
        background: `radial-gradient(circle at 50% 24%, ${character.accentColor}44 0%, ${character.themeColor} 56%, #070914 100%)`,
      }}
    >
      {/* Character-style atmospheric texture */}
      {renderTextureLayer(character.cardStyle || 'kinetic', character.accentColor, secondary)}

      {/* Dual-tone diagonal light shaft */}
      <div
        className="absolute inset-0 opacity-45"
        style={{
          backgroundImage: `linear-gradient(120deg, transparent 15%, ${character.accentColor}26 42%, ${secondary}1E 60%, transparent 82%)`,
        }}
      />

      {showRealImage ? (
        <img
          src={character.imageUrl!}
          srcSet={tmdbSrcSet}
          sizes={tmdbSrcSet ? imgSizes : undefined}
          alt={`${character.name} (${character.actor}) — ${character.movieTitle} (${character.movieYear})`}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={eager ? 'high' : 'low'}
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-[center_18%]"
          onError={() => setImgError(true)}
        />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-3 select-none text-center">
          {/* Original non-photorealistic orbital crest framing (never imitates actor photography) */}
          <svg
            viewBox="0 0 240 240"
            className="absolute inset-0 w-full h-full opacity-30 pointer-events-none"
            aria-hidden="true"
          >
            <circle cx="120" cy="108" r="78" fill="none" stroke={character.accentColor} strokeOpacity="0.45" strokeWidth="1.2" />
            <circle cx="120" cy="108" r="64" fill="none" stroke={secondary} strokeOpacity="0.32" strokeWidth="1" strokeDasharray="4 6" />
            <path d="M40 218 C52 162, 82 138, 120 138 C158 138, 188 162, 200 218 Z" fill={character.accentColor} fillOpacity="0.12" />
            <path d="M88 138 L120 156 L152 138" fill="none" stroke={secondary} strokeOpacity="0.35" strokeWidth="1.2" />
          </svg>
          <div
            className="relative rounded-full p-2.5 border"
            style={{
              borderColor: `${character.accentColor}38`,
              background: `radial-gradient(circle, ${character.accentColor}2E 0%, ${character.themeColor}40 58%, transparent 80%)`,
              boxShadow: `0 0 36px -6px ${character.accentColor}55`,
            }}
          >
            <svg
              viewBox="0 0 120 120"
              className={
                compact
                  ? 'w-14 h-14 opacity-95'
                  : 'w-20 h-20 md:w-24 md:h-24 opacity-95 drop-shadow-[0_0_20px_rgba(0,0,0,0.75)]'
              }
              aria-hidden="true"
            >
              {renderEmblemPath(character.emblemKey, character.accentColor, secondary)}
            </svg>
          </div>
          {!compact && (
            <span
              className="relative mt-2 font-display text-[11px] tracking-[0.22em] uppercase opacity-80"
              style={{ color: secondary }}
            >
              {character.universe}
            </span>
          )}
          <span
            className="relative mt-1 px-2 py-0.5 rounded-full border border-white/12 bg-[#070914]/65 text-[9px] font-mono tracking-[0.14em] uppercase text-[#C8D0E0]/85"
            title="Original non-photorealistic fallback artwork — awaiting verified theatrical movie still"
          >
            Illustrative Artwork
          </span>
        </div>
      )}

      {/* Contrast scrim for crisp overlaid typography */}
      <div className="absolute inset-0 bg-gradient-to-t from-[#070914] via-[#070914]/25 to-transparent pointer-events-none" />
      <div className="foil-sheen absolute inset-0 pointer-events-none" />
    </div>
  );
}
