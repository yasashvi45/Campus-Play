import type {
  ArtworkStatus,
  CharacterEligibilityStatus,
  CharacterRecord,
  CharacterTier,
  CharacterVerificationSummary,
  LicenseStatus,
  RankAuditReport,
} from '../shared/types.ts';

export const ALL_ELIGIBILITY_STATUSES: CharacterEligibilityStatus[] = [
  'VERIFIED_ELIGIBLE',
  'NEEDS_EVIDENCE',
  'NEEDS_MANUAL_REVIEW',
  'SUSPECTED_DUPLICATE',
  'CONFIRMED_DUPLICATE',
  'INELIGIBLE_COMIC_ONLY',
  'INELIGIBLE_TV_ONLY',
  'INELIGIBLE_NON_CHARACTER',
  'INELIGIBLE_NO_QUALIFYING_MOVIE_APPEARANCE',
];

export const ALL_ARTWORK_STATUSES: ArtworkStatus[] = [
  'VERIFIED_AUTHENTIC',
  'PENDING_REVIEW',
  'LICENSE_REVIEW',
  'WRONG_CHARACTER',
  'WRONG_MOVIE',
  'WRONG_VERSION',
  'DUPLICATE',
  'BROKEN',
  'REJECTED',
  'ORIGINAL_FALLBACK_ARTWORK',
];

export const LICENSE_STATUSES: LicenseStatus[] = [
  'LICENSED',
  'PRESS_KIT',
  'ATTRIBUTION_REQUIRED',
  'FAIR_USE_REVIEW',
  'UNKNOWN',
  'UNLICENSED',
  'ORIGINAL_ARTWORK',
];

export const STANDARD_PENDING_REASON = 'Awaiting verified theatrical movie artwork';

const ELIGIBILITY_OVERRIDES: Record<
  string,
  {
    status: CharacterEligibilityStatus;
    reason: string;
    evidenceSources?: string[];
    appearanceHistory?: string[];
  }
> = {
  // Disabled legacy records (preserved for historical room foreign keys)
  'mcu-white-vision': {
    status: 'INELIGIBLE_TV_ONLY',
    reason: 'Appeared only in the WandaVision Disney+ series (2021); no theatrical film appearance.',
    evidenceSources: ['Marvel Studios series credit: WandaVision (2021, Disney+)'],
  },
  'mcu-nick-fury': {
    status: 'NEEDS_MANUAL_REVIEW',
    reason:
      'Confirmed theatrical character, currently excluded from combat-only auction pools as a legacy non-combatant supporting row (preserved for historical rooms).',
    evidenceSources: ['Theatrical release credit: Captain America: The Winter Soldier (2014)'],
  },
  'mcu-phil-coulson': {
    status: 'NEEDS_MANUAL_REVIEW',
    reason:
      'Confirmed theatrical character, currently excluded from combat-only auction pools as a legacy non-combatant supporting row (preserved for historical rooms).',
    evidenceSources: ['Theatrical release credit: The Avengers (2012)'],
  },
  'mcu-happy-hogan': {
    status: 'NEEDS_MANUAL_REVIEW',
    reason:
      'Confirmed theatrical character, currently excluded from combat-only auction pools as a legacy non-combatant supporting row (preserved for historical rooms).',
    evidenceSources: ['Theatrical release credit: Spider-Man: Far From Home (2019)'],
  },
  'mcu-maria-hill': {
    status: 'NEEDS_MANUAL_REVIEW',
    reason:
      'Confirmed theatrical character, currently excluded from combat-only auction pools as a legacy non-combatant supporting row (preserved for historical rooms).',
    evidenceSources: ['Theatrical release credit: Avengers: Age of Ultron (2015)'],
  },

  // Enabled edge cases honestly flagged for manual confirmation
  'mcu-ancient-one': {
    status: 'NEEDS_MANUAL_REVIEW',
    reason: 'Theatrical appearance confirmed; real_name is recorded as "Unknown (Celtic Mystic)" because no birth name is established on film.',
    evidenceSources: ['Theatrical release credit: Doctor Strange (2016, Marvel Studios) — Tilda Swinton'],
  },
  'xmen-juggernaut': {
    status: 'NEEDS_MANUAL_REVIEW',
    reason: 'CGI theatrical character voiced/mocapped by Ryan Reynolds (same actor as Deadpool); confirm voice-role attribution on card.',
    evidenceSources: ['Theatrical release credit: Deadpool 2 (2018, 20th Century Fox)'],
  },
  'mcu-dormammu': {
    status: 'NEEDS_MANUAL_REVIEW',
    reason: 'CGI entity with voice and facial capture by Benedict Cumberbatch (same actor as Doctor Strange); confirm attribution and non-humanoid portrait sourcing.',
    evidenceSources: ['Theatrical release credit: Doctor Strange (2016, Marvel Studios)'],
  },
  'mcu-silver-surfer': {
    status: 'NEEDS_MANUAL_REVIEW',
    reason: 'Legacy "mcu-" ID prefix retained to protect auction history foreign keys despite belonging to Fantastic Four (2005/2007). Dual credit: Doug Jones (performance) & Laurence Fishburne (voice).',
    evidenceSources: ['Theatrical release credit: Fantastic Four: Rise of the Silver Surfer (2007, 20th Century Fox)'],
  },
  'xmen-silver-samurai': {
    status: 'NEEDS_MANUAL_REVIEW',
    reason: 'Composite character credit: Haruhiko Yamanouchi (elder Ichirō Yashida) and Ken Yamamura (younger); mech armor serves as portrait anchor.',
    evidenceSources: ['Theatrical release credit: The Wolverine (2013, 20th Century Fox)'],
  },
  'sony-knull': {
    status: 'NEEDS_MANUAL_REVIEW',
    reason: 'Brief theatrical appearance in Venom: The Last Dance (2024) by Andy Serkis; verify availability of suitable authorized promotional still.',
    evidenceSources: ['Theatrical release credit: Venom: The Last Dance (2024, Sony Pictures)'],
  },
};

