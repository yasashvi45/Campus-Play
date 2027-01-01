import { useMemo, useState } from 'react';
import { ArrowRight, ShieldAlert, ShieldCheck } from 'lucide-react';
import type {
  AuctionSpeed,
  BudgetExhaustedPolicy,
  CharacterCategory,
  CharacterRecord,
  CurrencyCode,
  DisplayUnit,
  HostHandoverPolicy,
  RemovedPlayerPolicy,
  UnsoldRule,
} from '../shared/types.ts';
import { CURRENCY_META, formatAmount } from '../shared/format.ts';
import { PremiumSelect } from '../components/PremiumSelect.tsx';

interface CreateRoomViewProps {
  characters: CharacterRecord[];
  onCreate: (payload: {
    roomName: string;
    maxPlayers: number;
    minPlayers: number;
    currencyCode: CurrencyCode;
    currencySymbol: string;
    displayUnit: DisplayUnit;
    startingPurse: number;
    characterSlots: number;
    startingBid: number;
    countdownSeconds: number;
    antiSnipeSeconds: number;
    warningSeconds: number;
    auctionSpeed: AuctionSpeed;
    bidIncrements: number[];
    allowSpectators: boolean;
    hostGraceSeconds: number;
    unsoldRule: UnsoldRule;
    budgetExhaustedPolicy: BudgetExhaustedPolicy;
    autoAllocateMaxCount: number;
    autoAllocatePrice: number;
    autoAllocateTiers: Array<'S' | 'A' | 'B' | 'C'>;
    allowAutoAllocateCombatants: boolean;
    minPurseThreshold: number;
    hostHandoverPolicy: HostHandoverPolicy;
    allowOriginalHostReturn: boolean;
    isPrivate: boolean;
    sharedDeviceMode: boolean;
    tradingEnabled: boolean;
    tradeExpirySeconds: number;
    removedPlayerPolicy: RemovedPlayerPolicy;
    selectedCategories: string[];
    selectedUniverses: string[];
    excludedCharacterIds: string[];
  }) => Promise<void>;
  onCancel: () => void;
}

const BUDGET_POLICIES: Array<{ value: BudgetExhaustedPolicy; title: string; desc: string }> = [
  {
    value: 'disable_keep_slots',
    title: 'Disable bidding · keep empty slots',
    desc: 'Players stop bidding when purse falls short; unfilled slots stay open.',
  },
  {
    value: 'auto_allocate_unsold',
    title: 'Auto-allocate unsold characters at end',
    desc: 'Fill remaining slots automatically using eligible unsold characters.',
  },
  {
    value: 'leave_empty',
    title: 'Allow players to finish with fewer fighters',
    desc: 'Auction proceeds normally and empty slots remain empty at scoring.',
  },
  {
    value: 'end_participation',
    title: 'End active bidding participation',
    desc: 'Mark exhausted players inactive while others keep competing.',
  },
  {
    value: 'final_allocation_round',
    title: 'Final allocation round for unsold fighters',
    desc: 'Keep unsold characters available so the host can run a final round before finishing.',
  },
];

const INCREMENT_PRESETS: Array<{ value: string; label: string; values: number[] }> = [
  { value: '0.5,1,2,5', label: '+0.5 / +1 / +2 / +5', values: [0.5, 1, 2, 5] },
  { value: '1,2,5,10', label: '+1 / +2 / +5 / +10', values: [1, 2, 5, 10] },
  { value: '2,5,10,20', label: '+2 / +5 / +10 / +20', values: [2, 5, 10, 20] },
  { value: '5,10,25,50', label: '+5 / +10 / +25 / +50', values: [5, 10, 25, 50] },
];

