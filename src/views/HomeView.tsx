import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Users,
  Wallet,
  Gavel,
  Timer,
  Layers,
  Trophy,
  Sparkles,
  ShieldCheck,
} from 'lucide-react';
import heroBanner from '../assets/images/hero_champions_banner_1798465250026.jpg';
import arenaBackdrop from '../assets/images/hero_auction_arena_1798462803570.jpg';
import type { CharacterRecord } from '../shared/types.ts';
import { CharacterCard3D } from '../components/CharacterCard3D.tsx';

interface HomeViewProps {
  featuredCharacters: CharacterRecord[];
  totalCharacterCount: number;
  onCreateAuction: () => void;
  onJoinAuction: () => void;
  onExploreCharacters: () => void;
  onOpenRules: () => void;
}

const HOW_IT_WORKS_STEPS = [
  { num: '01', icon: Users, title: 'Create a Room', desc: 'Configure purse, team slots, timer, and budget exhaustion rules.' },
  { num: '02', icon: ArrowRight, title: 'Invite Friends', desc: 'Share your 6-character code or link for up to 10 players across devices.' },
  { num: '03', icon: Wallet, title: 'Equal Starting Purse', desc: 'Every participant enters with the same budget and roster slots.' },
  { num: '04', icon: Gavel, title: 'Bid in Real Time', desc: 'Outbid rivals with instant +1/+2/+5/+10 or custom jumps before time runs out.' },
  { num: '05', icon: Timer, title: 'Beat the Clock', desc: 'Late bids in the final 5 seconds trigger an anti-sniping extension.' },
  { num: '06', icon: Trophy, title: 'Claim the Trophy', desc: 'Teams are scored by attributes, synergy, slot completion, and purse efficiency.' },
];

const PARTICLES = [
  { left: '8%', top: '76%', size: 4, color: '#E8BD64', dur: '8s', delay: '0s' },
  { left: '22%', top: '84%', size: 3, color: '#32D5F5', dur: '10s', delay: '1.2s' },
  { left: '38%', top: '72%', size: 4, color: '#9B6DFF', dur: '9s', delay: '2.4s' },
  { left: '54%', top: '88%', size: 3, color: '#E8BD64', dur: '11s', delay: '0.6s' },
  { left: '68%', top: '75%', size: 4, color: '#32D5F5', dur: '8.5s', delay: '3.1s' },
  { left: '82%', top: '82%', size: 3, color: '#FF526A', dur: '9.5s', delay: '1.8s' },
  { left: '91%', top: '70%', size: 4, color: '#E8BD64', dur: '10.5s', delay: '2.9s' },
];

const DEMO_BIDS = [
  { bidder: 'Aarav', amount: 8, time: 14 },
  { bidder: 'Yasashvi', amount: 11, time: 12 },
  { bidder: 'Meera', amount: 14, time: 9 },
  { bidder: 'Rohan', amount: 17, time: 6 },
];