const APPEARANCE_HISTORY_MAP: Record<string, string[]> = {
  'mcu-hulk': ['The Incredible Hulk (2008)', 'The Avengers (2012)', 'Avengers: Age of Ultron (2015)', 'Thor: Ragnarok (2017)', 'Avengers: Infinity War (2018)', 'Avengers: Endgame (2019)'],
  'xmen-wolverine-logan': ['Deadpool & Wolverine (2024 — primary variant anchor)', 'Earlier Fox appearances preserved separately in film history (X-Men 2000–Logan 2017)'],
  'mcu-valkyrie': ['Thor: Ragnarok (2017)', 'Avengers: Endgame (2019)', 'Thor: Love and Thunder (2022)'],
  'raimi-green-goblin': ['Spider-Man (2002)', 'Spider-Man: No Way Home (2021 — portrait anchor)'],
  'webb-electro': ['The Amazing Spider-Man 2 (2014)', 'Spider-Man: No Way Home (2021 — portrait anchor)'],
  'mcu-yellowjacket': ['Ant-Man (2015 — Yellowjacket form; kept distinct from M.O.D.O.K.)'],
  'mcu-modok': ['Ant-Man and the Wasp: Quantumania (2023 — M.O.D.O.K. form; kept distinct from Yellowjacket)'],
  'sony-kraven': ['Kraven the Hunter (Dec 13, 2024 — Sony\'s Spider-Man Universe)'],
  'sony-morbius': ['Morbius (Apr 1, 2022 — Sony\'s Spider-Man Universe)'],
  'mcu-falcon-cap': ['Captain America: Brave New World (Feb 14, 2025 — Anthony Mackie)'],
  'mcu-red-hulk': ['Captain America: Brave New World (Feb 14, 2025 — Harrison Ford)'],
  'mcu-falcon-torres': ['Captain America: Brave New World (Feb 14, 2025 — Danny Ramirez)'],
  'mcu-sentry': ['Thunderbolts* (May 2025 — Lewis Pullman)'],
  'mcu-us-agent': ['Thunderbolts* (May 2025 — Wyatt Russell)'],
  'ff25-mister-fantastic': ['The Fantastic Four: First Steps (2025 — Pedro Pascal)'],
  'ff25-invisible-woman': ['The Fantastic Four: First Steps (2025 — Vanessa Kirby)'],
  'ff25-human-torch': ['The Fantastic Four: First Steps (2025 — Joseph Quinn)'],
  'ff25-thing': ['The Fantastic Four: First Steps (2025 — Ebon Moss-Bachrach)'],
  'ff25-silver-surfer': ['The Fantastic Four: First Steps (2025 — Julia Garner as Shalla-Bal)'],
  'ff25-galactus': ['The Fantastic Four: First Steps (2025 — Ralph Ineson)'],
};