const HANDOVER_POLICIES: Array<{ value: HostHandoverPolicy; title: string; desc: string }> = [
  {
    value: 'cohost_then_earliest',
    title: 'Co-host first, then earliest online player',
    desc: 'Best for uninterrupted college-friends rooms.',
  },
  {
    value: 'cohost_only',
    title: 'Appointed co-host only',
    desc: 'Restricts emergency host takeover strictly to the co-host.',
  },
  {
    value: 'allow_return',
    title: 'Co-host / earliest + original host return',
    desc: 'Allows seamless handover and lets the creator reclaim controls.',
  },
];

export function CreateRoomView({ characters, onCreate, onCancel }: CreateRoomViewProps) {
  const [roomName, setRoomName] = useState('Weekend Marvel Auction');
  const [maxPlayers, setMaxPlayers] = useState(6);
  const [currencyCode, setCurrencyCode] = useState<CurrencyCode>('INR');
  const [customSymbol, setCustomSymbol] = useState('¤');
  const [displayUnit, setDisplayUnit] = useState<DisplayUnit>('crores');
  const [startingPurse, setStartingPurse] = useState(50);
  const [characterSlots, setCharacterSlots] = useState(7);
  const [startingBid, setStartingBid] = useState(1);
  const [countdownSeconds, setCountdownSeconds] = useState(20);
  const [antiSnipeSeconds, setAntiSnipeSeconds] = useState(5);
  const [warningSeconds, setWarningSeconds] = useState(5);
  const [auctionSpeed, setAuctionSpeed] = useState<AuctionSpeed>('normal');
  const [bidIncrementPreset, setBidIncrementPreset] = useState('1,2,5,10');
  const [allowSpectators, setAllowSpectators] = useState(true);
  const [hostGraceSeconds, setHostGraceSeconds] = useState(30);
  const [unsoldRule, setUnsoldRule] = useState<UnsoldRule>('reauction');
  const [budgetExhaustedPolicy, setBudgetExhaustedPolicy] =
    useState<BudgetExhaustedPolicy>('disable_keep_slots');
  const [autoAllocateMaxCount, setAutoAllocateMaxCount] = useState(2);
  const [autoAllocatePrice, setAutoAllocatePrice] = useState(0.5);
  const [autoAllocateTiers, setAutoAllocateTiers] = useState<Array<'S' | 'A' | 'B' | 'C'>>(['C', 'B']);
  const [allowAutoAllocateCombatants, setAllowAutoAllocateCombatants] = useState(true);
  const [minPurseThreshold, setMinPurseThreshold] = useState(0);
  const [hostHandoverPolicy, setHostHandoverPolicy] =
    useState<HostHandoverPolicy>('cohost_then_earliest');
  const [allowOriginalHostReturn, setAllowOriginalHostReturn] = useState(true);
  const [isPrivate, setIsPrivate] = useState(false);
  const [sharedDeviceMode, setSharedDeviceMode] = useState(false);
  const [tradingEnabled, setTradingEnabled] = useState(true);
  const [tradeExpirySeconds, setTradeExpirySeconds] = useState(180);
  const [removedPlayerPolicy, setRemovedPlayerPolicy] =
    useState<RemovedPlayerPolicy>('freeze_roster');
  const [selectedCategories, setSelectedCategories] = useState<CharacterCategory[]>([]);
  const [selectedUniverses, setSelectedUniverses] = useState<string[]>([]);
  const [excludedCharacterIds, setExcludedCharacterIds] = useState<string[]>([]);
  const [charSearch, setCharSearch] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const universes = useMemo(
    () => Array.from(new Set(characters.map((c) => c.universe))).sort(),
    [characters],
  );

  const symbol = currencyCode === 'CUSTOM' ? customSymbol || '¤' : CURRENCY_META[currencyCode].symbol;

  const eligiblePool = useMemo(() => {
    return characters.filter((c) => {
      if (excludedCharacterIds.includes(c.id)) return false;
      if (selectedCategories.length > 0 && !selectedCategories.includes(c.category)) return false;
      if (selectedUniverses.length > 0 && !selectedUniverses.includes(c.universe)) return false;
      return true;
    });
  }, [characters, selectedCategories, selectedUniverses, excludedCharacterIds]);

  const filteredForExclude = useMemo(() => {
    const q = charSearch.trim().toLowerCase();
    return characters
      .filter((c) => !q || c.name.toLowerCase().includes(q) || c.movieTitle.toLowerCase().includes(q))
      .slice(0, 20);
  }, [characters, charSearch]);

  const toggleItem = <T,>(arr: T[], value: T): T[] =>
    arr.includes(value) ? arr.filter((v) => v !== value) : [...arr, value];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (eligiblePool.length < 2) {
      setError('Select at least 2 eligible combat characters for the auction pool.');
      return;
    }
    if (startingBid > startingPurse) {
      setError('Starting bid cannot exceed the equal starting purse.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await onCreate({
        roomName,
        maxPlayers,
        minPlayers: 2,
        currencyCode,
        currencySymbol: symbol,
        displayUnit,
        startingPurse,
        characterSlots,
        startingBid,
        countdownSeconds,
        antiSnipeSeconds,
        warningSeconds,
        auctionSpeed,
        bidIncrements:
          INCREMENT_PRESETS.find((p) => p.value === bidIncrementPreset)?.values ?? [1, 2, 5, 10],
        allowSpectators,
        hostGraceSeconds,
        unsoldRule,
        budgetExhaustedPolicy,
        autoAllocateMaxCount,
        autoAllocatePrice,
        autoAllocateTiers,
        allowAutoAllocateCombatants,
        minPurseThreshold,
        hostHandoverPolicy,
        allowOriginalHostReturn,
        isPrivate,
        sharedDeviceMode,
        tradingEnabled,
        tradeExpirySeconds,
        removedPlayerPolicy,
        selectedCategories,
        selectedUniverses,
        excludedCharacterIds,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create room.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-[1040px] mx-auto px-5 sm:px-8 py-10 animate-page-in">
      <div className="pb-6 border-b border-white/10 mb-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#E8BD64] mb-1">
            Independent Multi-Room Setup
          </p>
          <h1 className="font-display text-4xl sm:text-5xl font-bold text-[#F5F6FA] leading-none">
            Create Auction Room
          </h1>
          <p className="text-sm text-[#A0A9BC] mt-2">
            Configure equal budgets, team slots, budget-exhaustion rules, and host handover safeguards.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="text-xs font-medium text-[#A0A9BC] hover:text-[#F5F6FA] self-start sm:self-auto cursor-pointer"
        >
          ← Back Home
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-8">
        {/* Room Basics */}
        <section className="rounded-2xl bg-[#0D1324] border border-white/10 p-6 space-y-5">
          <h2 className="font-display text-2xl font-bold text-[#F5F6FA]">Room Identity & Access</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-medium text-[#A0A9BC] mb-1.5">Room Name</label>
              <input
                type="text"
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                required
                minLength={2}
                maxLength={64}
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#141D32] border border-white/12 text-sm text-[#F5F6FA] focus:border-[#32D5F5] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#A0A9BC] mb-1.5">
                Maximum Players ({maxPlayers})
              </label>
              <input
                type="range"
                min={2}
                max={10}
                value={maxPlayers}
                onChange={(e) => setMaxPlayers(Number(e.target.value))}
                className="w-full accent-[#9B6DFF] mt-2"
              />
              <div className="flex justify-between text-[11px] text-[#A0A9BC] mt-1">
                <span>2 players</span>
                <span>10 players</span>
              </div>
            </div>
          </div>

          {/* Clear Public vs Private Room Visibility Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/8">
            <button
              type="button"
              onClick={() => setIsPrivate(false)}
              className={`text-left rounded-xl p-4 border transition-all cursor-pointer ${
                !isPrivate
                  ? 'bg-[#19243B] border-[#32D5F5]/70'
                  : 'bg-[#141D32]/60 border-white/10 hover:border-white/20'
              }`}
            >
              <div className="text-sm font-semibold text-[#F5F6FA]">Public Room</div>
              <div className="text-xs text-[#A0A9BC] mt-1">
                Listed in the Public Rooms directory so friends can find and join while waiting.
              </div>
            </button>
            <button
              type="button"
              onClick={() => setIsPrivate(true)}
              className={`text-left rounded-xl p-4 border transition-all cursor-pointer ${
                isPrivate
                  ? 'bg-[#19243B] border-[#9B6DFF]/70'
                  : 'bg-[#141D32]/60 border-white/10 hover:border-white/20'
              }`}
            >
              <div className="text-sm font-semibold text-[#F5F6FA]">Private Room</div>
              <div className="text-xs text-[#A0A9BC] mt-1">
                Hidden from all public lists. Accessible strictly via room code or invite link.
              </div>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-white/8">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={tradingEnabled}
                onChange={(e) => setTradingEnabled(e.target.checked)}
                className="mt-1 accent-[#36D399]"
              />
              <span>
                <span className="block text-sm font-medium text-[#F5F6FA]">Player Trading</span>
                <span className="block text-xs text-[#A0A9BC]">
                  Allow character & purse trades until finalized.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={sharedDeviceMode}
                onChange={(e) => setSharedDeviceMode(e.target.checked)}
                className="mt-1 accent-[#E8BD64]"
              />
              <span>
                <span className="block text-sm font-medium text-[#F5F6FA]">Shared-Device Mode</span>
                <span className="block text-xs text-[#A0A9BC]">
                  Add local friends on one pass-around screen.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={allowSpectators}
                onChange={(e) => setAllowSpectators(e.target.checked)}
                className="mt-1 accent-[#32D5F5]"
              />
              <span>
                <span className="block text-sm font-medium text-[#F5F6FA]">Allow Spectators</span>
                <span className="block text-xs text-[#A0A9BC]">
                  Let non-bidders watch live rooms read-only.
                </span>
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/8">
            <PremiumSelect
              label="Trade Offer Expiry"
              disabled={!tradingEnabled}
              value={tradeExpirySeconds}
              options={[
                { value: 60, label: '60 seconds' },
                { value: 120, label: '2 minutes' },
                { value: 180, label: '3 minutes' },
                { value: 300, label: '5 minutes' },
                { value: 600, label: '10 minutes' },
              ]}
              onChange={(v) => setTradeExpirySeconds(v)}
            />
            <PremiumSelect
              label="If Host Removes a Player Mid-Auction"
              value={removedPlayerPolicy}
              options={[
                {
                  value: 'freeze_roster',
                  label: 'Freeze roster & purse',
                  description: 'Keeps bought fighters locked and preserves full history.',
                },
                {
                  value: 'release_to_pool',
                  label: 'Release fighters to pool',
                  description: 'Returns their purchased fighters to the re-auction queue.',
                },
              ]}
              onChange={(v) => setRemovedPlayerPolicy(v)}
            />
          </div>
        </section>

        {/* Currency & Budget */}
        <section className="rounded-2xl bg-[#0D1324] border border-white/10 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-2xl font-bold text-[#F5F6FA]">Currency, Equal Purse & Timer</h2>
            <span className="text-xs font-mono text-[#E8BD64]">
              {formatAmount(startingPurse, symbol, displayUnit)} each · {characterSlots} slots
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <PremiumSelect
              label="Currency"
              value={currencyCode}
              options={Object.entries(CURRENCY_META).map(([code, meta]) => ({
                value: code as CurrencyCode,
                label: meta.label,
              }))}
              onChange={(v) => setCurrencyCode(v)}
            />

            {currencyCode === 'CUSTOM' && (
              <div>
                <label className="block text-xs font-medium text-[#A0A9BC] mb-1.5">Custom Symbol</label>
                <input
                  type="text"
                  maxLength={4}
                  value={customSymbol}
                  onChange={(e) => setCustomSymbol(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2.5 rounded-xl bg-[#0D1324] border border-white/12 text-sm text-[#F5F6FA] focus:border-[#32D5F5] focus:outline-none"
                />
              </div>
            )}

            <PremiumSelect
              label="Display Unit"
              value={displayUnit}
              options={[
                { value: 'crores', label: 'Crores (Cr)' },
                { value: 'lakhs', label: 'Lakhs (L)' },
                { value: 'millions', label: 'Millions (M)' },
                { value: 'thousands', label: 'Thousands (K)' },
                { value: 'regular', label: 'Regular' },
              ]}
              onChange={(v) => setDisplayUnit(v)}
            />

            <div>
              <label className="block text-xs font-medium text-[#A0A9BC] mb-1.5">Starting Purse</label>
              <input
                type="number"
                min={1}
                step="0.5"
                value={startingPurse}
                onChange={(e) => setStartingPurse(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2.5 rounded-xl bg-[#0D1324] border border-white/12 text-sm font-mono text-[#F5F6FA] focus:border-[#E8BD64] focus:outline-none"
              />
            </div>

            <PremiumSelect
              label="Team Slots / Player"
              value={characterSlots}
              options={[3, 4, 5, 6, 7, 8, 10, 12, 15].map((n) => ({
                value: n,
                label: `${n} fighters`,
              }))}
              onChange={(v) => setCharacterSlots(v)}
            />

            <div>
              <label className="block text-xs font-medium text-[#A0A9BC] mb-1.5">Opening Base Bid</label>
              <input
                type="number"
                min={0.5}
                step="0.5"
                value={startingBid}
                onChange={(e) => setStartingBid(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2.5 rounded-xl bg-[#0D1324] border border-white/12 text-sm font-mono text-[#F5F6FA] focus:border-[#32D5F5] focus:outline-none"
              />
            </div>

            <PremiumSelect
              label="Countdown Timer"
              value={countdownSeconds}
              options={[10, 15, 20, 25, 30, 45, 60].map((s) => ({
                value: s,
                label: `${s} seconds`,
              }))}
              onChange={(v) => setCountdownSeconds(v)}
            />

            <PremiumSelect
              label="Unsold Rule"
              value={unsoldRule}
              options={[
                { value: 'reauction', label: 'Re-auction at end' },
                { value: 'skip', label: 'Skip permanently' },
              ]}
              onChange={(v) => setUnsoldRule(v)}
            />

            <PremiumSelect
              label="Bid Increments"
              value={bidIncrementPreset}
              options={INCREMENT_PRESETS.map((p) => ({ value: p.value, label: p.label }))}
              onChange={(v) => setBidIncrementPreset(v)}
            />

            <PremiumSelect
              label="Anti-Snipe Guard"
              value={antiSnipeSeconds}
              options={[
                { value: 0, label: 'Off' },
                { value: 3, label: '+3 seconds' },
                { value: 5, label: '+5 seconds' },
                { value: 8, label: '+8 seconds' },
                { value: 10, label: '+10 seconds' },
              ]}
              onChange={(v) => setAntiSnipeSeconds(v)}
            />

            <PremiumSelect
              label="Warning Period"
              value={warningSeconds}
              options={[
                { value: 3, label: 'Last 3 seconds' },
                { value: 5, label: 'Last 5 seconds' },
                { value: 8, label: 'Last 8 seconds' },
                { value: 10, label: 'Last 10 seconds' },
              ]}
              onChange={(v) => setWarningSeconds(v)}
            />

            <PremiumSelect
              label="Auction Pacing"
              value={auctionSpeed}
              options={[
                { value: 'slow', label: 'Slow (relaxed)' },
                { value: 'normal', label: 'Normal' },
                { value: 'fast', label: 'Fast (snappy)' },
              ]}
              onChange={(v) => setAuctionSpeed(v)}
            />

            <PremiumSelect
              label="Host Grace Timer"
              value={hostGraceSeconds}
              options={[
                { value: 15, label: '15 seconds' },
                { value: 30, label: '30 seconds' },
                { value: 60, label: '60 seconds' },
                { value: 120, label: '2 minutes' },
              ]}
              onChange={(v) => setHostGraceSeconds(v)}
            />
          </div>
        </section>

        {/* NEW: Budget Exhaustion & Empty Slots Policy */}
        <section className="rounded-2xl bg-[#0D1324] border border-white/10 p-6 space-y-5">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-[#FFAA52] shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-2xl font-bold text-[#F5F6FA]">
                Budget Exhaustion & Empty Slots
              </h2>
              <p className="text-xs text-[#A0A9BC] mt-0.5">
                Decide what happens when a player runs out of budget before filling all team slots.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {BUDGET_POLICIES.map((p) => {
              const active = budgetExhaustedPolicy === p.value;
              return (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => setBudgetExhaustedPolicy(p.value)}
                  className={`text-left rounded-xl p-4 border transition-all cursor-pointer ${
                    active
                      ? 'bg-[#19243B] border-[#E8BD64]/70'
                      : 'bg-[#141D32]/60 border-white/8 hover:border-white/20'
                  }`}
                >
                  <div className="text-sm font-semibold text-[#F5F6FA]">{p.title}</div>
                  <div className="text-xs text-[#A0A9BC] mt-1">{p.desc}</div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-white/8">
            <div>
              <label className="block text-xs font-medium text-[#A0A9BC] mb-1.5">
                Min Purse Threshold
              </label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={minPurseThreshold}
                onChange={(e) => setMinPurseThreshold(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-[#141D32] border border-white/12 text-xs font-mono text-[#F5F6FA] focus:border-[#32D5F5] focus:outline-none"
              />
            </div>

            {budgetExhaustedPolicy === 'auto_allocate_unsold' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-[#A0A9BC] mb-1.5">
                    Max Auto-Allocations / Player
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={characterSlots}
                    value={autoAllocateMaxCount}
                    onChange={(e) => setAutoAllocateMaxCount(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg bg-[#141D32] border border-white/12 text-xs font-mono text-[#F5F6FA] focus:border-[#32D5F5] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#A0A9BC] mb-1.5">
                    Auto-Allocation Price
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={autoAllocatePrice}
                    onChange={(e) => setAutoAllocatePrice(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg bg-[#141D32] border border-white/12 text-xs font-mono text-[#F5F6FA] focus:border-[#32D5F5] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#A0A9BC] mb-1.5">
                    Eligible Tiers
                  </label>
                  <div className="flex gap-1.5 mt-1">
                    {(['C', 'B', 'A', 'S'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setAutoAllocateTiers((prev) => toggleItem(prev, t))}
                        className={`px-2.5 py-1 rounded text-xs font-bold cursor-pointer ${
                          autoAllocateTiers.includes(t)
                            ? 'bg-[#E8BD64] text-[#070914]'
                            : 'bg-[#141D32] text-[#A0A9BC]'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-[#F5F6FA] sm:col-span-2 lg:col-span-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowAutoAllocateCombatants}
                    onChange={(e) => setAllowAutoAllocateCombatants(e.target.checked)}
                    className="accent-[#36D399]"
                  />
                  Allow auto-allocating supporting combatants when filling empty slots
                </label>
              </>
            )}
          </div>
        </section>

        {/* NEW: Host Handover & Continuity */}
        <section className="rounded-2xl bg-[#0D1324] border border-white/10 p-6 space-y-5">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-[#36D399] shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-2xl font-bold text-[#F5F6FA]">
                Host Handover & Continuity
              </h2>
              <p className="text-xs text-[#A0A9BC] mt-0.5">
                If the primary host disconnects mid-auction, your room keeps running with safe authority handover.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {HANDOVER_POLICIES.map((hp) => {
              const active = hostHandoverPolicy === hp.value;
              return (
                <button
                  key={hp.value}
                  type="button"
                  onClick={() => setHostHandoverPolicy(hp.value)}
                  className={`text-left rounded-xl p-4 border transition-all cursor-pointer ${
                    active
                      ? 'bg-[#19243B] border-[#36D399]/65'
                      : 'bg-[#141D32]/60 border-white/8 hover:border-white/20'
                  }`}
                >
                  <div className="text-xs font-semibold text-[#F5F6FA]">{hp.title}</div>
                  <div className="text-[11px] text-[#A0A9BC] mt-1">{hp.desc}</div>
                </button>
              );
            })}
          </div>

          <label className="flex items-center gap-2.5 text-xs text-[#F5F6FA] cursor-pointer">
            <input
              type="checkbox"
              checked={allowOriginalHostReturn}
              onChange={(e) => setAllowOriginalHostReturn(e.target.checked)}
              className="accent-[#36D399]"
            />
            Allow the original room creator to reclaim primary host controls after reconnecting
          </label>
        </section>

        {/* Character Pool Filter */}
        <section className="rounded-2xl bg-[#0D1324] border border-white/10 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-2xl font-bold text-[#F5F6FA]">Randomized Fighter Pool</h2>
            <span className="text-xs font-mono text-[#36D399]">
              {eligiblePool.length} combat fighters queued (order stays hidden)
            </span>
          </div>

          <div>
            <p className="text-xs font-medium text-[#A0A9BC] mb-2">
              Roles (leave unselected to include all)
            </p>
            <div className="flex flex-wrap gap-2">
              {(['Hero', 'Villain', 'Antihero', 'Combatant'] as CharacterCategory[]).map((cat) => {
                const active = selectedCategories.includes(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategories((prev) => toggleItem(prev, cat))}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#9B6DFF] border-[#9B6DFF] text-white'
                        : 'bg-[#141D32] border-white/10 text-[#A0A9BC] hover:text-[#F5F6FA]'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-[#A0A9BC] mb-2">
              Movie Universes (leave unselected to include all)
            </p>
            <div className="flex flex-wrap gap-2">
              {universes.map((u) => {
                const active = selectedUniverses.includes(u);
                return (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setSelectedUniverses((prev) => toggleItem(prev, u))}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#32D5F5]/20 border-[#32D5F5] text-[#32D5F5]'
                        : 'bg-[#141D32] border-white/10 text-[#A0A9BC] hover:text-[#F5F6FA]'
                    }`}
                  >
                    {u}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-white/8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
              <p className="text-xs font-medium text-[#A0A9BC]">
                Optional: Exclude Specific Fighters ({excludedCharacterIds.length} excluded)
              </p>
              <input
                type="text"
                value={charSearch}
                onChange={(e) => setCharSearch(e.target.value)}
                placeholder="Search fighter to exclude..."
                className="px-3 py-1.5 rounded-lg bg-[#141D32] border border-white/10 text-xs text-[#F5F6FA] focus:border-[#32D5F5] focus:outline-none sm:w-64"
              />
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto clean-scroll">
              {filteredForExclude.map((c) => {
                const isExcluded = excludedCharacterIds.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setExcludedCharacterIds((prev) => toggleItem(prev, c.id))}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
                      isExcluded
                        ? 'bg-[#FF526A]/20 border-[#FF526A]/60 text-[#FF526A] line-through'
                        : 'bg-[#141D32] border-white/10 text-[#A0A9BC] hover:text-[#F5F6FA]'
                    }`}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {error && (
          <div className="rounded-xl bg-[#FF526A]/12 border border-[#FF526A]/35 px-4 py-3 text-xs text-[#FF526A]">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-5 py-3 rounded-xl text-sm font-medium text-[#A0A9BC] hover:text-[#F5F6FA] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-7 py-3 rounded-xl bg-gradient-to-r from-[#9B6DFF] to-[#7D4CFF] text-white text-sm font-bold hover:brightness-110 disabled:opacity-60 transition-all cursor-pointer"
          >
            {submitting ? 'Creating Room...' : 'Create Auction Room'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
}
