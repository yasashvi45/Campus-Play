import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  Clock,
  History,
  Inbox,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  CharacterRecord,
  RoomStateSnapshot,
  TradeOfferSnapshot,
} from '../shared/types.ts';
import { formatAmount, formatRelativeTime, roundMoney } from '../shared/format.ts';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock.ts';
import { CharacterArtwork } from './CharacterEmblem.tsx';
import { CharacterCard3D } from './CharacterCard3D.tsx';
import { PremiumSelect } from './PremiumSelect.tsx';
import { PremiumButton } from './PremiumButton.tsx';

interface TradeCenterModalProps {
  open: boolean;
  onClose: () => void;
  snapshot: RoomStateSnapshot;
  characterMap: Map<string, CharacterRecord>;
  initialTab?: 'compose' | 'inbox' | 'history';
  initialOfferedCharId?: string | null;
  onProposeTrade: (payload: {
    recipientPlayerId: number;
    offeredCharacterIds: string[];
    requestedCharacterIds: string[];
    offeredCurrency: number;
    requestedCurrency: number;
    message?: string;
  }) => Promise<void>;
  onRespondTrade: (
    tradeId: string,
    action: 'accept' | 'reject' | 'cancel' | 'counter',
    counterOffer?: {
      offeredCharacterIds: string[];
      requestedCharacterIds: string[];
      offeredCurrency: number;
      requestedCurrency: number;
      message?: string;
    },
  ) => Promise<void>;
}

const STATUS_STYLE: Record<string, string> = {
  PENDING: 'bg-[#E8BD64]/18 text-[#E8BD64] border-[#E8BD64]/40',
  ACCEPTED: 'bg-[#36D399]/18 text-[#36D399] border-[#36D399]/40',
  REJECTED: 'bg-[#FF526A]/18 text-[#FF8A9B] border-[#FF526A]/40',
  CANCELLED: 'bg-white/10 text-[#A0A9BC] border-white/15',
  COUNTERED: 'bg-[#32D5F5]/18 text-[#32D5F5] border-[#32D5F5]/40',
  EXPIRED: 'bg-white/8 text-[#8A96B0] border-white/10',
  STALE: 'bg-[#FFAA52]/16 text-[#FFAA52] border-[#FFAA52]/35',
};

