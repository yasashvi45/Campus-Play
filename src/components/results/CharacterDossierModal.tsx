import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Film,
  Flag,
  Layers,
  ShieldAlert,
  Sparkles,
  Swords,
  X,
} from 'lucide-react';
import type { CharacterRecord, DisplayUnit } from '../../shared/types.ts';
import { analyzeCharacter, ENGINE_NAME } from '../../shared/movieIntelligence.ts';
import { apiRequest } from '../../lib/api.ts';
import { CharacterCard3D } from '../CharacterCard3D.tsx';

interface CharacterDossierModalProps {
  character: CharacterRecord;
  roomId?: string;
  currencySymbol: string;
  displayUnit: DisplayUnit;
  onClose: () => void;
}

const QUALITY_STYLE: Record<string, string> = {
  High: 'bg-[#36D399]/16 text-[#36D399] border-[#36D399]/35',
  Moderate: 'bg-[#E8BD64]/16 text-[#E8BD64] border-[#E8BD64]/35',
  Limited: 'bg-[#FFAA52]/16 text-[#FFAA52] border-[#FFAA52]/35',
};

const REPORT_CATEGORIES = [
  { value: 'rating', label: 'Attribute Rating' },
  { value: 'power_fact', label: 'Power / Feat Fact' },
  { value: 'movie_version', label: 'Movie Version / Actor' },
  { value: 'weakness', label: 'Weakness / Limitation' },
  { value: 'other', label: 'Other Issue' },
] as const;