const CONFIRMED_2025_THEATRICAL_NOTE: Record<string, string> = {
  'Captain America: Brave New World': 'Confirmed theatrical release (Feb 14, 2025, Marvel Studios)',
  'Thunderbolts*': 'Confirmed theatrical release (May 2025, Marvel Studios)',
  'The Fantastic Four: First Steps': 'Confirmed theatrical release (2025, Marvel Studios)',
  'Kraven the Hunter': 'Confirmed theatrical release (Dec 13, 2024, Sony Pictures — SSU)',
  Morbius: 'Confirmed theatrical release (Apr 1, 2022, Sony Pictures — SSU)',
};

export function evaluateCharacterEligibility(c: CharacterRecord): {
  eligibilityStatus: CharacterEligibilityStatus;
  eligibilityNote: string;
  evidenceSources: string[];
  appearanceHistory: string[];
} {
  const override = ELIGIBILITY_OVERRIDES[c.id];
  const appearanceHistory = APPEARANCE_HISTORY_MAP[c.id] ?? [`${c.movieTitle} (${c.movieYear})`];

  if (override) {
    return {
      eligibilityStatus: override.status,
      eligibilityNote: override.reason,
      evidenceSources: override.evidenceSources ?? [`Theatrical credit: ${c.movieTitle} (${c.movieYear}) — ${c.actor}`],
      appearanceHistory: override.appearanceHistory ?? appearanceHistory,
    };
  }

  if (!c.movieTitle?.trim() || !c.actor?.trim() || !c.movieYear) {
    return {
      eligibilityStatus: 'NEEDS_EVIDENCE',
      eligibilityNote: 'Missing required movie title, release year, or actor credit metadata.',
      evidenceSources: [],
      appearanceHistory,
    };
  }

  const releaseNote =
    CONFIRMED_2025_THEATRICAL_NOTE[c.movieTitle] ??
    `Theatrical release credit: ${c.movieTitle} (${c.movieYear}, ${c.universe})`;

  return {
    eligibilityStatus: 'VERIFIED_ELIGIBLE',
    eligibilityNote: `Verified Marvel theatrical film character (${c.actor} as ${c.name}, ${c.movieTitle} ${c.movieYear}).`,
    evidenceSources: [releaseNote],
    appearanceHistory,
  };
}

export function buildVerificationSummary(allChars: CharacterRecord[]): CharacterVerificationSummary {
  const byStatus: Record<CharacterEligibilityStatus, number> = {
    VERIFIED_ELIGIBLE: 0,
    NEEDS_EVIDENCE: 0,
    NEEDS_MANUAL_REVIEW: 0,
    SUSPECTED_DUPLICATE: 0,
    CONFIRMED_DUPLICATE: 0,
    INELIGIBLE_COMIC_ONLY: 0,
    INELIGIBLE_TV_ONLY: 0,
    INELIGIBLE_NON_CHARACTER: 0,
    INELIGIBLE_NO_QUALIFYING_MOVIE_APPEARANCE: 0,
  };

  const flaggedRecords: CharacterVerificationSummary['flaggedRecords'] = [];
  let enabledCharacters = 0;

  for (const c of allChars) {
    const isEnabled = c.isEnabled !== false;
    if (isEnabled) enabledCharacters++;
    const ev = evaluateCharacterEligibility(c);
    byStatus[ev.eligibilityStatus]++;
    if (ev.eligibilityStatus !== 'VERIFIED_ELIGIBLE') {
      flaggedRecords.push({
        id: c.id,
        name: c.name,
        actor: c.actor,
        movieTitle: c.movieTitle,
        movieYear: c.movieYear,
        universe: c.universe,
        isEnabled,
        eligibilityStatus: ev.eligibilityStatus,
        reason: ev.eligibilityNote,
        evidenceSources: ev.evidenceSources,
      });
    }
  }

  return {
    totalCharacters: allChars.length,
    enabledCharacters,
    disabledCharacters: allChars.length - enabledCharacters,
    byStatus,
    flaggedRecords,
  };
}

