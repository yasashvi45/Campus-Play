import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ClipboardCheck,
  Download,
  EyeOff,
  FileSpreadsheet,
  Image as ImageIcon,
  Link2Off,
  Loader2,
  Save,
  Search,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import type {
  ArtworkAuditSummary,
  ArtworkStatus,
  BulkCsvImportResult,
  CharacterCompletenessReport,
  CharacterRecord,
  CharacterVerificationSummary,
  LicenseStatus,
  RankAuditReport,
} from '../shared/types.ts';
import { apiRequest, getActiveBearerToken } from '../lib/api.ts';
import { getFetchCredentials, resolveApiUrl } from '../lib/config.ts';
import { PremiumButton } from './PremiumButton.tsx';
import { PremiumSelect } from './PremiumSelect.tsx';

interface AdminCharacterManagerProps {
  open: boolean;
  onClose: () => void;
  onCatalogUpdated: () => Promise<void> | void;
}

interface TmdbCandidate {
  url: string;
  previewUrl: string;
  kind: 'movie_poster' | 'movie_still';
  width: number;
  height: number;
  aspectRatio: number | null;
  source: string;
  attribution: string;
  requiresManualApproval: boolean;
}

interface TmdbCandidatesResponse {
  configured: boolean;
  movie: { id: number; title: string; releaseDate: string } | null;
  creditMatch: { tmdbPersonId: number; actorName: string; characterRole: string } | null;
  candidates: TmdbCandidate[];
  attributionNote?: string;
  verificationWarning?: string;
  error?: string;
}

type AdminTab = 'review' | 'csv' | 'upload' | 'audit';

const LICENSE_OPTIONS: Array<{ value: LicenseStatus; label: string }> = [
  { value: 'UNKNOWN', label: 'Unknown (blocks approval)' },
  { value: 'LICENSED', label: 'Licensed' },
  { value: 'PRESS_KIT', label: 'Official Press Kit' },
  { value: 'ATTRIBUTION_REQUIRED', label: 'Attribution Required' },
  { value: 'FAIR_USE_REVIEW', label: 'Fair Use Review (blocks approval)' },
  { value: 'UNLICENSED', label: 'Unlicensed (blocked)' },
  { value: 'ORIGINAL_ARTWORK', label: 'Original Fallback Artwork' },
];

const REJECT_STATUS_OPTIONS: Array<{ value: ArtworkStatus; label: string }> = [
  { value: 'REJECTED', label: 'Rejected (General)' },
  { value: 'WRONG_CHARACTER', label: 'Wrong Character' },
  { value: 'WRONG_MOVIE', label: 'Wrong Movie' },
  { value: 'WRONG_VERSION', label: 'Wrong Cinematic Version' },
  { value: 'DUPLICATE', label: 'Duplicate Image' },
  { value: 'BROKEN', label: 'Broken / Unreachable URL' },
  { value: 'LICENSE_REVIEW', label: 'Needs License Review (Keep URL)' },
];

function stripLicenseTag(raw: string | undefined): string {
  return (raw ?? '').replace(/\[LICENSE:[^\]]+\]/gi, '').trim();
}

function artworkBadgeClass(status: ArtworkStatus | undefined): string {
  switch (status) {
    case 'VERIFIED_AUTHENTIC':
      return 'bg-[#36D399]/18 border-[#36D399]/45 text-[#36D399]';
    case 'PENDING_REVIEW':
      return 'bg-[#32D5F5]/16 border-[#32D5F5]/45 text-[#32D5F5]';
    case 'LICENSE_REVIEW':
      return 'bg-[#E8BD64]/16 border-[#E8BD64]/45 text-[#E8BD64]';
    case 'BROKEN':
    case 'REJECTED':
    case 'WRONG_CHARACTER':
    case 'WRONG_MOVIE':
    case 'WRONG_VERSION':
    case 'DUPLICATE':
      return 'bg-[#FF526A]/16 border-[#FF526A]/45 text-[#FF8A9B]';
    default:
      return 'bg-white/6 border-white/15 text-[#C8D0E0]';
  }
}

