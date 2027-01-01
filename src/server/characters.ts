import { asc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { characters } from '../db/schema.ts';
import { MARVEL_MOVIE_CHARACTERS, buildCompletenessReport } from '../data/charactersSeed.ts';
import type {
  ArtworkAuditSummary,
  ArtworkStatus,
  CardVisualStyle,
  CharacterCategory,
  CharacterCompletenessReport,
  CharacterRecord,
  CharacterTier,
  LicenseStatus,
  VerificationStatus,
} from '../shared/types.ts';
import {
  ALL_ARTWORK_STATUSES,
  STANDARD_PENDING_REASON,
  evaluateCharacterEligibility,
  parseArtworkStatusFromRow,
} from './characterVerification.ts';
import { getPersistentUploadDir } from './artworkImport.ts';

let seeded = false;
let seedPromise: Promise<void> | null = null;
let cachedEnabledList: CharacterRecord[] | null = null;
let cachedAllList: CharacterRecord[] | null = null;
let cachedAllMap: Map<string, CharacterRecord> | null = null;

const LEGACY_NON_COMBAT_CATEGORIES = new Set(['Supporting']);

function toCharacterRecord(row: typeof characters.$inferSelect): CharacterRecord {
  const imageUrl = row.imageUrl ?? null;
  const isAiPath =
    typeof imageUrl === 'string' &&
    (imageUrl.includes('/assets/') ||
      imageUrl.includes('char_mystic_sorcerer') ||
      imageUrl.includes('portrait_ruby_sorceress') ||
      imageUrl.includes('portrait_storm_titan'));
  const safeImageUrl = isAiPath ? null : imageUrl;
  const verificationStatus: VerificationStatus =
    row.verificationStatus === 'verified' && safeImageUrl ? 'verified' : 'awaiting_artwork';
  const parsedArt = parseArtworkStatusFromRow({
    verificationStatus,
    imageUrl: safeImageUrl,
    pendingReason: row.pendingReason,
    imageAttribution: row.imageAttribution,
  });
  const baseRecord: CharacterRecord = {
    id: row.id,
    name: row.name,
    realName: row.realName,
    aliases: Array.isArray(row.aliases) ? row.aliases : [],
    movieTitle: row.movieTitle,
    movieYear: row.movieYear,
    universe: row.universe,
    actor: row.actor,
    category: row.category as CharacterCategory,
    teamAffiliation: row.teamAffiliation,
    movieVersion: row.movieVersion,
    imageUrl: safeImageUrl,
    themeColor: row.themeColor,
    accentColor: row.accentColor,
    secondaryColor: row.secondaryColor || '#32D5F5',
    cardStyle: (row.cardStyle || 'kinetic') as CardVisualStyle,
    verificationStatus,
    imageSource:
      isAiPath
        ? 'Pending verified movie still'
        : row.imageSource ||
          (safeImageUrl ? 'Verified movie portrait' : 'Pending verified movie still'),
    imageAttribution: row.imageAttribution ?? '',
    pendingReason:
      verificationStatus === 'verified'
        ? null
        : parsedArt.cleanPendingReason || STANDARD_PENDING_REASON,
    isEnabled: row.isEnabled !== false && !LEGACY_NON_COMBAT_CATEGORIES.has(row.category),
    lastValidatedAt: row.lastValidatedAt ? row.lastValidatedAt.toISOString() : null,
    tmdbMovieId: row.tmdbMovieId ?? null,
    tmdbPersonId: row.tmdbPersonId ?? null,
    artworkStatus: parsedArt.artworkStatus,
    licenseStatus: parsedArt.licenseStatus,
    emblemKey: row.emblemKey,
    shortDescription: row.shortDescription,
    origin: row.origin,
    powers: Array.isArray(row.powers) ? row.powers : [],
    abilities: Array.isArray(row.abilities) ? row.abilities : [],
    weapons: Array.isArray(row.weapons) ? row.weapons : [],
    specialMoves: Array.isArray(row.specialMoves) ? row.specialMoves : [],
    weaknesses: Array.isArray(row.weaknesses) ? row.weaknesses : [],
    feats: Array.isArray(row.feats) ? row.feats : [],
    connections: Array.isArray(row.connections) ? row.connections : [],
    strength: row.strength,
    speed: row.speed,
    durability: row.durability,
    intelligence: row.intelligence,
    energyProjection: row.energyProjection,
    combatSkills: row.combatSkills,
    tier: row.tier as CharacterTier,
    globalRank: row.globalRank,
    basePrice: Number(row.basePrice),
  };
  const eligibility = evaluateCharacterEligibility(baseRecord);
  return {
    ...baseRecord,
    eligibilityStatus: eligibility.eligibilityStatus,
    eligibilityNote: eligibility.eligibilityNote,
    evidenceSources: eligibility.evidenceSources,
    appearanceHistory: eligibility.appearanceHistory,
  };
}

async function refreshCache(): Promise<void> {
  const rows = await db.select().from(characters).orderBy(asc(characters.globalRank));
  const allMapped = rows.map(toCharacterRecord);
  cachedAllList = allMapped;
  cachedAllMap = new Map(allMapped.map((m) => [m.id, m]));
  // Keep legacy/disabled IDs in cachedAllMap so historical rooms never lose details,
  // while exposing only enabled theatrical combat characters in catalog & new room pools.
  cachedEnabledList = allMapped
    .filter((m) => m.isEnabled !== false && !LEGACY_NON_COMBAT_CATEGORIES.has(m.category))
    .sort((a, b) => a.globalRank - b.globalRank);
}

export function invalidateCharactersCache(): void {
  cachedEnabledList = null;
  cachedAllList = null;
  cachedAllMap = null;
  seeded = false;
  seedPromise = null;
}

export async function ensureCharactersSeeded(): Promise<void> {
  if (seeded && cachedEnabledList && cachedAllList && cachedAllMap) return;
  if (seedPromise) return seedPromise;

  seedPromise = (async () => {
    try {
      for (const c of MARVEL_MOVIE_CHARACTERS) {
        await db
          .insert(characters)
          .values({
            id: c.id,
            name: c.name,
            realName: c.realName,
            aliases: c.aliases,
            movieTitle: c.movieTitle,
            movieYear: c.movieYear,
            universe: c.universe,
            actor: c.actor,
            category: c.category,
            teamAffiliation: c.teamAffiliation,
            movieVersion: c.movieVersion,
            imageUrl: c.imageUrl,
            themeColor: c.themeColor,
            accentColor: c.accentColor,
            secondaryColor: c.secondaryColor,
            cardStyle: c.cardStyle,
            verificationStatus: c.verificationStatus,
            imageSource: c.imageSource,
            imageAttribution: c.imageAttribution ?? '',
            pendingReason: c.pendingReason ?? (c.imageUrl ? null : STANDARD_PENDING_REASON),
            isEnabled: c.isEnabled !== false,
            emblemKey: c.emblemKey,
            shortDescription: c.shortDescription,
            origin: c.origin,
            powers: c.powers,
            abilities: c.abilities,
            weapons: c.weapons,
            specialMoves: c.specialMoves,
            weaknesses: c.weaknesses,
            feats: c.feats,
            connections: c.connections,
            strength: c.strength,
            speed: c.speed,
            durability: c.durability,
            intelligence: c.intelligence,
            energyProjection: c.energyProjection,
            combatSkills: c.combatSkills,
            tier: c.tier,
            globalRank: c.globalRank,
            basePrice: c.basePrice.toFixed(2),
          })
          // Never overwrite admin-curated image URLs, attribution, enabled flag, or metadata edits
          .onConflictDoNothing({ target: characters.id });
      }

      await refreshCache();
      seeded = true;
    } catch (error) {
      console.error('Character seed failed:', error);
      seedPromise = null;
      throw new Error('Failed to load character database.', { cause: error });
    }
  })();

  return seedPromise;
}

export async function getAllCharacters(includeDisabled = false): Promise<CharacterRecord[]> {
  await ensureCharactersSeeded();
  if (includeDisabled) {
    return cachedAllList ?? MARVEL_MOVIE_CHARACTERS;
  }
  return cachedEnabledList ?? MARVEL_MOVIE_CHARACTERS.filter((c) => c.isEnabled !== false);
}

export async function getCharactersMap(): Promise<Map<string, CharacterRecord>> {
  await ensureCharactersSeeded();
  return cachedAllMap ?? new Map(MARVEL_MOVIE_CHARACTERS.map((m) => [m.id, m]));
}

export interface AdminCharacterPatch {
  name?: string;
  realName?: string;
  actor?: string;
  movieTitle?: string;
  movieYear?: number;
  universe?: string;
  category?: CharacterCategory;
  teamAffiliation?: string;
  movieVersion?: string;
  tier?: CharacterTier;
  basePrice?: number;
  globalRank?: number;
  imageUrl?: string | null;
  imageSource?: string;
  imageAttribution?: string;
  verificationStatus?: VerificationStatus;
  pendingReason?: string | null;
  isEnabled?: boolean;
  lastValidatedAt?: Date | null;
  tmdbMovieId?: number | null;
  tmdbPersonId?: number | null;
}

export async function updateCharacterAdmin(id: string, patch: AdminCharacterPatch): Promise<CharacterRecord | null> {
  await ensureCharactersSeeded();
  const existing = cachedAllMap?.get(id);
  if (!existing) return null;

  const setValues: Partial<typeof characters.$inferInsert> = {};
  if (patch.name !== undefined) setValues.name = patch.name.trim();
  if (patch.realName !== undefined) setValues.realName = patch.realName.trim();
  if (patch.actor !== undefined) setValues.actor = patch.actor.trim();
  if (patch.movieTitle !== undefined) setValues.movieTitle = patch.movieTitle.trim();
  if (patch.movieYear !== undefined) setValues.movieYear = patch.movieYear;
  if (patch.universe !== undefined) setValues.universe = patch.universe.trim();
  if (patch.category !== undefined) setValues.category = patch.category;
  if (patch.teamAffiliation !== undefined) setValues.teamAffiliation = patch.teamAffiliation.trim();
  if (patch.movieVersion !== undefined) setValues.movieVersion = patch.movieVersion.trim();
  if (patch.tier !== undefined) setValues.tier = patch.tier;
  if (patch.basePrice !== undefined) setValues.basePrice = patch.basePrice.toFixed(2);
  if (patch.globalRank !== undefined) setValues.globalRank = patch.globalRank;
  if (patch.imageUrl !== undefined) setValues.imageUrl = patch.imageUrl ? patch.imageUrl.trim() : null;
  if (patch.imageSource !== undefined) setValues.imageSource = patch.imageSource.trim();
  if (patch.imageAttribution !== undefined) setValues.imageAttribution = patch.imageAttribution.trim();
  if (patch.verificationStatus !== undefined) {
    const finalUrl = patch.imageUrl !== undefined ? patch.imageUrl : existing.imageUrl;
    setValues.verificationStatus = patch.verificationStatus === 'verified' && finalUrl ? 'verified' : 'awaiting_artwork';
  }
  if (patch.pendingReason !== undefined) setValues.pendingReason = patch.pendingReason;
  if (patch.isEnabled !== undefined) setValues.isEnabled = patch.isEnabled;
  if (patch.lastValidatedAt !== undefined) setValues.lastValidatedAt = patch.lastValidatedAt;
  if (patch.tmdbMovieId !== undefined) setValues.tmdbMovieId = patch.tmdbMovieId;
  if (patch.tmdbPersonId !== undefined) setValues.tmdbPersonId = patch.tmdbPersonId;

  if (Object.keys(setValues).length === 0) {
    return existing;
  }

  const updated = await db
    .update(characters)
    .set(setValues)
    .where(eq(characters.id, id))
    .returning();

  if (!updated[0]) return null;
  await refreshCache();
  return cachedAllMap?.get(id) ?? toCharacterRecord(updated[0]);
}

export function findDuplicateImageUrls(allChars: CharacterRecord[]): Map<string, string[]> {
  const byUrl = new Map<string, string[]>();
  for (const c of allChars) {
    const url = c.imageUrl?.trim();
    if (!url) continue;
    const list = byUrl.get(url) ?? [];
    list.push(c.id);
    byUrl.set(url, list);
  }
  const dups = new Map<string, string[]>();
  for (const [url, ids] of byUrl.entries()) {
    if (ids.length > 1) dups.set(url, ids);
  }
  return dups;
}

export type { ArtworkAuditSummary, ArtworkStatus, LicenseStatus };

export function buildArtworkAudit(allChars: CharacterRecord[]): ArtworkAuditSummary {
  const enabled = allChars.filter(
    (c) => c.isEnabled !== false && !LEGACY_NON_COMBAT_CATEGORIES.has(c.category),
  );
  const dups = findDuplicateImageUrls(allChars);
  const storage = getPersistentUploadDir();
  const byArtworkStatus: Record<ArtworkStatus, number> = {
    VERIFIED_AUTHENTIC: 0,
    PENDING_REVIEW: 0,
    LICENSE_REVIEW: 0,
    WRONG_CHARACTER: 0,
    WRONG_MOVIE: 0,
    WRONG_VERSION: 0,
    DUPLICATE: 0,
    BROKEN: 0,
    REJECTED: 0,
    ORIGINAL_FALLBACK_ARTWORK: 0,
  };

  let verifiedPortraits = 0;
  let pendingPortraits = 0;
  let rejectedImages = 0;
  let brokenImages = 0;
  let missingSourceAttribution = 0;
  let requiringManualReview = 0;

  for (const c of enabled) {
    const status: ArtworkStatus =
      c.artworkStatus && ALL_ARTWORK_STATUSES.includes(c.artworkStatus)
        ? c.artworkStatus
        : c.verificationStatus === 'verified' && c.imageUrl?.trim()
          ? 'VERIFIED_AUTHENTIC'
          : 'ORIGINAL_FALLBACK_ARTWORK';
    byArtworkStatus[status]++;

    const isVerified = c.verificationStatus === 'verified' && Boolean(c.imageUrl?.trim()) && status === 'VERIFIED_AUTHENTIC';
    if (isVerified) {
      verifiedPortraits++;
      if (!c.imageSource?.trim() || !c.imageAttribution?.trim()) {
        missingSourceAttribution++;
        requiringManualReview++;
      } else if (!c.lastValidatedAt) {
        requiringManualReview++;
      }
    } else {
      pendingPortraits++;
      if (status === 'PENDING_REVIEW' || status === 'LICENSE_REVIEW') {
        requiringManualReview++;
      } else if (status === 'BROKEN') {
        brokenImages++;
      } else if (
        status === 'REJECTED' ||
        status === 'WRONG_CHARACTER' ||
        status === 'WRONG_MOVIE' ||
        status === 'WRONG_VERSION'
      ) {
        rejectedImages++;
      }
    }
  }

  return {
    totalCharacters: allChars.length,
    enabledCharacters: enabled.length,
    disabledCharacters: allChars.length - enabled.length,
    verifiedPortraits,
    pendingPortraits,
    pendingReviewImages: byArtworkStatus.PENDING_REVIEW,
    licenseReviewImages: byArtworkStatus.LICENSE_REVIEW,
    fallbackArtworks: byArtworkStatus.ORIGINAL_FALLBACK_ARTWORK,
    brokenImages,
    rejectedImages,
    duplicateImageAssignments: dups.size,
    missingSourceAttribution,
    requiringManualReview,
    tmdbConfigured: Boolean(process.env['TMDB_API_KEY']?.trim()),
    uploadStorageConfigured: storage.configured,
    uploadStorageNote: storage.note,
    byArtworkStatus,
  };
}

export async function getCompletenessReport(): Promise<CharacterCompletenessReport> {
  const all = await getAllCharacters(true);
  const enabled = all.filter((c) => c.isEnabled !== false && !LEGACY_NON_COMBAT_CATEGORIES.has(c.category));
  const base = buildCompletenessReport(enabled);
  const dups = findDuplicateImageUrls(all);
  return {
    ...base,
    totalCharacters: all.length,
    enabledCharacters: enabled.length,
    disabledCharacters: all.length - enabled.length,
    duplicateImageCount: dups.size,
    tmdbConfigured: Boolean(process.env['TMDB_API_KEY']?.trim()),
  };
}