export function buildRankAudit(allChars: CharacterRecord[]): RankAuditReport {
  const enabled = allChars.filter((c) => c.isEnabled !== false);
  const disabled = allChars.filter((c) => c.isEnabled === false);

  const enabledByRank = new Map<number, string[]>();
  const disabledByRank = new Map<number, string[]>();
  let maxRank = 0;

  for (const c of enabled) {
    maxRank = Math.max(maxRank, c.globalRank);
    const list = enabledByRank.get(c.globalRank) ?? [];
    list.push(c.id);
    enabledByRank.set(c.globalRank, list);
  }
  for (const c of disabled) {
    maxRank = Math.max(maxRank, c.globalRank);
    const list = disabledByRank.get(c.globalRank) ?? [];
    list.push(c.id);
    disabledByRank.set(c.globalRank, list);
  }

  const duplicateEnabledRanks: RankAuditReport['duplicateEnabledRanks'] = [];
  for (const [rank, ids] of enabledByRank.entries()) {
    if (ids.length > 1) duplicateEnabledRanks.push({ rank, ids });
  }

  const missingRanksInRange: number[] = [];
  for (let r = 1; r <= maxRank; r++) {
    if (!enabledByRank.has(r)) missingRanksInRange.push(r);
  }

  const enabledDisabledCollisions: RankAuditReport['enabledDisabledCollisions'] = [];
  for (const [rank, disabledIds] of disabledByRank.entries()) {
    const enabledIds = enabledByRank.get(rank);
    if (enabledIds && enabledIds.length > 0) {
      enabledDisabledCollisions.push({ rank, enabledIds, disabledIds });
    }
  }
  enabledDisabledCollisions.sort((a, b) => a.rank - b.rank);

  // Detect S/A/B-tier enabled characters ranked below higher-tier boundary (e.g., C-tier ranked ahead of S/A/B)
  const tierOrder: Record<CharacterTier, number> = { S: 0, A: 1, B: 2, C: 3 };
  const sortedEnabled = [...enabled].sort((a, b) => a.globalRank - b.globalRank);
  let worstTierSeen = -1;
  let worstTierLabel: CharacterTier = 'S';
  let worstRankSeen = 0;
  const tierOrderInversions: RankAuditReport['tierOrderInversions'] = [];

  for (const c of sortedEnabled) {
    const tVal = tierOrder[c.tier] ?? 3;
    if (tVal > worstTierSeen) {
      worstTierSeen = tVal;
      worstTierLabel = c.tier;
      worstRankSeen = c.globalRank;
    } else if (tVal < worstTierSeen) {
      tierOrderInversions.push({
        id: c.id,
        name: c.name,
        tier: c.tier,
        globalRank: c.globalRank,
        reason: `${c.tier}-tier at rank #${c.globalRank} appears after ${worstTierLabel}-tier at rank #${worstRankSeen}`,
      });
    }
  }

  return {
    enabledCount: enabled.length,
    disabledCount: disabled.length,
    duplicateEnabledRanks,
    missingRanksInRange,
    enabledDisabledCollisions,
    tierOrderInversions,
    totalTierOrderInversions: tierOrderInversions.length,
    note: 'Global ranks are preserved untouched to avoid disrupting historical room references or player expectations. Re-sequencing is intentionally disabled unless explicitly approved.',
  };
}

// ==================== ZERO-SCHEMA ARTWORK STATUS ENCODING ====================
// Keeps characters.verification_status strictly backwards-compatible ('verified' | 'awaiting_artwork')
// while encoding precise 10-state ArtworkStatus & LicenseStatus cleanly for admins.

const STATUS_TAG_RE = /^\[(VERIFIED_AUTHENTIC|PENDING_REVIEW|LICENSE_REVIEW|WRONG_CHARACTER|WRONG_MOVIE|WRONG_VERSION|DUPLICATE|BROKEN|REJECTED|ORIGINAL_FALLBACK_ARTWORK)\]\s*/i;
const LICENSE_TAG_RE = /\[LICENSE:(LICENSED|PRESS_KIT|ATTRIBUTION_REQUIRED|FAIR_USE_REVIEW|UNKNOWN|UNLICENSED|ORIGINAL_ARTWORK)\]/i;