export function TradeCenterModal({
  open,
  onClose,
  snapshot,
  characterMap,
  initialTab = 'compose',
  initialOfferedCharId = null,
  onProposeTrade,
  onRespondTrade,
}: TradeCenterModalProps) {
  useBodyScrollLock(open);

  const { room, players, mePlayerId, trades, tradeHistory } = snapshot;
  const mePlayer = players.find((p) => p.id === mePlayerId) ?? null;
  const otherPlayers = useMemo(
    () => players.filter((p) => !p.isRemoved && p.id !== mePlayerId),
    [players, mePlayerId],
  );

  const [tab, setTab] = useState<'compose' | 'inbox' | 'history'>(initialTab);
  const [recipientId, setRecipientId] = useState<number>(otherPlayers[0]?.id ?? 0);
  const [offeredChars, setOfferedChars] = useState<string[]>([]);
  const [requestedChars, setRequestedChars] = useState<string[]>([]);
  const [offeredCurr, setOfferedCurr] = useState<string>('0');
  const [requestedCurr, setRequestedCurr] = useState<string>('0');
  const [message, setMessage] = useState('');
  const [counteringTrade, setCounteringTrade] = useState<TradeOfferSnapshot | null>(null);
  const [confirmSend, setConfirmSend] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [inspectChar, setInspectChar] = useState<CharacterRecord | null>(null);
  const [successFlash, setSuccessFlash] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (inspectChar) {
        setInspectChar(null);
      } else if (confirmSend) {
        setConfirmSend(false);
      } else {
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, inspectChar, confirmSend, onClose]);

  useEffect(() => {
    if (!open) return;
    setError('');
    setConfirmSend(false);
    setCounteringTrade(null);
    setTab(initialTab);
    if (initialOfferedCharId) {
      setOfferedChars([initialOfferedCharId]);
      setTab('compose');
    }
    if (!recipientId && otherPlayers.length > 0) {
      setRecipientId(otherPlayers[0].id);
    }
  }, [open, initialTab, initialOfferedCharId, otherPlayers, recipientId]);

  const recipient = otherPlayers.find((p) => p.id === recipientId) ?? otherPlayers[0] ?? null;
  const incomingPending = useMemo(
    () => trades.filter((t) => t.recipientPlayerId === mePlayerId),
    [trades, mePlayerId],
  );
  const outgoingPending = useMemo(
    () => trades.filter((t) => t.proposerPlayerId === mePlayerId),
    [trades, mePlayerId],
  );

  if (!open) return null;

  const tradingOpen =
    room.tradingEnabled && (room.status === 'LIVE' || room.status === 'PAUSED') && mePlayer !== null;

  const offeredAmount = roundMoney(Math.max(0, Number(offeredCurr) || 0));
  const requestedAmount = roundMoney(Math.max(0, Number(requestedCurr) || 0));
  const myPurseDelta = roundMoney(requestedAmount - offeredAmount);
  const theirPurseDelta = roundMoney(offeredAmount - requestedAmount);
  const myNewPurse = mePlayer ? roundMoney(mePlayer.purseRemaining + myPurseDelta) : 0;
  const theirNewPurse = recipient ? roundMoney(recipient.purseRemaining + theirPurseDelta) : 0;
  const myNewCount = mePlayer
    ? mePlayer.purchasedCharacterIds.length - offeredChars.length + requestedChars.length
    : 0;
  const theirNewCount = recipient
    ? recipient.purchasedCharacterIds.length - requestedChars.length + offeredChars.length
    : 0;

  const toggleId = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const canSubmitOffer =
    tradingOpen &&
    recipient !== null &&
    (offeredChars.length > 0 ||
      requestedChars.length > 0 ||
      offeredAmount > 0 ||
      requestedAmount > 0) &&
    myNewPurse >= 0 &&
    theirNewPurse >= 0 &&
    myNewCount <= room.characterSlots &&
    theirNewCount <= room.characterSlots;

  const startCounter = (trade: TradeOfferSnapshot) => {
    setCounteringTrade(trade);
    setRecipientId(trade.proposerPlayerId);
    setOfferedChars([...trade.requestedCharacterIds]);
    setRequestedChars([...trade.offeredCharacterIds]);
    setOfferedCurr(String(trade.requestedCurrency || 0));
    setRequestedCurr(String(trade.offeredCurrency || 0));
    setMessage('');
    setConfirmSend(false);
    setError('');
    setTab('compose');
  };

  const resetCompose = () => {
    setOfferedChars([]);
    setRequestedChars([]);
    setOfferedCurr('0');
    setRequestedCurr('0');
    setMessage('');
    setCounteringTrade(null);
    setConfirmSend(false);
  };

  const handleSubmit = async () => {
    if (!recipient) return;
    setBusyKey('send');
    setError('');
    try {
      if (counteringTrade) {
        await onRespondTrade(counteringTrade.id, 'counter', {
          offeredCharacterIds: offeredChars,
          requestedCharacterIds: requestedChars,
          offeredCurrency: offeredAmount,
          requestedCurrency: requestedAmount,
          message: message.trim() || undefined,
        });
        setSuccessFlash(`Counter-offer sent to ${recipient.displayName}`);
      } else {
        await onProposeTrade({
          recipientPlayerId: recipient.id,
          offeredCharacterIds: offeredChars,
          requestedCharacterIds: requestedChars,
          offeredCurrency: offeredAmount,
          requestedCurrency: requestedAmount,
          message: message.trim() || undefined,
        });
        setSuccessFlash(`Trade offer sent to ${recipient.displayName}`);
      }
      resetCompose();
      setTab('inbox');
      window.setTimeout(() => setSuccessFlash(null), 2600);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Trade offer failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleTradeAction = async (
    trade: TradeOfferSnapshot,
    action: 'accept' | 'reject' | 'cancel',
  ) => {
    setBusyKey(`${action}-${trade.id}`);
    setError('');
    try {
      await onRespondTrade(trade.id, action);
      if (action === 'accept') {
        setSuccessFlash(`Trade completed with ${trade.proposerName}!`);
        window.setTimeout(() => setSuccessFlash(null), 3200);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not ${action} trade.`);
    } finally {
      setBusyKey(null);
    }
  };

  const renderCharTile = (charId: string, selected: boolean, onToggle?: () => void) => {
    const c = characterMap.get(charId);
    if (!c) return null;
    return (
      <div
        key={charId}
        className={`relative rounded-xl border p-1.5 transition-all flex items-center gap-2 ${
          selected
            ? 'bg-[#9B6DFF]/18 border-[#9B6DFF] shadow-[0_0_0_1px_rgba(155,109,255,0.4)]'
            : 'bg-[#141D32]/85 border-white/10 hover:border-white/25'
        }`}
      >
        <button
          type="button"
          onClick={() => setInspectChar(c)}
          aria-label={`Inspect ${c.name}`}
          className="w-11 h-12 rounded-lg overflow-hidden shrink-0 border border-white/10 cursor-pointer"
        >
          <CharacterArtwork character={c} compact />
        </button>
        <button
          type="button"
          onClick={onToggle}
          disabled={!onToggle}
          className="flex-1 min-w-0 text-left cursor-pointer disabled:cursor-default"
        >
          <div className="font-display text-base font-bold text-[#F5F6FA] leading-none truncate">
            {c.name}
          </div>
          <div className="text-[10px] text-[#A0A9BC] truncate mt-0.5">
            {c.tier}-Tier · #{c.globalRank}
          </div>
        </button>
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            aria-label={selected ? `Remove ${c.name}` : `Select ${c.name}`}
            className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 cursor-pointer ${
              selected ? 'bg-[#9B6DFF] text-white' : 'bg-white/8 text-[#A0A9BC]'
            }`}
          >
            {selected ? <Check className="w-3.5 h-3.5" /> : <span className="text-xs">+</span>}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-[74] flex items-end sm:items-center justify-center sm:p-4">
      <button
        type="button"
        aria-label="Close trade center"
        onClick={onClose}
        className="absolute inset-0 bg-black/78 backdrop-blur-[3px] cursor-pointer"
      />
      <div className="relative z-10 w-full sm:max-w-5xl h-[93vh] sm:h-[88vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-[#0B1020] border-t sm:border border-white/14 shadow-[0_-18px_60px_rgba(0,0,0,0.9)] animate-sheet-up overflow-hidden">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-white/10 bg-[#0D1324]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#32D5F5]/18 border border-[#32D5F5]/35 flex items-center justify-center shrink-0">
              <ArrowLeftRight className="w-4 h-4 text-[#32D5F5]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-2xl font-bold text-[#F5F6FA] leading-none">
                Trade Centre
              </h2>
              <p className="text-[11px] text-[#A0A9BC] mt-0.5 truncate">
                {room.tradingEnabled
                  ? `Mutual agreement · Offers expire in ${room.tradeExpirySeconds}s`
                  : 'Trading is disabled in this room'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to Auction"
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-xl bg-[#141D32] border border-white/12 text-xs font-semibold text-[#F5F6FA] hover:bg-[#1C2844] hover:border-[#32D5F5]/40 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#32D5F5]" />
            <span>Back to Auction</span>
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="shrink-0 flex items-center gap-1.5 px-4 sm:px-6 py-2.5 bg-[#090E1C] border-b border-white/8 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setTab('compose')}
            className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
              tab === 'compose'
                ? 'bg-[#9B6DFF] text-white'
                : 'bg-[#141D32] text-[#A0A9BC] hover:text-white'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            {counteringTrade ? 'Counter Offer' : 'New Trade'}
          </button>
          <button
            type="button"
            onClick={() => setTab('inbox')}
            className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
              tab === 'inbox'
                ? 'bg-[#32D5F5] text-[#070914]'
                : 'bg-[#141D32] text-[#A0A9BC] hover:text-white'
            }`}
          >
            <Inbox className="w-3.5 h-3.5" />
            Pending ({incomingPending.length + outgoingPending.length})
            {incomingPending.length > 0 && (
              <span className="ml-0.5 w-2 h-2 rounded-full bg-[#FF526A]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
              tab === 'history'
                ? 'bg-[#E8BD64] text-[#070914]'
                : 'bg-[#141D32] text-[#A0A9BC] hover:text-white'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            History ({tradeHistory.length})
          </button>
        </div>

        {/* Success Celebration Banner */}
        {successFlash && (
          <div className="shrink-0 mx-4 sm:mx-6 mt-3 rounded-xl bg-[#36D399]/18 border border-[#36D399]/45 px-4 py-2.5 flex items-center gap-2 text-xs font-semibold text-[#6EF2C2] animate-bid-pulse">
            <Sparkles className="w-4 h-4 shrink-0" />
            {successFlash}
          </div>
        )}

        {error && (
          <div className="shrink-0 mx-4 sm:mx-6 mt-3 rounded-xl bg-[#FF526A]/15 border border-[#FF526A]/40 px-4 py-2.5 text-xs text-[#FF8A9B]">
            {error}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto clean-scroll p-4 sm:p-6 pb-safe">
          {tab === 'compose' && (
            <>
              {!tradingOpen ? (
                <div className="py-16 text-center space-y-2">
                  <ArrowLeftRight className="w-9 h-9 text-[#A0A9BC]/40 mx-auto" />
                  <h3 className="font-display text-2xl font-bold text-[#F5F6FA]">Trading Closed</h3>
                  <p className="text-xs text-[#A0A9BC] max-w-sm mx-auto">
                    {!room.tradingEnabled
                      ? 'The host disabled player-to-player trading for this room.'
                      : 'Trades can only be proposed by active players while the auction is live or paused.'}
                  </p>
                </div>
              ) : otherPlayers.length === 0 ? (
                <div className="py-16 text-center text-xs text-[#A0A9BC]">
                  No other active players available to trade with.
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Counter context banner */}
                  {counteringTrade && (
                    <div className="rounded-xl bg-[#32D5F5]/12 border border-[#32D5F5]/35 px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                      <span className="text-[#8CE8FA]">
                        Countering <strong>{counteringTrade.proposerName}</strong>'s offer.
                      </span>
                      <button
                        type="button"
                        onClick={resetCompose}
                        className="text-[11px] font-semibold text-[#F5F6FA] underline cursor-pointer"
                      >
                        Cancel Counter
                      </button>
                    </div>
                  )}

                  {/* Select Trading Partner */}
                  <div className="max-w-xs">
                    <PremiumSelect
                      label="Trade Partner"
                      compact
                      value={recipient?.id ?? 0}
                      disabled={Boolean(counteringTrade)}
                      options={otherPlayers.map((p) => ({
                        value: p.id,
                        label: p.displayName,
                        description: `${p.purchasedCharacterIds.length} fighters · ${formatAmount(p.purseRemaining, room.currencySymbol, room.displayUnit)}`,
                      }))}
                      onChange={(v) => {
                        setRecipientId(v);
                        setRequestedChars([]);
                        setConfirmSend(false);
                      }}
                    />
                  </div>

                  {/* Side-by-Side Trade Builder */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Your Side */}
                    <div className="rounded-2xl bg-[#10182B] border border-[#9B6DFF]/30 p-3.5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold text-[#070914] shrink-0"
                            style={{ backgroundColor: mePlayer.avatarColor }}
                          >
                            {mePlayer.displayName.slice(0, 1).toUpperCase()}
                          </span>
                          <span className="text-xs font-semibold text-[#F5F6FA] truncate">
                            You Offer
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-[#E8BD64] tabular-nums">
                          {formatAmount(mePlayer.purseRemaining, room.currencySymbol, room.displayUnit)}
                        </span>
                      </div>

                      <div className="space-y-1.5 max-h-56 overflow-y-auto clean-scroll pr-1">
                        {mePlayer.purchasedCharacterIds.length === 0 ? (
                          <div className="text-[11px] text-[#7E8AA3] py-4 text-center">
                            No characters owned yet (currency-only offer still allowed).
                          </div>
                        ) : (
                          mePlayer.purchasedCharacterIds.map((cid) =>
                            renderCharTile(cid, offeredChars.includes(cid), () => {
                              setOfferedChars((prev) => toggleId(prev, cid));
                              setConfirmSend(false);
                            }),
                          )
                        )}
                      </div>

                      <div>
                        <label className="block text-[10px] uppercase tracking-wider text-[#A0A9BC] mb-1">
                          Add Currency ({room.currencySymbol})
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={mePlayer.purseRemaining}
                          step="0.5"
                          value={offeredCurr}
                          onChange={(e) => {
                            setOfferedCurr(e.target.value);
                            setConfirmSend(false);
                          }}
                          className="w-full min-h-[40px] px-3 rounded-xl bg-[#0B1020] border border-white/12 text-xs font-mono text-[#F5F6FA] focus:border-[#9B6DFF] focus:outline-none"
                        />
                      </div>
                    </div>

                    {/* Partner Side */}
                    {recipient && (
                      <div className="rounded-2xl bg-[#10182B] border border-[#32D5F5]/30 p-3.5 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold text-[#070914] shrink-0"
                              style={{ backgroundColor: recipient.avatarColor }}
                            >
                              {recipient.displayName.slice(0, 1).toUpperCase()}
                            </span>
                            <span className="text-xs font-semibold text-[#F5F6FA] truncate">
                              You Request ({recipient.displayName})
                            </span>
                          </div>
                          <span className="font-mono text-[11px] text-[#E8BD64] tabular-nums">
                            {formatAmount(recipient.purseRemaining, room.currencySymbol, room.displayUnit)}
                          </span>
                        </div>

                        <div className="space-y-1.5 max-h-56 overflow-y-auto clean-scroll pr-1">
                          {recipient.purchasedCharacterIds.length === 0 ? (
                            <div className="text-[11px] text-[#7E8AA3] py-4 text-center">
                              {recipient.displayName} owns no characters yet (currency-only request allowed).
                            </div>
                          ) : (
                            recipient.purchasedCharacterIds.map((cid) =>
                              renderCharTile(cid, requestedChars.includes(cid), () => {
                                setRequestedChars((prev) => toggleId(prev, cid));
                                setConfirmSend(false);
                              }),
                            )
                          )}
                        </div>

                        <div>
                          <label className="block text-[10px] uppercase tracking-wider text-[#A0A9BC] mb-1">
                            Request Currency ({room.currencySymbol})
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={recipient.purseRemaining}
                            step="0.5"
                            value={requestedCurr}
                            onChange={(e) => {
                              setRequestedCurr(e.target.value);
                              setConfirmSend(false);
                            }}
                            className="w-full min-h-[40px] px-3 rounded-xl bg-[#0B1020] border border-white/12 text-xs font-mono text-[#F5F6FA] focus:border-[#32D5F5] focus:outline-none"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Optional note */}
                  <div>
                    <input
                      type="text"
                      maxLength={180}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder="Optional note to your trade partner..."
                      className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#141D32] border border-white/10 text-xs text-[#F5F6FA] placeholder-[#6E7A94] focus:border-[#32D5F5] focus:outline-none"
                    />
                  </div>

                  {/* Net Purse & Slot Preview */}
                  {recipient && (
                    <div className="rounded-xl bg-[#141D32]/85 border border-white/10 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-[#A0A9BC]">
                          Your Projected State
                        </div>
                        <div className="mt-1 flex items-center gap-3 font-mono tabular-nums">
                          <span className={myNewPurse < 0 ? 'text-[#FF526A]' : 'text-[#F5F6FA]'}>
                            Purse: {formatAmount(myNewPurse, room.currencySymbol, room.displayUnit)}
                          </span>
                          <span className={myPurseDelta >= 0 ? 'text-[#36D399]' : 'text-[#FFAA52]'}>
                            ({myPurseDelta >= 0 ? '+' : ''}
                            {formatAmount(myPurseDelta, room.currencySymbol, room.displayUnit)})
                          </span>
                        </div>
                        <div
                          className={`text-[11px] mt-0.5 ${
                            myNewCount > room.characterSlots ? 'text-[#FF526A]' : 'text-[#A0A9BC]'
                          }`}
                        >
                          Squad: {myNewCount}/{room.characterSlots} slots
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-[#A0A9BC]">
                          {recipient.displayName}'s Projected State
                        </div>
                        <div className="mt-1 flex items-center gap-3 font-mono tabular-nums">
                          <span className={theirNewPurse < 0 ? 'text-[#FF526A]' : 'text-[#F5F6FA]'}>
                            Purse: {formatAmount(theirNewPurse, room.currencySymbol, room.displayUnit)}
                          </span>
                          <span className={theirPurseDelta >= 0 ? 'text-[#36D399]' : 'text-[#FFAA52]'}>
                            ({theirPurseDelta >= 0 ? '+' : ''}
                            {formatAmount(theirPurseDelta, room.currencySymbol, room.displayUnit)})
                          </span>
                        </div>
                        <div
                          className={`text-[11px] mt-0.5 ${
                            theirNewCount > room.characterSlots ? 'text-[#FF526A]' : 'text-[#A0A9BC]'
                          }`}
                        >
                          Squad: {theirNewCount}/{room.characterSlots} slots
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Confirmation Step */}
                  {!confirmSend ? (
                    <PremiumButton
                      fullWidth
                      disabled={!canSubmitOffer}
                      onClick={() => setConfirmSend(true)}
                    >
                      <ArrowLeftRight className="w-4 h-4" />
                      {counteringTrade ? 'Review Counter-Offer' : 'Review Trade Offer'}
                    </PremiumButton>
                  ) : (
                    <div className="rounded-xl bg-[#9B6DFF]/14 border border-[#9B6DFF]/40 p-3.5 space-y-2.5">
                      <p className="text-xs text-[#E5D8FF]">
                        Send this binding trade offer to <strong>{recipient?.displayName}</strong>? It
                        executes atomically only if they accept.
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <PremiumButton variant="secondary" size="sm" onClick={() => setConfirmSend(false)}>
                          Edit Offer
                        </PremiumButton>
                        <PremiumButton
                          variant="gold"
                          size="sm"
                          loading={busyKey === 'send'}
                          onClick={() => void handleSubmit()}
                        >
                          Confirm & Send
                        </PremiumButton>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {tab === 'inbox' && (
            <div className="space-y-4">
              {trades.length === 0 ? (
                <div className="py-16 text-center text-xs text-[#A0A9BC]">
                  No pending trade offers right now.
                </div>
              ) : (
                trades.map((tr) => {
                  const isIncoming = tr.recipientPlayerId === mePlayerId;
                  const isOutgoing = tr.proposerPlayerId === mePlayerId;
                  return (
                    <div
                      key={tr.id}
                      className="rounded-2xl bg-[#10182B] border border-white/12 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#F5F6FA]">
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: tr.proposerAvatarColor }}
                          />
                          <span>{tr.proposerName}</span>
                          <ArrowLeftRight className="w-3.5 h-3.5 text-[#32D5F5]" />
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: tr.recipientAvatarColor }}
                          />
                          <span>{tr.recipientName}</span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-[#A0A9BC]">
                          <Clock className="w-3 h-3" />
                          <span>{formatRelativeTime(tr.createdAt)}</span>
                          <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${STATUS_STYLE[tr.status]}`}>
                            {tr.status}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="rounded-xl bg-[#0B1020] border border-white/8 p-2.5 space-y-1.5">
                          <div className="text-[10px] uppercase tracking-wider text-[#CBB2FF]">
                            {tr.proposerName} Sends
                          </div>
                          {tr.offeredCharacterIds.map((cid) => renderCharTile(cid, false))}
                          {tr.offeredCurrency > 0 && (
                            <div className="font-mono text-xs font-bold text-[#E8BD64] px-1">
                              + {formatAmount(tr.offeredCurrency, room.currencySymbol, room.displayUnit)}
                            </div>
                          )}
                          {tr.offeredCharacterIds.length === 0 && tr.offeredCurrency <= 0 && (
                            <div className="text-[11px] text-[#7E8AA3]">Nothing</div>
                          )}
                        </div>
                        <div className="rounded-xl bg-[#0B1020] border border-white/8 p-2.5 space-y-1.5">
                          <div className="text-[10px] uppercase tracking-wider text-[#8CE8FA]">
                            {tr.recipientName} Sends
                          </div>
                          {tr.requestedCharacterIds.map((cid) => renderCharTile(cid, false))}
                          {tr.requestedCurrency > 0 && (
                            <div className="font-mono text-xs font-bold text-[#E8BD64] px-1">
                              + {formatAmount(tr.requestedCurrency, room.currencySymbol, room.displayUnit)}
                            </div>
                          )}
                          {tr.requestedCharacterIds.length === 0 && tr.requestedCurrency <= 0 && (
                            <div className="text-[11px] text-[#7E8AA3]">Nothing</div>
                          )}
                        </div>
                      </div>

                      {tr.message && (
                        <p className="text-xs text-[#C8D0E0] italic px-1">“{tr.message}”</p>
                      )}

                      {isIncoming && (
                        <div className="grid grid-cols-3 gap-2 pt-1">
                          <PremiumButton
                            variant="danger"
                            size="sm"
                            loading={busyKey === `reject-${tr.id}`}
                            onClick={() => void handleTradeAction(tr, 'reject')}
                          >
                            Reject
                          </PremiumButton>
                          <PremiumButton
                            variant="secondary"
                            size="sm"
                            onClick={() => startCounter(tr)}
                          >
                            Counter
                          </PremiumButton>
                          <PremiumButton
                            variant="gold"
                            size="sm"
                            loading={busyKey === `accept-${tr.id}`}
                            onClick={() => void handleTradeAction(tr, 'accept')}
                          >
                            Accept
                          </PremiumButton>
                        </div>
                      )}

                      {isOutgoing && (
                        <div className="flex justify-end pt-1">
                          <PremiumButton
                            variant="secondary"
                            size="sm"
                            loading={busyKey === `cancel-${tr.id}`}
                            onClick={() => void handleTradeAction(tr, 'cancel')}
                          >
                            Cancel Offer
                          </PremiumButton>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {tab === 'history' && (
            <div className="space-y-2.5">
              {tradeHistory.length === 0 ? (
                <div className="py-16 text-center text-xs text-[#A0A9BC]">
                  No completed or closed trades in this room yet.
                </div>
              ) : (
                tradeHistory.map((tr) => (
                  <div
                    key={tr.id}
                    className="rounded-xl bg-[#10182B] border border-white/10 p-3 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#F5F6FA]">
                        {tr.proposerName} ↔ {tr.recipientName}
                      </span>
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${STATUS_STYLE[tr.status]}`}>
                        {tr.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#A0A9BC]">
                      {tr.offeredCharacterIds.map((id) => characterMap.get(id)?.name ?? id).join(', ') || '—'}
                      {tr.offeredCurrency > 0
                        ? ` + ${formatAmount(tr.offeredCurrency, room.currencySymbol, room.displayUnit)}`
                        : ''}{' '}
                      <span className="text-[#32D5F5]">for</span>{' '}
                      {tr.requestedCharacterIds.map((id) => characterMap.get(id)?.name ?? id).join(', ') || '—'}
                      {tr.requestedCurrency > 0
                        ? ` + ${formatAmount(tr.requestedCurrency, room.currencySymbol, room.displayUnit)}`
                        : ''}
                    </div>
                    <div className="text-[10px] text-[#6E7A94]">
                      {formatRelativeTime(tr.respondedAt ?? tr.createdAt)}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Inspect Character Card */}
      {inspectChar && (
        <div
          className="fixed inset-0 z-[82] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setInspectChar(null)}
        >
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[390px]">
            <div className="flex justify-end mb-2">
              <button
                type="button"
                onClick={() => setInspectChar(null)}
                aria-label="Close card preview"
                className="p-2 rounded-xl bg-[#141D32] border border-white/15 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <CharacterCard3D
              character={inspectChar}
              currencySymbol={room.currencySymbol}
              displayUnit={room.displayUnit}
              size="stage"
              eager
            />
          </div>
        </div>
      )}
    </div>
  );
}