export function CharacterDossierModal({
  character,
  roomId,
  currencySymbol,
  displayUnit,
  onClose,
}: CharacterDossierModalProps) {
  const dossier = useMemo(() => analyzeCharacter(character), [character]);
  const [viewMode, setViewMode] = useState<'dossier' | 'card'>('dossier');
  const [reportOpen, setReportOpen] = useState(false);
  const [category, setCategory] = useState<string>('power_fact');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reportMsg, setReportMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const submitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = details.trim();
    if (trimmed.length < 10) {
      setReportMsg({ ok: false, text: 'Please describe the issue in at least 10 characters.' });
      return;
    }
    setSubmitting(true);
    setReportMsg(null);
    try {
      await apiRequest(`/api/characters/${encodeURIComponent(character.id)}/report`, {
        method: 'POST',
        body: JSON.stringify({
          roomId: roomId ?? null,
          category,
          details: trimmed,
        }),
      });
      setReportMsg({
        ok: true,
        text: 'Report submitted for admin review. Ratings are never changed automatically.',
      });
      setDetails('');
    } catch (err) {
      setReportMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to submit report right now.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${character.name} movie dossier`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl bg-[#0B1020] border border-white/12 shadow-2xl overflow-hidden my-auto"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-white/10 bg-[#0D1324] flex flex-wrap items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono uppercase tracking-[0.14em] text-[#32D5F5]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{ENGINE_NAME}</span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F5F6FA] leading-tight mt-1">
              {character.name}
            </h2>
            <p className="text-xs text-[#A0A9BC] mt-0.5">
              {character.realName} · {character.actor} · {dossier.movieAppearance}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex rounded-lg bg-[#141D32] border border-white/10 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setViewMode('dossier')}
                className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                  viewMode === 'dossier' ? 'bg-[#9B6DFF] text-white' : 'text-[#A0A9BC] hover:text-white'
                }`}
              >
                Dossier
              </button>
              <button
                type="button"
                onClick={() => setViewMode('card')}
                className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                  viewMode === 'card' ? 'bg-[#9B6DFF] text-white' : 'text-[#A0A9BC] hover:text-white'
                }`}
              >
                3D Card
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close character dossier"
              className="p-2 rounded-xl bg-[#141D32] border border-white/12 text-[#CBD5E1] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto clean-scroll space-y-5 text-xs">
          {viewMode === 'card' ? (
            <div className="flex justify-center py-2">
              <div className="w-full max-w-[360px]">
                <CharacterCard3D
                  character={character}
                  currencySymbol={currencySymbol}
                  displayUnit={displayUnit}
                  size="stage"
                  eager
                />
              </div>
            </div>
          ) : (
            <>
              {/* Identity, Version & Evidence Quality */}
              <div className="rounded-xl bg-[#0D1324] border border-white/10 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#141D32] border border-white/10 text-[11px] font-semibold text-[#F5F6FA]">
                      <Film className="w-3.5 h-3.5 text-[#E8BD64]" />
                      {dossier.cinematicVersion}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-[#141D32] border border-white/10 text-[11px] font-mono text-[#CBD5E1]">
                      {dossier.universe}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-[#141D32] border border-white/10 text-[11px] font-mono text-[#E8BD64]">
                      {dossier.overallRating} AVG
                    </span>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${
                      QUALITY_STYLE[dossier.evidenceQuality] ?? QUALITY_STYLE.Limited
                    }`}
                  >
                    Evidence Quality: {dossier.evidenceQuality}
                  </span>
                </div>
                <p className="text-[#CBD5E1] leading-relaxed">{dossier.ratingSummary}</p>
                <p className="text-[11px] text-[#A0A9BC]">{dossier.evidenceNote}</p>
                {dossier.missingFields.length > 0 && (
                  <div className="flex items-start gap-2 rounded-lg bg-[#1A1320]/70 border border-[#FFAA52]/30 px-3 py-2 text-[11px] text-[#FFAA52]">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      Missing documented fields: {dossier.missingFields.join(', ')}. No facts are invented for missing entries.
                    </span>
                  </div>
                )}
              </div>

              {/* Powers, Weapons, Weaknesses, Feats */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl bg-[#0D1324] border border-white/10 p-3.5 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[#32D5F5] font-semibold">
                    <Sparkles className="w-3.5 h-3.5" />
                    Main Movie Powers & Abilities
                  </div>
                  {dossier.mainPowers.length > 0 ? (
                    <ul className="list-disc list-inside space-y-1 text-[#CBD5E1]">
                      {dossier.mainPowers.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[#8E9BB4]">No powers recorded for this movie entry.</p>
                  )}
                </div>

                <div className="rounded-xl bg-[#0D1324] border border-white/10 p-3.5 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[#E8BD64] font-semibold">
                    <Swords className="w-3.5 h-3.5" />
                    Weapons, Gear & Signature Moves
                  </div>
                  {dossier.weaponsAndEquipment.length > 0 ? (
                    <ul className="list-disc list-inside space-y-1 text-[#CBD5E1]">
                      {dossier.weaponsAndEquipment.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[#8E9BB4]">No signature gear listed in database.</p>
                  )}
                </div>

                <div className="rounded-xl bg-[#0D1324] border border-[#FF526A]/25 p-3.5 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[#FF8A9B] font-semibold">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    Documented Weaknesses
                  </div>
                  {dossier.weaknesses.length > 0 ? (
                    <ul className="list-disc list-inside space-y-1 text-[#CBD5E1]">
                      {dossier.weaknesses.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[#8E9BB4]">No explicit weaknesses recorded.</p>
                  )}
                </div>

                <div className="rounded-xl bg-[#0D1324] border border-[#36D399]/25 p-3.5 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[#36D399] font-semibold">
                    <Layers className="w-3.5 h-3.5" />
                    Notable Theatrical Feats
                  </div>
                  {dossier.notableFeats.length > 0 ? (
                    <ul className="list-disc list-inside space-y-1 text-[#CBD5E1]">
                      {dossier.notableFeats.map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[#8E9BB4]">No theatrical feats recorded yet.</p>
                  )}
                </div>
              </div>

              {/* 6-Attribute Detailed Explanations */}
              <div className="space-y-2.5">
                <h3 className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#A0A9BC] font-semibold">
                  Attribute-by-Attribute Movie Breakdown
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {dossier.attributes.map((attr) => (
                    <div
                      key={attr.key}
                      className="rounded-xl bg-[#0D1324] border border-white/10 p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm text-[#F5F6FA]">{attr.label}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[10px] font-mono text-[#A0A9BC]">{attr.bandLabel}</span>
                          <span className="font-mono text-sm font-extrabold text-[#32D5F5]">
                            {attr.score}
                          </span>
                        </div>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/8 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#32D5F5] to-[#9B6DFF]"
                          style={{ width: `${Math.min(100, Math.max(0, attr.score))}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-[#A0A9BC]">{attr.meaning}</p>
                      <div className="text-[11px] text-[#CBD5E1] space-y-1">
                        {attr.supportingEvidence.map((ev) => (
                          <p key={ev}>• {ev}</p>
                        ))}
                      </div>
                      <p className="text-[10px] text-[#FFAA52]/90">{attr.limitation}</p>
                      <p className="text-[10px] text-[#8E9BB4] pt-1 border-t border-white/6">
                        {attr.comparisonNote}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Feedback / Flag Fact or Rating */}
              <div className="rounded-xl bg-[#0D1324] border border-white/10 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 font-semibold text-[#F5F6FA]">
                      <Flag className="w-3.5 h-3.5 text-[#E8BD64]" />
                      Spot an inaccuracy in this movie record?
                    </div>
                    <p className="text-[11px] text-[#A0A9BC] mt-0.5">
                      Flag a fact, movie version, or rating for manual admin review. Nothing changes automatically.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReportOpen((v) => !v);
                      setReportMsg(null);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#141D32] border border-[#E8BD64]/35 text-[11px] font-semibold text-[#E8BD64] hover:bg-[#E8BD64]/12 cursor-pointer"
                  >
                    {reportOpen ? 'Hide Form' : 'Report Fact / Rating'}
                  </button>
                </div>

                {reportOpen && (
                  <form onSubmit={(e) => void submitReport(e)} className="space-y-3 pt-2 border-t border-white/8">
                    <div>
                      <label className="block text-[10px] font-mono uppercase tracking-wider text-[#8E9BB4] mb-1">
                        Category
                      </label>
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        className="w-full sm:w-auto px-3 py-2 rounded-lg bg-[#141D32] border border-white/12 text-xs text-[#F5F6FA] focus:border-[#32D5F5] focus:outline-none"
                      >
                        {REPORT_CATEGORIES.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-mono uppercase tracking-wider text-[#8E9BB4] mb-1">
                        Details (min 10 characters)
                      </label>
                      <textarea
                        value={details}
                        onChange={(e) => setDetails(e.target.value)}
                        rows={3}
                        placeholder="Describe which movie feat, rating, or version detail should be reviewed..."
                        className="w-full px-3 py-2 rounded-lg bg-[#141D32] border border-white/12 text-xs text-[#F5F6FA] placeholder-[#8E9BB4] focus:border-[#32D5F5] focus:outline-none resize-y"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="px-4 py-2 rounded-lg bg-[#9B6DFF] text-white font-semibold text-xs hover:bg-[#8A58F5] disabled:opacity-50 cursor-pointer"
                      >
                        {submitting ? 'Submitting...' : 'Submit for Admin Review'}
                      </button>
                      {reportMsg && (
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] ${
                            reportMsg.ok ? 'text-[#36D399]' : 'text-[#FF8A9B]'
                          }`}
                        >
                          {reportMsg.ok && <CheckCircle2 className="w-3.5 h-3.5" />}
                          {reportMsg.text}
                        </span>
                      )}
                    </div>
                  </form>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