export function HomeView({
  featuredCharacters,
  totalCharacterCount,
  onCreateAuction,
  onJoinAuction,
  onExploreCharacters,
  onOpenRules,
}: HomeViewProps) {
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const bgLayerRef = useRef<HTMLDivElement | null>(null);
  const [demoStep, setDemoStep] = useState(0);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    let rafId = 0;
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const y = Math.min(Math.max(window.scrollY, 0) * 0.06, 26);
        if (bgLayerRef.current) {
          bgLayerRef.current.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0) scale(1.08)`;
        }
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    const id = setInterval(() => {
      setDemoStep((prev) => (prev + 1) % DEMO_BIDS.length);
    }, 2400);
    return () => clearInterval(id);
  }, []);

  const scrollCarousel = (dir: -1 | 1) => {
    if (!carouselRef.current) return;
    carouselRef.current.scrollBy({ left: dir * 320, behavior: 'smooth' });
  };

  const demoBid = DEMO_BIDS[demoStep];

  return (
    <div className="w-full overflow-x-clip bg-[#070914] text-[#F5F6FA]">
      {/* ================= SECTION 1: CINEMATIC HERO ================= */}
      <section className="relative w-full min-h-[clamp(520px,calc(100svh-4rem),860px)] flex items-center overflow-hidden bg-[#070914]">
        {/* Parallax cinematic ensemble backdrop (bounded inside overflow-hidden hero) */}
        <div
          ref={bgLayerRef}
          className="absolute inset-0 bg-cover bg-[center_22%] sm:bg-[center_24%] lg:bg-[68%_22%] will-change-transform"
          style={{
            backgroundImage: `url(${heroBanner})`,
            transform: 'translate3d(0, 0, 0) scale(1.08)',
          }}
        />
        {/* Layered atmospheric scrims for readability across mobile & desktop */}
        <div className="absolute inset-0 bg-[#070914]/45 md:bg-transparent" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#070914]/96 via-[#070914]/76 to-[#070914]/28" />
        <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-[#070914]/60 to-transparent" />
        {/* Seamless bottom dissolve into Section 2 */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 sm:h-44 bg-gradient-to-t from-[#070914] via-[#070914]/82 to-transparent" />

        {/* Subtle sweeping spotlight beam (contained inside hero bounds) */}
        <div
          className="pointer-events-none absolute inset-y-0 left-1/4 w-[48%] max-w-[700px] animate-spotlight-sweep"
          style={{
            background:
              'linear-gradient(180deg, rgba(232,189,100,0.14) 0%, rgba(50,213,245,0.06) 45%, transparent 80%)',
            filter: 'blur(36px)',
          }}
        />

        {/* Ambient floating particles */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          {PARTICLES.map((p, idx) => (
            <span
              key={idx}
              className="absolute rounded-full animate-particle"
              style={
                {
                  left: p.left,
                  top: p.top,
                  width: p.size,
                  height: p.size,
                  backgroundColor: p.color,
                  boxShadow: `0 0 12px ${p.color}`,
                  '--p-dur': p.dur,
                  '--p-delay': p.delay,
                } as React.CSSProperties
              }
            />
          ))}
        </div>

        <div className="relative z-10 max-w-[1440px] w-full mx-auto px-5 sm:px-8 py-14 sm:py-20 lg:py-24">
          <div className="max-w-2xl space-y-5 sm:space-y-6 animate-page-in">
            <p className="text-[11px] sm:text-xs font-semibold tracking-[0.22em] uppercase text-[#E8BD64]">
              Campus Play — Marvel Movie Auction
            </p>
            <h1 className="font-display text-[2.6rem] min-[360px]:text-5xl sm:text-6xl lg:text-7xl font-extrabold tracking-tight leading-[1.02] sm:leading-[0.98] text-[#F5F6FA]">
              ASSEMBLE YOUR
              <br />
              <span className="inline-block pr-1 pb-1 bg-gradient-to-r from-[#E8BD64] via-[#F5F6FA] to-[#32D5F5] bg-clip-text text-transparent">
                ULTIMATE TEAM.
              </span>
            </h1>
            <p className="text-[15px] sm:text-lg text-[#A0A9BC] leading-relaxed max-w-xl">
              Bid in real time against friends for {totalCharacterCount || 162} combat-ready Marvel movie
              legends. Manage your budget, outsmart rivals before the gavel falls, and lift the
              championship trophy.
            </p>

            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 pt-1 sm:pt-2">
              <button
                type="button"
                onClick={onCreateAuction}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 sm:px-7 sm:py-3.5 rounded-xl bg-gradient-to-r from-[#9B6DFF] to-[#7D4CFF] text-white text-sm font-bold shadow-[0_12px_32px_-8px_rgba(155,109,255,0.65)] hover:brightness-110 transition-all cursor-pointer whitespace-nowrap"
              >
                Create Auction
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
              <button
                type="button"
                onClick={onJoinAuction}
                className="px-6 py-3 sm:px-7 sm:py-3.5 rounded-xl bg-[#141D32]/90 border border-[#32D5F5]/45 text-[#F5F6FA] text-sm font-semibold hover:bg-[#19243B] transition-colors cursor-pointer whitespace-nowrap"
              >
                Join Auction
              </button>
              <button
                type="button"
                onClick={onExploreCharacters}
                className="px-4 py-3 sm:px-5 sm:py-3.5 rounded-xl text-sm font-semibold text-[#A0A9BC] hover:text-[#E8BD64] transition-colors cursor-pointer whitespace-nowrap"
              >
                Explore Characters
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ================= SECTION 2: HOW THE AUCTION WORKS ================= */}
      <section className="max-w-[1440px] mx-auto px-5 sm:px-8 pt-12 pb-20 sm:pt-16 sm:pb-20 scroll-mt-16">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-12">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#32D5F5] mb-2">
              Fast, Fair, Real-Time
            </p>
            <h2 className="font-display text-4xl sm:text-5xl font-bold leading-none">
              How the Auction Works
            </h2>
          </div>
          <button
            type="button"
            onClick={onOpenRules}
            className="text-xs font-semibold text-[#E8BD64] hover:underline self-start md:self-auto cursor-pointer"
          >
            Read full rulebook →
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {HOW_IT_WORKS_STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <div
                key={step.num}
                className="group rounded-2xl bg-[#0D1324] border border-white/8 p-6 hover:border-[#32D5F5]/40 hover:bg-[#141D32]/70 transition-all"
              >
                <div className="flex items-center justify-between mb-4">
                  <span className="font-mono text-xs font-bold text-[#E8BD64]">{step.num}</span>
                  <div className="w-9 h-9 rounded-lg bg-[#19243B] flex items-center justify-center text-[#32D5F5] group-hover:scale-105 transition-transform">
                    <Icon className="w-4.5 h-4.5" />
                  </div>
                </div>
                <h3 className="font-display text-2xl font-bold text-[#F5F6FA]">{step.title}</h3>
                <p className="text-sm text-[#A0A9BC] mt-1.5 leading-relaxed">{step.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* ================= SECTION 3: MEET THE CHARACTERS CAROUSEL ================= */}
      <section className="max-w-[1440px] mx-auto px-5 sm:px-8 py-20 border-t border-white/6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#E8BD64] mb-2">
              Tap Any Card to Flip
            </p>
            <h2 className="font-display text-4xl sm:text-5xl font-bold leading-none">
              Meet the Characters
            </h2>
            <p className="text-sm text-[#A0A9BC] mt-2">
              Every fighter carries their own movie-inspired color identity, six core attribute bars, and full intelligence file.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => scrollCarousel(-1)}
              aria-label="Scroll characters left"
              className="p-2.5 rounded-lg bg-[#141D32] border border-white/10 text-[#F5F6FA] hover:border-[#E8BD64]/50 cursor-pointer"
            >
              <ChevronLeft className="w-4.5 h-4.5" />
            </button>
            <button
              type="button"
              onClick={() => scrollCarousel(1)}
              aria-label="Scroll characters right"
              className="p-2.5 rounded-lg bg-[#141D32] border border-white/10 text-[#F5F6FA] hover:border-[#E8BD64]/50 cursor-pointer"
            >
              <ChevronRight className="w-4.5 h-4.5" />
            </button>
            <button
              type="button"
              onClick={onExploreCharacters}
              className="ml-2 px-4 py-2.5 rounded-lg bg-[#19243B] text-xs font-semibold text-[#F5F6FA] hover:bg-[#9B6DFF] transition-colors cursor-pointer whitespace-nowrap"
            >
              View All {totalCharacterCount || 162}
            </button>
          </div>
        </div>

        <div
          ref={carouselRef}
          className="flex gap-5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-4 -mx-1 px-1"
        >
          {featuredCharacters.map((char) => (
            <div key={char.id} className="w-[min(290px,82vw)] sm:w-[310px] shrink-0 snap-start">
              <CharacterCard3D character={char} size="compact" />
            </div>
          ))}
        </div>
      </section>

      {/* ================= SECTION 4: LIVE AUCTION EXPERIENCE PREVIEW ================= */}
      <section className="relative py-20 border-t border-white/6 overflow-hidden">
        <div
          className="absolute inset-0 bg-cover bg-center opacity-22"
          style={{ backgroundImage: `url(${arenaBackdrop})` }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#070914] via-[#070914]/75 to-[#070914]" />

        <div className="relative z-10 max-w-[1440px] mx-auto px-5 sm:px-8 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
          <div className="space-y-5">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#32D5F5]">
              Interactive Preview · Not a Live Room
            </p>
            <h2 className="font-display text-4xl sm:text-5xl font-bold leading-none">
              Built for Heart-Pounding
              <br />
              Bidding Wars
            </h2>
            <p className="text-sm sm:text-base text-[#A0A9BC] leading-relaxed">
              Server-authoritative PostgreSQL locking and Socket.IO sync keep every countdown, bid
              jump, and hammer drop identical across phones and laptops — even if a host disconnects
              or a friend jumps in with 2 seconds left.
            </p>
            <ul className="space-y-2.5 text-sm text-[#F5F6FA]/90">
              <li className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-[#E8BD64] shrink-0" />
                Character-matched stage lighting and reveal suspense
              </li>
              <li className="flex items-center gap-2.5">
                <Timer className="w-4 h-4 text-[#32D5F5] shrink-0" />
                Thumb-friendly mobile +1 / +2 / +5 / +10 & custom bid bar
              </li>
              <li className="flex items-center gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#36D399] shrink-0" />
                Automatic co-host & participant handover if the host drops
              </li>
            </ul>
          </div>

          {/* Animated preview widget */}
          <div className="rounded-3xl bg-[#0D1324]/92 border border-[#E8BD64]/35 p-6 sm:p-8 shadow-[0_24px_70px_-20px_rgba(232,189,100,0.28)] space-y-6">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="text-[#E8BD64] uppercase tracking-wider">Visual Preview · Round 4 of 24</span>
              <span className="font-mono text-[#32D5F5]">Demo Timer: {demoBid.time}s</span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/10">
              <div>
                <div className="text-xs text-[#A0A9BC]">S-Tier · Avengers</div>
                <div className="font-display text-4xl font-bold text-[#F5F6FA]">Thor</div>
              </div>
              <div className="text-left sm:text-right">
                <div className="text-[11px] uppercase tracking-wider text-[#A0A9BC]">Highest Bid</div>
                <div
                  key={demoBid.amount}
                  className="font-mono text-4xl font-bold text-[#E8BD64] tabular-nums animate-bid-pulse"
                >
                  ₹{demoBid.amount} Cr
                </div>
                <div className="text-xs text-[#36D399] font-semibold">
                  Leading: {demoBid.bidder}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {['+1 Cr', '+2 Cr', '+5 Cr', '+10 Cr'].map((lbl) => (
                <div
                  key={lbl}
                  className="py-2.5 rounded-xl bg-[#19243B] border border-white/10 text-center font-mono text-xs font-bold text-[#F5F6FA]"
                >
                  {lbl}
                </div>
              ))}
            </div>

            <div className="text-[11px] text-[#A0A9BC] text-center">
              Real rooms synchronize live bids, countdowns, and budget rules across every connected browser.
            </div>
          </div>
        </div>
      </section>

      {/* ================= SECTION 5: BUILD YOUR ULTIMATE TEAM ================= */}
      <section className="max-w-[1440px] mx-auto px-5 sm:px-8 py-20 border-t border-white/6">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#9B6DFF] mb-2">
            Strategy Beyond Star Power
          </p>
          <h2 className="font-display text-4xl sm:text-5xl font-bold leading-none">
            Build Your Ultimate Team
          </h2>
          <p className="text-sm sm:text-base text-[#A0A9BC] mt-3">
            Spending everything on two icons leaves empty slots. Balance S-tier headliners with
            team-affiliation pairs, cross-universe variety, and smart late-round steals.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[
            {
              title: 'Powerhouse Core',
              accent: '#E8BD64',
              desc: 'Anchor your squad with high-attribute S-tier legends who dominate strength and energy projection.',
              metric: '70% weight · Mean Attributes',
            },
            {
              title: 'Multiverse Synergy',
              accent: '#32D5F5',
              desc: 'Combine teammates across Avengers, X-Men, Mystic Arts, and Guardians to unlock bonus synergy.',
              metric: '15% weight · Team Synergy',
            },
            {
              title: 'Smart Purse Control',
              accent: '#36D399',
              desc: 'Fill every roster slot cleanly and keep reserves left over to beat equal-strength rivals.',
              metric: '15% weight · Slots & Efficiency',
            },
          ].map((pillar) => (
            <div
              key={pillar.title}
              className="rounded-2xl bg-[#0D1324] border border-white/8 p-6 flex flex-col justify-between gap-4"
            >
              <div>
                <Layers className="w-5 h-5 mb-4" style={{ color: pillar.accent }} />
                <h3 className="font-display text-2xl font-bold text-[#F5F6FA]">{pillar.title}</h3>
                <p className="text-sm text-[#A0A9BC] mt-2 leading-relaxed">{pillar.desc}</p>
              </div>
              <div className="pt-3 border-t border-white/8 font-mono text-xs font-semibold" style={{ color: pillar.accent }}>
                {pillar.metric}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ================= SECTION 6: CHAMPIONSHIP PODIUM PREVIEW ================= */}
      <section className="max-w-[1440px] mx-auto px-5 sm:px-8 py-20 border-t border-white/6">
        <div className="text-center max-w-xl mx-auto mb-12">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#E8BD64] mb-2">
            Post-Auction Glory
          </p>
          <h2 className="font-display text-4xl sm:text-5xl font-bold leading-none">
            Championship Standings & Awards
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 max-w-4xl mx-auto items-end">
          {[
            { rank: '2nd', name: 'Runner-Up', sub: 'Best Balanced Team', h: 'md:h-44', color: '#32D5F5' },
            { rank: '1st', name: 'Champion', sub: 'Highest Championship Index', h: 'md:h-56', color: '#E8BD64' },
            { rank: '3rd', name: 'Podium Finish', sub: 'Smartest Purchase Award', h: 'md:h-36', color: '#9B6DFF' },
          ].map((slot) => (
            <div
              key={slot.rank}
              className={`rounded-2xl bg-gradient-to-b from-[#141D32] to-[#0D1324] border p-6 flex flex-col justify-between ${slot.h}`}
              style={{ borderColor: `${slot.color}55` }}
            >
              <div className="flex items-center justify-between">
                <span className="font-display text-4xl font-extrabold" style={{ color: slot.color }}>
                  {slot.rank}
                </span>
                <Trophy className="w-5 h-5" style={{ color: slot.color }} />
              </div>
              <div className="mt-6">
                <div className="font-display text-2xl font-bold text-[#F5F6FA]">{slot.name}</div>
                <div className="text-xs text-[#A0A9BC] mt-0.5">{slot.sub}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ================= SECTION 7: FINAL CTA & FOOTER ================= */}
      <section className="border-t border-white/8 bg-gradient-to-b from-[#070914] to-[#0D1324]">
        <div className="max-w-[1000px] mx-auto px-5 sm:px-8 py-24 text-center space-y-6">
          <h2 className="font-display text-5xl sm:text-6xl font-extrabold leading-[0.96] tracking-tight">
            YOUR TEAM. YOUR STRATEGY.
            <br />
            <span className="text-[#E8BD64]">YOUR LEGACY.</span>
          </h2>
          <p className="text-sm sm:text-base text-[#A0A9BC] max-w-lg mx-auto">
            Spin up a private room in seconds, invite your friends from any phone or laptop, and find
            out who builds the strongest movie squad.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onCreateAuction}
              className="inline-flex items-center gap-2 px-8 py-3.5 rounded-xl bg-[#E8BD64] text-[#070914] text-sm font-extrabold hover:brightness-105 transition-all cursor-pointer"
            >
              Create Auction Room
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onJoinAuction}
              className="px-7 py-3.5 rounded-xl bg-[#19243B] border border-white/12 text-[#F5F6FA] text-sm font-semibold hover:bg-[#233252] transition-colors cursor-pointer"
            >
              Browse Rooms
            </button>
          </div>
        </div>

        <footer className="border-t border-white/8 py-8 px-5 sm:px-8">
          <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#A0A9BC]">
            <div className="font-display text-lg font-bold text-[#F5F6FA]">Campus Play</div>
            <p className="text-center sm:text-right max-w-xl leading-relaxed">
              Fan-made multiplayer auction game for friendly entertainment. Not affiliated with,
              endorsed by, or sponsored by Marvel Entertainment or The Walt Disney Company. Character
              ratings are game-generated assessments, not official statistics.
            </p>
          </div>
        </footer>
      </section>
    </div>
  );
}