export function AdminCharacterManager({
  open,
  onClose,
  onCatalogUpdated,
}: AdminCharacterManagerProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('review');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [characters, setCharacters] = useState<CharacterRecord[]>([]);
  const [report, setReport] = useState<CharacterCompletenessReport | null>(null);
  const [audit, setAudit] = useState<ArtworkAuditSummary | null>(null);
  const [verificationSummary, setVerificationSummary] = useState<CharacterVerificationSummary | null>(null);
  const [rankAudit, setRankAudit] = useState<RankAuditReport | null>(null);
  const [duplicates, setDuplicates] = useState<Record<string, string[]>>({});
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<
    | 'all'
    | 'pending_review'
    | 'license_review'
    | 'fallback'
    | 'verified'
    | 'rejected'
    | 'broken'
    | 'duplicate'
    | 'needs_review_elig'
    | 'disabled'
  >('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [draft, setDraft] = useState<{
    name: string;
    actor: string;
    movieTitle: string;
    movieYear: string;
    universe: string;
    movieVersion: string;
    imageUrl: string;
    imageSource: string;
    imageAttribution: string;
    licenseStatus: LicenseStatus;
    pendingReason: string;
    verificationStatus: 'verified' | 'awaiting_artwork';
    isEnabled: boolean;
  } | null>(null);

  const [manualChecks, setManualChecks] = useState({
    characterMatch: false,
    actorMatch: false,
    versionMatch: false,
    movieMatch: false,
  });
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectStatus, setRejectStatus] = useState<ArtworkStatus>('REJECTED');
  const [rejectOpen, setRejectOpen] = useState(false);

  const [saving, setSaving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<{ ok: boolean; reason: string } | null>(null);

  const [auditingUrls, setAuditingUrls] = useState(false);
  const [brokenSummary, setBrokenSummary] = useState<{
    checkedCount: number;
    brokenCount: number;
    brokenImageUrls: Array<{ id: string; name: string; imageUrl: string; reason: string }>;
  } | null>(null);

  const [tmdbCandidates, setTmdbCandidates] = useState<TmdbCandidate[]>([]);
  const [tmdbMovie, setTmdbMovie] = useState<TmdbCandidatesResponse['movie']>(null);
  const [tmdbCredit, setTmdbCredit] = useState<TmdbCandidatesResponse['creditMatch']>(null);
  const [tmdbSearching, setTmdbSearching] = useState(false);
  const [tmdbStatus, setTmdbStatus] = useState<string | null>(null);

  // Bulk CSV state
  const [csvText, setCsvText] = useState('');
  const [checkRemoteLinks, setCheckRemoteLinks] = useState(true);
  const [csvBusy, setCsvBusy] = useState(false);
  const [csvResult, setCsvResult] = useState<BulkCsvImportResult | null>(null);

  // Manual upload state
  const [uploadCharId, setUploadCharId] = useState('');
  const [uploadFileName, setUploadFileName] = useState('');
  const [uploadDataUrl, setUploadDataUrl] = useState('');
  const [uploadDims, setUploadDims] = useState('');
  const [uploadSourceName, setUploadSourceName] = useState('');
  const [uploadSourceUrl, setUploadSourceUrl] = useState('');
  const [uploadAttribution, setUploadAttribution] = useState('');
  const [uploadLicense, setUploadLicense] = useState<LicenseStatus>('PRESS_KIT');
  const [uploadNotes, setUploadNotes] = useState('');
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const loadAdminCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{
        characters: CharacterRecord[];
        report: CharacterCompletenessReport;
        artworkAudit?: ArtworkAuditSummary;
        verificationSummary?: CharacterVerificationSummary;
        rankAudit?: RankAuditReport;
        duplicates: Record<string, string[]>;
      }>('/api/admin/characters');
      setCharacters(data.characters);
      setReport(data.report);
      if (data.artworkAudit) setAudit(data.artworkAudit);
      if (data.verificationSummary) setVerificationSummary(data.verificationSummary);
      if (data.rankAudit) setRankAudit(data.rankAudit);
      setDuplicates(data.duplicates ?? {});
      if (!uploadCharId && data.characters[0]) {
        setUploadCharId(data.characters[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin access required.');
    } finally {
      setLoading(false);
    }
  }, [uploadCharId]);

  useEffect(() => {
    if (open) {
      void loadAdminCatalog();
    }
  }, [open, loadAdminCatalog]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (previewUrl) setPreviewUrl(null);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, previewUrl, onClose]);

  const selected = useMemo(
    () => characters.find((c) => c.id === selectedId) ?? null,
    [characters, selectedId],
  );

  useEffect(() => {
    if (!selected) {
      setDraft(null);
      setValidationResult(null);
      return;
    }
    setDraft({
      name: selected.name,
      actor: selected.actor,
      movieTitle: selected.movieTitle,
      movieYear: String(selected.movieYear),
      universe: selected.universe,
      movieVersion: selected.movieVersion,
      imageUrl: selected.imageUrl ?? '',
      imageSource: selected.imageSource ?? '',
      imageAttribution: stripLicenseTag(selected.imageAttribution),
      licenseStatus: selected.licenseStatus ?? (selected.imageUrl ? 'UNKNOWN' : 'ORIGINAL_ARTWORK'),
      pendingReason: selected.pendingReason ?? '',
      verificationStatus: selected.verificationStatus,
      isEnabled: selected.isEnabled !== false,
    });
    setManualChecks({
      characterMatch: false,
      actorMatch: false,
      versionMatch: false,
      movieMatch: false,
    });
    setAllowDuplicate(false);
    setRejectReason('');
    setRejectStatus('REJECTED');
    setRejectOpen(false);
    setValidationResult(null);
    setTmdbCandidates([]);
    setTmdbMovie(null);
    setTmdbCredit(null);
    setTmdbStatus(null);
  }, [selected]);

  const duplicateUrlSet = useMemo(() => new Set(Object.keys(duplicates)), [duplicates]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return characters.filter((c) => {
      const art = c.artworkStatus ?? 'ORIGINAL_FALLBACK_ARTWORK';
      if (filter === 'pending_review' && art !== 'PENDING_REVIEW') return false;
      if (filter === 'license_review' && art !== 'LICENSE_REVIEW') return false;
      if (filter === 'fallback' && art !== 'ORIGINAL_FALLBACK_ARTWORK') return false;
      if (filter === 'verified' && art !== 'VERIFIED_AUTHENTIC') return false;
      if (filter === 'broken' && art !== 'BROKEN') return false;
      if (
        filter === 'rejected' &&
        !['REJECTED', 'WRONG_CHARACTER', 'WRONG_MOVIE', 'WRONG_VERSION'].includes(art)
      ) {
        return false;
      }
      if (filter === 'needs_review_elig' && c.eligibilityStatus !== 'NEEDS_MANUAL_REVIEW') return false;
      if (filter === 'disabled' && c.isEnabled !== false) return false;
      if (filter === 'duplicate' && (!c.imageUrl || !duplicateUrlSet.has(c.imageUrl.trim()))) return false;
      if (!q) return true;
      return `${c.name} ${c.actor} ${c.movieTitle} ${c.universe} ${c.movieVersion} ${c.id}`
        .toLowerCase()
        .includes(q);
    });
  }, [characters, search, filter, duplicateUrlSet]);

  if (!open) return null;

  const allChecksConfirmed =
    manualChecks.characterMatch &&
    manualChecks.actorMatch &&
    manualChecks.versionMatch &&
    manualChecks.movieMatch;

  const licenseCleared =
    draft?.licenseStatus === 'LICENSED' ||
    draft?.licenseStatus === 'PRESS_KIT' ||
    draft?.licenseStatus === 'ATTRIBUTION_REQUIRED';

  const canApproveVerify =
    Boolean(draft?.imageUrl.trim()) &&
    Boolean(draft?.imageSource.trim()) &&
    !/pending/i.test(draft?.imageSource ?? '') &&
    Boolean(draft?.imageAttribution.trim()) &&
    Boolean(licenseCleared) &&
    allChecksConfirmed;

  const applyUpdateResponse = async (res: {
    character: CharacterRecord;
    report: CharacterCompletenessReport;
    artworkAudit?: ArtworkAuditSummary;
    duplicates?: Record<string, string[]>;
  }) => {
    setCharacters((prev) => prev.map((c) => (c.id === res.character.id ? res.character : c)));
    setReport(res.report);
    if (res.artworkAudit) setAudit(res.artworkAudit);
    if (res.duplicates) setDuplicates(res.duplicates);
    await onCatalogUpdated();
  };

  const handleValidateUrl = async () => {
    if (!selected || !draft) return;
    setValidating(true);
    setValidationResult(null);
    try {
      const res = await apiRequest<{ ok: boolean; reason: string }>(
        `/api/admin/characters/${encodeURIComponent(selected.id)}/validate-image`,
        {
          method: 'POST',
          body: JSON.stringify({ imageUrl: draft.imageUrl.trim() || undefined }),
        },
      );
      setValidationResult({
        ok: res.ok,
        reason: `${res.reason} Note: HTTP reachability does not confirm visual character match.`,
      });
    } catch (err) {
      setValidationResult({
        ok: false,
        reason: err instanceof Error ? err.message : 'Validation failed.',
      });
    } finally {
      setValidating(false);
    }
  };

  const handleAuditAllUrls = async () => {
    setAuditingUrls(true);
    setError(null);
    try {
      const res = await apiRequest<{
        checkedCount: number;
        brokenCount: number;
        brokenImageUrls: Array<{ id: string; name: string; imageUrl: string; reason: string }>;
        artworkAudit?: ArtworkAuditSummary;
      }>('/api/admin/characters/audit-urls', { method: 'POST' });
      setBrokenSummary({
        checkedCount: res.checkedCount,
        brokenCount: res.brokenCount,
        brokenImageUrls: res.brokenImageUrls,
      });
      if (res.artworkAudit) setAudit(res.artworkAudit);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'URL audit failed.');
    } finally {
      setAuditingUrls(false);
    }
  };

  const handleFetchCandidates = async () => {
    if (!selected || !draft) return;
    setTmdbSearching(true);
    setTmdbStatus(null);
    setTmdbCandidates([]);
    try {
      const qs = new URLSearchParams({
        movieTitle: draft.movieTitle.trim() || selected.movieTitle,
        movieYear: draft.movieYear.trim() || String(selected.movieYear),
        actor: draft.actor.trim() || selected.actor,
        characterName: draft.name.trim() || selected.name,
      });
      const res = await apiRequest<TmdbCandidatesResponse>(`/api/admin/tmdb/candidates?${qs.toString()}`);
      if (!res.configured) {
        setTmdbStatus(res.error ?? 'TMDB_API_KEY is not configured in server secrets.');
        return;
      }
      setTmdbMovie(res.movie);
      setTmdbCredit(res.creditMatch);
      setTmdbCandidates(res.candidates);
      if (res.error) setTmdbStatus(res.error);
      else if (res.candidates.length === 0) setTmdbStatus('No movie posters or stills returned for this title.');
    } catch (err) {
      setTmdbStatus(err instanceof Error ? err.message : 'TMDB lookup failed.');
    } finally {
      setTmdbSearching(false);
    }
  };

  const handleSave = async (mode: 'verified' | 'pending') => {
    if (!selected || !draft) return;
    setSaving(true);
    setError(null);
    try {
      const trimmedUrl = draft.imageUrl.trim() || null;
      const yearNum = Number(draft.movieYear);
      const nextStatus: ArtworkStatus =
        mode === 'verified'
          ? 'VERIFIED_AUTHENTIC'
          : trimmedUrl
            ? licenseCleared
              ? 'PENDING_REVIEW'
              : 'LICENSE_REVIEW'
            : 'ORIGINAL_FALLBACK_ARTWORK';
      const res = await apiRequest<{
        character: CharacterRecord;
        report: CharacterCompletenessReport;
        artworkAudit?: ArtworkAuditSummary;
        duplicates?: Record<string, string[]>;
      }>(`/api/admin/characters/${encodeURIComponent(selected.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: draft.name.trim(),
          actor: draft.actor.trim(),
          movieTitle: draft.movieTitle.trim(),
          movieYear: Number.isFinite(yearNum) ? yearNum : selected.movieYear,
          universe: draft.universe.trim(),
          movieVersion: draft.movieVersion.trim(),
          imageUrl: trimmedUrl,
          imageSource: draft.imageSource.trim(),
          imageAttribution: draft.imageAttribution.trim(),
          licenseStatus: draft.licenseStatus,
          artworkStatus: nextStatus,
          verificationStatus: mode === 'verified' ? 'verified' : 'awaiting_artwork',
          pendingReason:
            mode === 'verified'
              ? null
              : draft.pendingReason.trim() || 'Awaiting verified theatrical movie artwork',
          isEnabled: draft.isEnabled,
          allowDuplicate,
          manualChecks: mode === 'verified' ? manualChecks : undefined,
        }),
      });
      await applyUpdateResponse(res);
      setValidationResult({
        ok: true,
        reason:
          mode === 'verified'
            ? 'Approved as VERIFIED_AUTHENTIC movie portrait.'
            : `Saved with status ${res.character.artworkStatus ?? nextStatus}.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleRejectImage = async () => {
    if (!selected || rejectReason.trim().length < 3) return;
    setRejecting(true);
    setError(null);
    try {
      const res = await apiRequest<{
        character: CharacterRecord;
        report: CharacterCompletenessReport;
        artworkAudit?: ArtworkAuditSummary;
        duplicates?: Record<string, string[]>;
      }>(`/api/admin/characters/${encodeURIComponent(selected.id)}/reject-image`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReason.trim(), artworkStatus: rejectStatus }),
      });
      await applyUpdateResponse(res);
      setRejectOpen(false);
      setRejectReason('');
      setValidationResult({
        ok: true,
        reason: `Marked ${rejectStatus} and recorded reason.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rejection failed.');
    } finally {
      setRejecting(false);
    }
  };

  const handleDownloadCsvTemplate = async () => {
    try {
      const token = await getActiveBearerToken();
      const resp = await fetch(resolveApiUrl('/api/admin/artwork/csv-template'), {
        credentials: getFetchCredentials(),
        headers: {
          'X-Requested-With': 'CampusPlay',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'campus-play-artwork-template.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not download CSV template.');
    }
  };

  const handleCsvFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result ?? ''));
      setCsvResult(null);
    };
    reader.readAsText(file);
  };

  const handleRunCsv = async (dryRun: boolean) => {
    if (!csvText.trim()) return;
    setCsvBusy(true);
    setError(null);
    try {
      const res = await apiRequest<BulkCsvImportResult & { artworkAudit?: ArtworkAuditSummary }>(
        '/api/admin/artwork/bulk-csv',
        {
          method: 'POST',
          body: JSON.stringify({ csvText, dryRun, checkRemoteLinks }),
        },
      );
      setCsvResult(res);
      if (res.artworkAudit) setAudit(res.artworkAudit);
      if (!dryRun && res.importedRows > 0) {
        await loadAdminCatalog();
        await onCatalogUpdated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk CSV operation failed.');
    } finally {
      setCsvBusy(false);
    }
  };

  const handleUploadFileSelect = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setUploadFeedback(null);
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setUploadFeedback({ ok: false, msg: 'Unsupported file type. Choose JPEG, PNG, or WebP.' });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setUploadFeedback({ ok: false, msg: 'File exceeds the 5 MB limit.' });
      return;
    }
    setUploadFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      setUploadDataUrl(dataUrl);
      const img = new Image();
      img.onload = () => setUploadDims(`${img.naturalWidth}×${img.naturalHeight}px`);
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleManualUpload = async () => {
    if (!uploadCharId || !uploadDataUrl || !uploadSourceName.trim()) return;
    setUploadBusy(true);
    setUploadFeedback(null);
    setError(null);
    try {
      const res = await apiRequest<{
        storageConfigured: boolean;
        character: CharacterRecord;
        artworkAudit?: ArtworkAuditSummary;
        report: CharacterCompletenessReport;
        duplicates?: Record<string, string[]>;
        error?: string;
      }>('/api/admin/artwork/upload', {
        method: 'POST',
        body: JSON.stringify({
          characterId: uploadCharId,
          dataBase64: uploadDataUrl,
          sourceName: uploadSourceName.trim(),
          sourceUrl: uploadSourceUrl.trim() || undefined,
          attribution: uploadAttribution.trim() || undefined,
          licenseStatus: uploadLicense,
          notes: uploadNotes.trim() || undefined,
        }),
      });
      await applyUpdateResponse(res);
      setUploadFeedback({
        ok: true,
        msg: `Uploaded for ${res.character.name} with status ${res.character.artworkStatus ?? 'PENDING_REVIEW'}. Human 4-point confirmation still required before approval.`,
      });
      setUploadDataUrl('');
      setUploadFileName('');
      setUploadDims('');
    } catch (err) {
      setUploadFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Upload failed.',
      });
    } finally {
      setUploadBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-2 sm:p-5">
      <button
        type="button"
        aria-label="Close admin database manager"
        onClick={onClose}
        className="absolute inset-0 bg-black/80 backdrop-blur-sm cursor-pointer"
      />
      <div className="relative z-10 w-full max-w-6xl max-h-[94dvh] flex flex-col rounded-2xl bg-[#0B1020] border border-white/14 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#E8BD64]/16 border border-[#E8BD64]/40 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-[#E8BD64]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-xl font-bold text-[#F5F6FA] leading-none">
                Admin Artwork &amp; Verification Manager
              </h2>
              <p className="text-[11px] text-[#A0A9BC] mt-0.5 truncate">
                TMDB{' '}
                <span className={(audit?.tmdbConfigured ?? report?.tmdbConfigured) ? 'text-[#36D399] font-semibold' : 'text-[#FFAA52] font-semibold'}>
                  {(audit?.tmdbConfigured ?? report?.tmdbConfigured) ? 'Configured' : 'Key Not Set'}
                </span>
                {' · '}
                Upload Storage{' '}
                <span className={audit?.uploadStorageConfigured ? 'text-[#36D399] font-semibold' : 'text-[#FFAA52] font-semibold'}>
                  {audit?.uploadStorageConfigured ? 'Persistent' : 'Not Configured'}
                </span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={auditingUrls}
              onClick={() => void handleAuditAllUrls()}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#141D32] border border-white/12 text-[11px] font-semibold text-[#C8D0E0] hover:border-[#32D5F5]/50 cursor-pointer disabled:opacity-50"
            >
              {auditingUrls ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2Off className="w-3.5 h-3.5 text-[#32D5F5]" />}
              Audit URLs
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-2 rounded-xl bg-[#141D32] text-[#A0A9BC] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Metrics Strip */}
        {audit && (
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-2 px-4 py-2 bg-[#070B16] border-b border-white/8 text-center shrink-0">
            <div><div className="font-mono text-sm font-bold text-[#36D399]">{audit.enabledCharacters}</div><div className="text-[10px] text-[#A0A9BC]">Enabled</div></div>
            <div><div className="font-mono text-sm font-bold text-[#32D5F5]">{audit.verifiedPortraits}</div><div className="text-[10px] text-[#A0A9BC]">Verified</div></div>
            <div><div className="font-mono text-sm font-bold text-[#32D5F5]">{audit.pendingReviewImages}</div><div className="text-[10px] text-[#A0A9BC]">Review</div></div>
            <div><div className="font-mono text-sm font-bold text-[#E8BD64]">{audit.licenseReviewImages}</div><div className="text-[10px] text-[#A0A9BC]">License</div></div>
            <div><div className="font-mono text-sm font-bold text-[#C8D0E0]">{audit.fallbackArtworks}</div><div className="text-[10px] text-[#A0A9BC]">Fallback</div></div>
            <div><div className="font-mono text-sm font-bold text-[#FF8A9B]">{audit.rejectedImages}</div><div className="text-[10px] text-[#A0A9BC]">Rejected</div></div>
            <div><div className="font-mono text-sm font-bold text-[#FF526A]">{audit.brokenImages}</div><div className="text-[10px] text-[#A0A9BC]">Broken</div></div>
            <div><div className="font-mono text-sm font-bold text-[#FF526A]">{audit.duplicateImageAssignments}</div><div className="text-[10px] text-[#A0A9BC]">Dup URLs</div></div>
          </div>
        )}

        {/* Tab Bar */}
        <div className="flex items-center gap-1.5 px-4 py-2 bg-[#0D1324] border-b border-white/8 overflow-x-auto shrink-0">
          {([
            { id: 'review', label: 'Artwork Review', icon: ImageIcon },
            { id: 'csv', label: 'Bulk CSV Import', icon: FileSpreadsheet },
            { id: 'upload', label: 'Manual Upload', icon: Upload },
            { id: 'audit', label: 'Verification & Rank Audit', icon: ClipboardCheck },
          ] as const).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  activeTab === t.id
                    ? 'bg-[#E8BD64] text-[#070914]'
                    : 'bg-[#141D32] text-[#C8D0E0] hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {brokenSummary && (
          <div className="mx-4 mt-2.5 rounded-xl bg-[#141D32] border border-[#32D5F5]/30 px-3 py-2 text-xs text-[#C8D0E0] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <span>
              URL Audit: checked <strong>{brokenSummary.checkedCount}</strong> URL(s),{' '}
              <strong className={brokenSummary.brokenCount ? 'text-[#FF526A]' : 'text-[#36D399]'}>
                {brokenSummary.brokenCount} broken
              </strong>.
            </span>
            <button type="button" onClick={() => setBrokenSummary(null)} className="text-[11px] text-[#A0A9BC] hover:text-white cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {error && (
          <div className="mx-4 mt-2.5 rounded-xl bg-[#FF526A]/15 border border-[#FF526A]/40 px-3 py-2 text-xs text-[#FFABB7] shrink-0">
            {error}
          </div>
        )}

        {/* ================= TAB 1: ARTWORK REVIEW ================= */}
        {activeTab === 'review' && (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[330px_1fr] overflow-hidden">
            <div className="flex flex-col border-b lg:border-b-0 lg:border-r border-white/10 min-h-0">
              <div className="p-3 space-y-2 border-b border-white/8 shrink-0">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#7E8AA3] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name, actor, movie, ID..."
                    className="w-full min-h-[38px] pl-8 pr-3 rounded-xl bg-[#141D32] border border-white/10 text-xs text-[#F5F6FA] focus:border-[#E8BD64] focus:outline-none"
                  />
                </div>
                <PremiumSelect
                  compact
                  value={filter}
                  options={[
                    { value: 'all', label: `All (${characters.length})` },
                    { value: 'pending_review', label: 'Pending Review' },
                    { value: 'license_review', label: 'License Review' },
                    { value: 'fallback', label: 'Illustrative Fallback' },
                    { value: 'verified', label: 'Verified Authentic' },
                    { value: 'rejected', label: 'Rejected / Mismatch' },
                    { value: 'broken', label: 'Broken URLs' },
                    { value: 'duplicate', label: 'Duplicate URLs' },
                    { value: 'needs_review_elig', label: 'Eligibility Manual Review' },
                    { value: 'disabled', label: 'Disabled / Excluded' },
                  ]}
                  onChange={(v) => setFilter(v as typeof filter)}
                />
              </div>

              <div className="flex-1 overflow-y-auto clean-scroll p-2 space-y-1">
                {loading ? (
                  <div className="py-12 flex items-center justify-center text-xs text-[#A0A9BC] gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Loading catalog...
                  </div>
                ) : (
                  filtered.map((c) => {
                    const isActive = c.id === selectedId;
                    const art = c.artworkStatus ?? 'ORIGINAL_FALLBACK_ARTWORK';
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelectedId(c.id)}
                        className={`w-full text-left rounded-xl px-3 py-2 border transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#E8BD64]/14 border-[#E8BD64]/50'
                            : 'bg-[#141D32]/50 border-white/6 hover:border-white/18'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#F5F6FA] truncate">{c.name}</span>
                          {c.isEnabled === false ? (
                            <EyeOff className="w-3 h-3 text-[#FF526A] shrink-0" />
                          ) : art === 'VERIFIED_AUTHENTIC' ? (
                            <CheckCircle2 className="w-3 h-3 text-[#36D399] shrink-0" />
                          ) : ['REJECTED', 'WRONG_CHARACTER', 'WRONG_MOVIE', 'WRONG_VERSION', 'BROKEN'].includes(art) ? (
                            <Ban className="w-3 h-3 text-[#FF526A] shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3 h-3 text-[#FFAA52] shrink-0" />
                          )}
                        </div>
                        <div className="text-[10px] text-[#A0A9BC] truncate">
                          {c.actor} · {c.movieTitle} ({c.movieYear})
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto clean-scroll p-4 space-y-4">
              {!selected || !draft ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-xs text-[#A0A9BC] py-16">
                  <ImageIcon className="w-8 h-8 mb-2 opacity-40" />
                  Select a character to review artwork authenticity, license rights, evidence, and 4-point approval checks.
                </div>
              ) : (
                <>
                  <div className="rounded-xl bg-[#141D32]/80 border border-white/10 p-3 flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-semibold ${artworkBadgeClass(selected.artworkStatus)}`}>
                          {selected.artworkStatus ?? 'ORIGINAL_FALLBACK_ARTWORK'}
                        </span>
                        <span className="px-2 py-0.5 rounded-md border border-white/12 bg-white/5 text-[10px] font-mono text-[#C8D0E0]">
                          {selected.eligibilityStatus ?? 'VERIFIED_ELIGIBLE'}
                        </span>
                        <span className="text-[10px] font-mono text-[#7E8AA3]">{selected.id}</span>
                      </div>
                      <div className="font-display text-2xl font-bold text-[#F5F6FA] leading-tight">
                        {selected.name}{' '}
                        <span className="text-xs font-mono text-[#E8BD64]">
                          {selected.tier}-Tier · #{selected.globalRank}
                        </span>
                      </div>
                      <div className="text-xs text-[#C8D0E0]">
                        <strong>Actor:</strong> {selected.actor} · <strong>Movie:</strong> {selected.movieTitle} ({selected.movieYear})
                      </div>
                      <div className="text-[11px] text-[#A0A9BC]">
                        <strong>Version:</strong> {selected.movieVersion} · <strong>Universe:</strong> {selected.universe}
                      </div>
                      {selected.eligibilityNote && (
                        <div className="text-[11px] text-[#8E9BB4]">
                          <strong>Verification:</strong> {selected.eligibilityNote}
                        </div>
                      )}
                      {selected.appearanceHistory && selected.appearanceHistory.length > 0 && (
                        <div className="text-[11px] text-[#8E9BB4]">
                          <strong>Appearance History:</strong> {selected.appearanceHistory.join(' · ')}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, isEnabled: !draft.isEnabled })}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                        draft.isEnabled
                          ? 'bg-[#36D399]/15 border-[#36D399]/40 text-[#36D399]'
                          : 'bg-[#FF526A]/15 border-[#FF526A]/40 text-[#FF8A9B]'
                      }`}
                    >
                      {draft.isEnabled ? 'Enabled in Pools' : 'Excluded (Historical)'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-[150px_1fr] gap-4">
                    <button
                      type="button"
                      onClick={() => draft.imageUrl.trim() && setPreviewUrl(draft.imageUrl.trim())}
                      className="w-[150px] h-[200px] rounded-xl border border-white/14 bg-[#070B16] overflow-hidden flex items-center justify-center text-center p-2 cursor-pointer"
                    >
                      {draft.imageUrl.trim() ? (
                        <img
                          src={draft.imageUrl.trim()}
                          alt={`${draft.name} preview`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover object-[center_18%]"
                        />
                      ) : (
                        <span className="text-[10px] font-mono text-[#C8D0E0]">ILLUSTRATIVE FALLBACK</span>
                      )}
                    </button>

                    <div className="space-y-2.5">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold text-[#C8D0E0]">Candidate Image URL (HTTPS or persistent upload path)</span>
                        <input
                          type="url"
                          value={draft.imageUrl}
                          onChange={(e) => {
                            setDraft({ ...draft, imageUrl: e.target.value, verificationStatus: 'awaiting_artwork' });
                            setManualChecks({ characterMatch: false, actorMatch: false, versionMatch: false, movieMatch: false });
                          }}
                          placeholder="https://..."
                          className="w-full min-h-[38px] px-3 rounded-xl bg-[#141D32] border border-white/12 text-xs font-mono text-[#F5F6FA] focus:border-[#E8BD64] focus:outline-none"
                        />
                      </label>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={draft.imageSource}
                          onChange={(e) => setDraft({ ...draft, imageSource: e.target.value })}
                          placeholder="Source (e.g. Official Press Kit / TMDB)"
                          className="min-h-[36px] px-3 rounded-lg bg-[#141D32] border border-white/10 text-xs text-[#F5F6FA]"
                        />
                        <input
                          type="text"
                          value={draft.imageAttribution}
                          onChange={(e) => setDraft({ ...draft, imageAttribution: e.target.value })}
                          placeholder="Attribution notice (required)"
                          className="min-h-[36px] px-3 rounded-lg bg-[#141D32] border border-white/10 text-xs text-[#F5F6FA]"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
                        <PremiumSelect
                          compact
                          sheetTitle="Usage-Rights License Status"
                          value={draft.licenseStatus}
                          options={LICENSE_OPTIONS}
                          onChange={(v) => setDraft({ ...draft, licenseStatus: v as LicenseStatus })}
                        />
                        <div className="text-[11px] text-[#A0A9BC]">
                          {licenseCleared ? (
                            <span className="text-[#36D399]">License cleared for approval</span>
                          ) : (
                            <span className="text-[#E8BD64]">Rights review required before verifying</span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <PremiumButton size="sm" variant="secondary" loading={validating} onClick={() => void handleValidateUrl()}>
                          Check Reachability &amp; Uniqueness
                        </PremiumButton>
                        <button
                          type="button"
                          onClick={() => setRejectOpen((v) => !v)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#FF526A]/16 border border-[#FF526A]/40 text-xs font-semibold text-[#FF8A9B] cursor-pointer"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          Reject / Flag
                        </button>
                      </div>

                      {validationResult && (
                        <div className={`text-xs font-medium ${validationResult.ok ? 'text-[#36D399]' : 'text-[#FF8A9B]'}`}>
                          {validationResult.reason}
                        </div>
                      )}

                      <label className="flex items-center gap-2 text-[11px] text-[#A0A9BC] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allowDuplicate}
                          onChange={(e) => setAllowDuplicate(e.target.checked)}
                        />
                        Authorize duplicate image reuse (blocked by default)
                      </label>
                    </div>
                  </div>

                  {rejectOpen && (
                    <div className="rounded-xl bg-[#FF526A]/10 border border-[#FF526A]/35 p-3 space-y-2">
                      <div className="text-xs font-semibold text-[#FF8A9B]">Categorized Rejection / Review Flag</div>
                      <div className="grid grid-cols-1 sm:grid-cols-[220px_1fr] gap-2">
                        <PremiumSelect
                          compact
                          value={rejectStatus}
                          options={REJECT_STATUS_OPTIONS}
                          onChange={(v) => setRejectStatus(v as ArtworkStatus)}
                        />
                        <input
                          type="text"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Reason (e.g. wrong suit, wrong movie, license unclear)..."
                          className="w-full min-h-[36px] px-3 rounded-lg bg-[#0B1020] border border-[#FF526A]/35 text-xs text-[#F5F6FA]"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => setRejectOpen(false)} className="px-3 py-1.5 text-xs text-[#A0A9BC] cursor-pointer">
                          Cancel
                        </button>
                        <PremiumButton
                          size="sm"
                          variant="secondary"
                          loading={rejecting}
                          disabled={rejectReason.trim().length < 3}
                          onClick={() => void handleRejectImage()}
                        >
                          Confirm {rejectStatus}
                        </PremiumButton>
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl bg-[#141D32]/65 border border-[#E8BD64]/25 p-3 space-y-2">
                    <div className="text-xs font-semibold text-[#E8BD64]">
                      4-Point Human Confirmation (required before VERIFIED_AUTHENTIC)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[#C8D0E0]">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" checked={manualChecks.characterMatch} onChange={(e) => setManualChecks({ ...manualChecks, characterMatch: e.target.checked })} />
                        Matches character ({selected.name})
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" checked={manualChecks.actorMatch} onChange={(e) => setManualChecks({ ...manualChecks, actorMatch: e.target.checked })} />
                        Matches actor ({selected.actor})
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" checked={manualChecks.versionMatch} onChange={(e) => setManualChecks({ ...manualChecks, versionMatch: e.target.checked })} />
                        Matches version ({selected.movieVersion})
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" checked={manualChecks.movieMatch} onChange={(e) => setManualChecks({ ...manualChecks, movieMatch: e.target.checked })} />
                        Matches movie ({selected.movieTitle} {selected.movieYear})
                      </label>
                    </div>
                  </div>

                  {/* TMDB Optional Lookup */}
                  <div className="rounded-xl bg-[#141D32]/65 border border-white/10 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-semibold text-[#32D5F5]">Optional TMDB Movie Stills &amp; Posters</span>
                        <span className="block text-[10px] text-[#A0A9BC]">Server-side TMDB_API_KEY (alternative: use Bulk CSV Import tab)</span>
                      </div>
                      <PremiumButton size="sm" variant="secondary" loading={tmdbSearching} onClick={() => void handleFetchCandidates()}>
                        Fetch Candidates
                      </PremiumButton>
                    </div>
                    {tmdbMovie && (
                      <div className="text-[11px] text-[#C8D0E0]">
                        Movie: <strong>{tmdbMovie.title}</strong> ({tmdbMovie.releaseDate || 'n/a'}) ·{' '}
                        {tmdbCredit ? <span className="text-[#36D399]">{tmdbCredit.actorName}</span> : <span className="text-[#FFAA52]">Manual match required</span>}
                      </div>
                    )}
                    {tmdbStatus && <p className="text-[11px] text-[#FFAA52]">{tmdbStatus}</p>}
                    {tmdbCandidates.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-56 overflow-y-auto clean-scroll">
                        {tmdbCandidates.map((cand) => (
                          <button
                            key={cand.url}
                            type="button"
                            onClick={() => {
                              setDraft({
                                ...draft,
                                imageUrl: cand.url,
                                imageSource: cand.source,
                                imageAttribution: cand.attribution,
                                licenseStatus: 'ATTRIBUTION_REQUIRED',
                                verificationStatus: 'awaiting_artwork',
                              });
                              setManualChecks({ characterMatch: false, actorMatch: false, versionMatch: false, movieMatch: false });
                            }}
                            className="rounded-lg bg-[#0B1020] border border-white/10 hover:border-[#32D5F5]/50 p-1.5 text-left cursor-pointer"
                          >
                            <img src={cand.previewUrl} alt={cand.source} loading="lazy" className="w-full h-24 rounded object-cover object-[center_18%]" />
                            <div className="text-[10px] font-semibold text-[#F5F6FA] mt-1 truncate">{cand.kind === 'movie_poster' ? 'Poster' : 'Still'}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-white/10">
                    <PremiumButton variant="secondary" loading={saving} onClick={() => void handleSave('pending')}>
                      <Save className="w-4 h-4" />
                      Save Draft
                    </PremiumButton>
                    <PremiumButton variant="gold" loading={saving} disabled={!canApproveVerify} onClick={() => void handleSave('verified')}>
                      <CheckCircle2 className="w-4 h-4" />
                      Approve VERIFIED_AUTHENTIC
                    </PremiumButton>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* ================= TAB 2: BULK CSV IMPORT ================= */}
        {activeTab === 'csv' && (
          <div className="flex-1 overflow-y-auto clean-scroll p-4 space-y-4">
            <div className="rounded-xl bg-[#141D32]/80 border border-white/10 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1 max-w-2xl">
                <h3 className="font-display text-xl font-bold text-[#F5F6FA]">Bulk CSV Artwork Import</h3>
                <p className="text-xs text-[#A0A9BC]">
                  Works without TMDB_API_KEY. Upload or paste authorized image mappings using stable <code className="text-[#32D5F5]">character_id</code> values. Valid rows are imported as <strong>PENDING_REVIEW</strong> or <strong>LICENSE_REVIEW</strong> (never auto-approved). Invalid rows are rejected without stopping valid rows.
                </p>
                <p className="text-[10px] font-mono text-[#8E9BB4]">
                  Columns: character_id, character_name, image_url, source_url, source_name, movie_title, actor_name, cinematic_version, license_status, attribution, notes
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadCsvTemplate()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0B1020] border border-white/14 text-xs font-semibold text-[#C8D0E0] hover:border-[#E8BD64]/50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#E8BD64]" />
                  Download Template
                </button>
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#9B6DFF]/18 border border-[#9B6DFF]/45 text-xs font-semibold text-[#F5F6FA] cursor-pointer">
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Load CSV File
                  <input type="file" accept=".csv,text/csv" onChange={handleCsvFileChange} className="hidden" />
                </label>
              </div>
            </div>

            <textarea
              value={csvText}
              onChange={(e) => {
                setCsvText(e.target.value);
                setCsvResult(null);
              }}
              rows={7}
              placeholder="Paste CSV rows here (including header row)..."
              className="w-full p-3 rounded-xl bg-[#070B16] border border-white/12 text-xs font-mono text-[#F5F6FA] focus:border-[#E8BD64] focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-[#C8D0E0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={checkRemoteLinks}
                  onChange={(e) => setCheckRemoteLinks(e.target.checked)}
                />
                Verify live image link reachability, format &amp; SHA-256 content duplicates
              </label>
              <div className="flex items-center gap-2">
                <PremiumButton variant="secondary" loading={csvBusy} disabled={!csvText.trim()} onClick={() => void handleRunCsv(true)}>
                  Preview &amp; Validate
                </PremiumButton>
                <PremiumButton
                  variant="gold"
                  loading={csvBusy}
                  disabled={!csvResult || csvResult.validRows === 0}
                  onClick={() => void handleRunCsv(false)}
                >
                  Import {csvResult?.validRows ?? 0} Valid Row(s)
                </PremiumButton>
              </div>
            </div>

            {csvResult && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-center">
                  <div className="rounded-xl bg-[#141D32] p-2"><div className="font-mono font-bold text-[#F5F6FA]">{csvResult.totalRows}</div><div className="text-[10px] text-[#A0A9BC]">Total Rows</div></div>
                  <div className="rounded-xl bg-[#141D32] p-2"><div className="font-mono font-bold text-[#36D399]">{csvResult.validRows}</div><div className="text-[10px] text-[#A0A9BC]">Valid</div></div>
                  <div className="rounded-xl bg-[#141D32] p-2"><div className="font-mono font-bold text-[#32D5F5]">{csvResult.importedRows}</div><div className="text-[10px] text-[#A0A9BC]">Imported</div></div>
                  <div className="rounded-xl bg-[#141D32] p-2"><div className="font-mono font-bold text-[#FF526A]">{csvResult.rejectedRows}</div><div className="text-[10px] text-[#A0A9BC]">Rejected</div></div>
                  <div className="rounded-xl bg-[#141D32] p-2"><div className="font-mono font-bold text-[#FFAA52]">{csvResult.duplicateUrlsFound}</div><div className="text-[10px] text-[#A0A9BC]">Dup URLs</div></div>
                  <div className="rounded-xl bg-[#141D32] p-2"><div className="font-mono font-bold text-[#FFAA52]">{csvResult.duplicateHashesFound}</div><div className="text-[10px] text-[#A0A9BC]">Dup Content</div></div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-white/10">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#141D32] text-[#A0A9BC] text-[10px] uppercase">
                      <tr>
                        <th className="px-3 py-2">Row</th>
                        <th className="px-3 py-2">Character ID</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">License</th>
                        <th className="px-3 py-2">Validation Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/6 bg-[#070B16]">
                      {csvResult.rows.map((r) => (
                        <tr key={`${r.rowNumber}-${r.characterId}`}>
                          <td className="px-3 py-2 font-mono text-[#A0A9BC]">{r.rowNumber}</td>
                          <td className="px-3 py-2">
                            <div className="font-mono text-[#F5F6FA]">{r.characterId || '—'}</div>
                            {r.matchedCharacter && (
                              <div className="text-[10px] text-[#8E9BB4]">{r.matchedCharacter.name} · {r.matchedCharacter.movieTitle}</div>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${artworkBadgeClass(r.proposedStatus)}`}>
                              {r.proposedStatus}
                            </span>
                          </td>
                          <td className="px-3 py-2 font-mono text-[10px] text-[#C8D0E0]">{r.licenseStatus}</td>
                          <td className="px-3 py-2 text-[11px] space-y-0.5">
                            {r.errors.map((e, i) => <div key={i} className="text-[#FF8A9B]">• {e}</div>)}
                            {r.warnings.map((w, i) => <div key={i} className="text-[#E8BD64]">• {w}</div>)}
                            {r.errors.length === 0 && r.warnings.length === 0 && <span className="text-[#36D399]">Ready for review queue</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= TAB 3: MANUAL UPLOAD ================= */}
        {activeTab === 'upload' && (
          <div className="flex-1 overflow-y-auto clean-scroll p-4 space-y-4">
            <div className={`rounded-xl border p-3.5 text-xs ${audit?.uploadStorageConfigured ? 'bg-[#36D399]/10 border-[#36D399]/40 text-[#C8D0E0]' : 'bg-[#FFAA52]/10 border-[#FFAA52]/40 text-[#FFE0B5]'}`}>
              <div className="font-semibold mb-0.5">
                {audit?.uploadStorageConfigured ? 'Persistent Storage Ready' : 'Persistent Storage Not Configured'}
              </div>
              <p>{audit?.uploadStorageNote ?? 'Checking storage configuration...'}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-4">
              <div className="rounded-xl bg-[#070B16] border border-white/12 p-3 flex flex-col items-center justify-center text-center min-h-[220px]">
                {uploadDataUrl ? (
                  <>
                    <img src={uploadDataUrl} alt="Upload preview" className="w-full h-44 object-cover rounded-lg" />
                    <div className="text-[10px] font-mono text-[#A0A9BC] mt-2 truncate w-full">{uploadFileName}</div>
                    {uploadDims && <div className="text-[10px] font-mono text-[#32D5F5]">{uploadDims}</div>}
                  </>
                ) : (
                  <label className="cursor-pointer flex flex-col items-center gap-2 text-xs text-[#A0A9BC]">
                    <Upload className="w-7 h-7 opacity-50" />
                    <span>Select JPEG, PNG, or WebP (max 5 MB, min 200px)</span>
                    <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleUploadFileSelect} className="hidden" />
                  </label>
                )}
              </div>

              <div className="space-y-3">
                <PremiumSelect
                  compact
                  sheetTitle="Target Character"
                  value={uploadCharId}
                  options={characters.map((c) => ({ value: c.id, label: `${c.name} (${c.movieTitle} ${c.movieYear})` }))}
                  onChange={(v) => setUploadCharId(v)}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input type="text" value={uploadSourceName} onChange={(e) => setUploadSourceName(e.target.value)} placeholder="Source name (required)" className="min-h-[38px] px-3 rounded-xl bg-[#141D32] border border-white/12 text-xs text-[#F5F6FA]" />
                  <input type="url" value={uploadSourceUrl} onChange={(e) => setUploadSourceUrl(e.target.value)} placeholder="Source page URL (optional)" className="min-h-[38px] px-3 rounded-xl bg-[#141D32] border border-white/12 text-xs text-[#F5F6FA]" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input type="text" value={uploadAttribution} onChange={(e) => setUploadAttribution(e.target.value)} placeholder="Attribution notice" className="min-h-[38px] px-3 rounded-xl bg-[#141D32] border border-white/12 text-xs text-[#F5F6FA]" />
                  <PremiumSelect compact value={uploadLicense} options={LICENSE_OPTIONS.filter((o) => o.value !== 'ORIGINAL_ARTWORK')} onChange={(v) => setUploadLicense(v as LicenseStatus)} />
                </div>
                <input type="text" value={uploadNotes} onChange={(e) => setUploadNotes(e.target.value)} placeholder="Reviewer notes (optional)" className="w-full min-h-[38px] px-3 rounded-xl bg-[#141D32] border border-white/12 text-xs text-[#F5F6FA]" />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs text-[#32D5F5] underline cursor-pointer">
                    Change image file
                    <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleUploadFileSelect} className="hidden" />
                  </label>
                  <PremiumButton
                    variant="gold"
                    loading={uploadBusy}
                    disabled={!uploadDataUrl || !uploadSourceName.trim() || !audit?.uploadStorageConfigured}
                    onClick={() => void handleManualUpload()}
                  >
                    Upload for Review
                  </PremiumButton>
                </div>
                {uploadFeedback && (
                  <div className={`text-xs ${uploadFeedback.ok ? 'text-[#36D399]' : 'text-[#FF8A9B]'}`}>
                    {uploadFeedback.msg}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 4: VERIFICATION & RANK AUDIT ================= */}
        {activeTab === 'audit' && (
          <div className="flex-1 overflow-y-auto clean-scroll p-4 space-y-5">
            {verificationSummary && (
              <section className="space-y-3">
                <h3 className="font-display text-xl font-bold text-[#F5F6FA]">Character Eligibility Verification (All {verificationSummary.totalCharacters} Records)</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                  {Object.entries(verificationSummary.byStatus).map(([status, count]) => (
                    <div key={status} className="rounded-xl bg-[#141D32] border border-white/8 p-2.5">
                      <div className="font-mono text-lg font-bold text-[#F5F6FA]">{count}</div>
                      <div className="text-[9px] font-mono text-[#A0A9BC] break-all">{status}</div>
                    </div>
                  ))}
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#E8BD64]">
                    Flagged Records ({verificationSummary.flaggedRecords.length})
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {verificationSummary.flaggedRecords.map((f) => (
                      <div key={f.id} className="rounded-xl bg-[#070B16] border border-white/10 p-3 space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#F5F6FA]">{f.name} {!f.isEnabled && <span className="text-[10px] text-[#FF8A9B]">(disabled)</span>}</span>
                          <span className="px-1.5 py-0.5 rounded bg-white/8 text-[9px] font-mono text-[#E8BD64]">{f.eligibilityStatus}</span>
                        </div>
                        <div className="text-[10px] text-[#A0A9BC]">{f.actor} · {f.movieTitle} ({f.movieYear})</div>
                        <div className="text-[11px] text-[#C8D0E0]">{f.reason}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {rankAudit && (
              <section className="space-y-3 pt-4 border-t border-white/10">
                <h3 className="font-display text-xl font-bold text-[#F5F6FA]">Global Rank Audit (Ranks Preserved Untouched)</h3>
                <p className="text-xs text-[#A0A9BC]">{rankAudit.note}</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="rounded-xl bg-[#141D32] p-2.5"><div className="font-mono text-lg font-bold text-[#36D399]">{rankAudit.duplicateEnabledRanks.length}</div><div className="text-[10px] text-[#A0A9BC]">Dup Enabled Ranks</div></div>
                  <div className="rounded-xl bg-[#141D32] p-2.5"><div className="font-mono text-lg font-bold text-[#FFAA52]">{rankAudit.missingRanksInRange.join(', ') || 'None'}</div><div className="text-[10px] text-[#A0A9BC]">Missing Ranks</div></div>
                  <div className="rounded-xl bg-[#141D32] p-2.5"><div className="font-mono text-lg font-bold text-[#E8BD64]">{rankAudit.enabledDisabledCollisions.length}</div><div className="text-[10px] text-[#A0A9BC]">Disabled Collisions</div></div>
                  <div className="rounded-xl bg-[#141D32] p-2.5"><div className="font-mono text-lg font-bold text-[#32D5F5]">{rankAudit.totalTierOrderInversions}</div><div className="text-[10px] text-[#A0A9BC]">Tier Inversions</div></div>
                </div>
                {rankAudit.enabledDisabledCollisions.length > 0 && (
                  <div className="rounded-xl bg-[#070B16] border border-white/10 p-3 text-xs text-[#C8D0E0] space-y-1">
                    <div className="font-semibold text-[#E8BD64]">Enabled vs Disabled Rank Collisions</div>
                    {rankAudit.enabledDisabledCollisions.map((col) => (
                      <div key={col.rank} className="font-mono text-[11px]">
                        Rank #{col.rank}: enabled [{col.enabledIds.join(', ')}] vs disabled [{col.disabledIds.join(', ')}]
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>

      {previewUrl && (
        <div className="fixed inset-0 z-[90] bg-black/90 flex items-center justify-center p-4" onClick={() => setPreviewUrl(null)}>
          <img src={previewUrl} alt="Candidate preview" className="max-w-full max-h-[88dvh] rounded-xl object-contain" />
        </div>
      )}
    </div>
  );
}