export function parseArtworkStatusFromRow(row: {
  verificationStatus: string;
  imageUrl: string | null;
  pendingReason: string | null;
  imageAttribution?: string | null;
}): {
  artworkStatus: ArtworkStatus;
  licenseStatus: LicenseStatus;
  cleanPendingReason: string | null;
} {
  const rawPending = (row.pendingReason ?? '').trim();
  const rawAttr = (row.imageAttribution ?? '').trim();
  const hasUrl = Boolean(row.imageUrl?.trim());

  const licenseMatch = rawAttr.match(LICENSE_TAG_RE) ?? rawPending.match(LICENSE_TAG_RE);
  let licenseStatus: LicenseStatus = licenseMatch
    ? (licenseMatch[1].toUpperCase() as LicenseStatus)
    : hasUrl
      ? 'UNKNOWN'
      : 'ORIGINAL_ARTWORK';

  if (row.verificationStatus === 'verified' && hasUrl) {
    if (licenseStatus === 'UNKNOWN' || licenseStatus === 'UNLICENSED' || licenseStatus === 'FAIR_USE_REVIEW') {
      return {
        artworkStatus: 'LICENSE_REVIEW',
        licenseStatus,
        cleanPendingReason: 'Authentic URL assigned — usage-rights license confirmation required before approval.',
      };
    }
    return {
      artworkStatus: 'VERIFIED_AUTHENTIC',
      licenseStatus,
      cleanPendingReason: null,
    };
  }

  const tagMatch = rawPending.match(STATUS_TAG_RE);
  if (tagMatch) {
    const status = tagMatch[1].toUpperCase() as ArtworkStatus;
    const stripped = rawPending.replace(STATUS_TAG_RE, '').replace(LICENSE_TAG_RE, '').trim();
    return {
      artworkStatus: status,
      licenseStatus,
      cleanPendingReason: stripped || STANDARD_PENDING_REASON,
    };
  }

  if (/^rejected:/i.test(rawPending)) {
    return {
      artworkStatus: 'REJECTED',
      licenseStatus,
      cleanPendingReason: rawPending,
    };
  }

  if (hasUrl) {
    return {
      artworkStatus:
        licenseStatus === 'UNKNOWN' || licenseStatus === 'UNLICENSED' || licenseStatus === 'FAIR_USE_REVIEW'
          ? 'LICENSE_REVIEW'
          : 'PENDING_REVIEW',
      licenseStatus,
      cleanPendingReason: rawPending || 'Proposed movie artwork awaiting 4-point human verification.',
    };
  }

  return {
    artworkStatus: 'ORIGINAL_FALLBACK_ARTWORK',
    licenseStatus: 'ORIGINAL_ARTWORK',
    cleanPendingReason: rawPending || STANDARD_PENDING_REASON,
  };
}

export function formatPendingReasonWithStatus(
  status: ArtworkStatus,
  reason: string | null | undefined,
): string | null {
  if (status === 'VERIFIED_AUTHENTIC') return null;
  const cleaned = (reason ?? '')
    .replace(STATUS_TAG_RE, '')
    .replace(LICENSE_TAG_RE, '')
    .trim();
  const fallback =
    status === 'ORIGINAL_FALLBACK_ARTWORK'
      ? STANDARD_PENDING_REASON
      : status === 'PENDING_REVIEW'
        ? 'Proposed movie artwork awaiting human verification'
        : status === 'LICENSE_REVIEW'
          ? 'Usage-rights review required before approval'
          : status === 'BROKEN'
            ? 'Image URL unreachable or invalid format'
            : status === 'DUPLICATE'
              ? 'Duplicate image URL/content detected'
              : 'Artwork rejected pending replacement';
  return `[${status}] ${cleaned || fallback}`.slice(0, 320);
}

export function formatAttributionWithLicense(
  attribution: string,
  licenseStatus: LicenseStatus,
): string {
  const cleaned = attribution.replace(LICENSE_TAG_RE, '').trim();
  if (!cleaned && licenseStatus === 'ORIGINAL_ARTWORK') return '';
  return cleaned ? `${cleaned} [LICENSE:${licenseStatus}]`.slice(0, 400) : `[LICENSE:${licenseStatus}]`;
}

export function stripInternalTags(text: string | null | undefined): string {
  if (!text) return '';
  return text.replace(STATUS_TAG_RE, '').replace(LICENSE_TAG_RE, '').trim();
}
