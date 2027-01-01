import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type {
  ArtworkStatus,
  BulkCsvPreviewRow,
  CharacterRecord,
  LicenseStatus,
} from '../shared/types.ts';
import { LICENSE_STATUSES } from './characterVerification.ts';

export const ALLOWED_CSV_COLUMNS = [
  'character_id',
  'character_name',
  'image_url',
  'source_url',
  'source_name',
  'movie_title',
  'actor_name',
  'cinematic_version',
  'license_status',
  'attribution',
  'notes',
] as const;

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
export const MIN_IMAGE_DIM = 200;
export const MAX_IMAGE_DIM = 8000;
const MAX_FETCH_BYTES = 2 * 1024 * 1024; // 2 MB cap for remote SHA-256 hash checks

const SUPPORTED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// ==================== PERSISTENT STORAGE DETECTION ====================
export function getPersistentUploadDir(): { configured: boolean; dir: string | null; note: string } {
  const configuredDir =
    process.env['UPLOAD_DIR']?.trim() || process.env['RAILWAY_VOLUME_MOUNT_PATH']?.trim() || '';
  if (!configuredDir) {
    return {
      configured: false,
      dir: null,
      note: 'No persistent storage volume configured. Set RAILWAY_VOLUME_MOUNT_PATH or UPLOAD_DIR (mounted persistent volume) to enable direct uploads without losing images on redeploy. Use Bulk CSV Import with permanent HTTPS image URLs meanwhile.',
    };
  }
  const resolved = path.resolve(configuredDir);
  return {
    configured: true,
    dir: path.join(resolved, 'campus-play-artwork'),
    note: `Persistent volume storage configured (${path.basename(resolved)}). Original validated image files are stored safely; responsive display sizing is handled via CSS.`,
  };
}

// ==================== SAFE PUBLIC URL / SSRF CHECK ====================
function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    return (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80:') ||
      lower.startsWith('::ffff:127.') ||
      lower.startsWith('::ffff:10.') ||
      lower.startsWith('::ffff:192.168.') ||
      lower.startsWith('::ffff:169.254.')
    );
  }
  return true;
}

export async function validatePublicImageUrl(rawUrl: string): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only http:// or https:// URLs are allowed.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URLs with embedded credentials are not allowed.' };
  }
  const hostname = parsed.hostname.toLowerCase();
  if (hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    return { ok: false, error: 'Private or localhost URLs are blocked.' };
  }
  if (net.isIP(hostname) && isPrivateIp(hostname)) {
    return { ok: false, error: 'Private IP URLs are blocked.' };
  }
  try {
    const lookups = await dns.lookup(hostname, { all: true, verbatim: true });
    if (lookups.length === 0 || lookups.some((entry) => isPrivateIp(entry.address))) {
      return { ok: false, error: 'Hostname resolves to a restricted network address.' };
    }
  } catch {
    return { ok: false, error: 'Could not resolve hostname.' };
  }
  return { ok: true, url: parsed };
}

// ==================== RFC-4180 CSV PARSER ====================
export function parseCsv(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  return rows;
}

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function normCompare(v: string): string {
  return v
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function fuzzyIncludes(expected: string, provided: string): boolean {
  const e = normCompare(expected);
  const p = normCompare(provided);
  if (!p) return true; // optional field omitted
  if (e === p) return true;
  if (e.includes(p) || p.includes(e)) return true;
  // Compare significant tokens
  const eTokens = e.split(' ').filter((t) => t.length >= 3);
  const pTokens = p.split(' ').filter((t) => t.length >= 3);
  if (pTokens.length === 0 || eTokens.length === 0) return false;
  const overlap = pTokens.filter((t) => eTokens.includes(t)).length;
  return overlap / Math.min(eTokens.length, pTokens.length) >= 0.6;
}

export function normalizeLicenseStatus(raw: string): { status: LicenseStatus; recognized: boolean } {
  const cleaned = raw.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!cleaned) return { status: 'UNKNOWN', recognized: false };
  if ((LICENSE_STATUSES as string[]).includes(cleaned)) {
    return { status: cleaned as LicenseStatus, recognized: true };
  }
  if (cleaned.includes('PRESS') || cleaned.includes('PROMO')) return { status: 'PRESS_KIT', recognized: true };
  if (cleaned.includes('FAIR')) return { status: 'FAIR_USE_REVIEW', recognized: true };
  if (cleaned.includes('ATTR')) return { status: 'ATTRIBUTION_REQUIRED', recognized: true };
  if (cleaned.includes('UNLICENSE') || cleaned.includes('NONE') || cleaned.includes('BLOCK')) {
    return { status: 'UNLICENSED', recognized: true };
  }
  if (cleaned.includes('LICENSE') || cleaned.includes('CLEARED') || cleaned.includes('AUTHORIZED')) {
    return { status: 'LICENSED', recognized: true };
  }
  return { status: 'UNKNOWN', recognized: false };
}

async function fetchRemoteImageCheck(
  safeUrl: URL,
): Promise<{ ok: boolean; status?: number; contentType?: string; hash?: string; error?: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(safeUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
    });
    const ct = (resp.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
    if (resp.status < 200 || resp.status >= 300) {
      return { ok: false, status: resp.status, contentType: ct, error: `HTTP ${resp.status}` };
    }
    if (!SUPPORTED_IMAGE_MIMES.has(ct) && ct !== 'image/avif') {
      return { ok: false, status: resp.status, contentType: ct, error: `Unsupported format: ${ct || 'unknown'}` };
    }
    const contentLength = Number(resp.headers.get('content-length') || '0');
    let hash: string | undefined;
    if (contentLength <= MAX_FETCH_BYTES && resp.body) {
      const reader = resp.body.getReader();
      const hasher = crypto.createHash('sha256');
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_FETCH_BYTES) {
          void reader.cancel();
          hash = undefined;
          break;
        }
        hasher.update(value);
      }
      if (total > 0 && total <= MAX_FETCH_BYTES) {
        hash = hasher.digest('hex');
      }
    }
    return { ok: true, status: resp.status, contentType: ct, hash };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unreachable URL' };
  } finally {
    clearTimeout(timeout);
  }
}

export async function validateBulkCsvRows(
  csvText: string,
  allCharacters: CharacterRecord[],
  options: { checkRemoteLinks?: boolean } = {},
): Promise<{
  rows: BulkCsvPreviewRow[];
  duplicateUrlsFound: number;
  duplicateHashesFound: number;
  missingHeaderError?: string;
}> {
  const parsed = parseCsv(csvText);
  if (parsed.length < 2) {
    return {
      rows: [],
      duplicateUrlsFound: 0,
      duplicateHashesFound: 0,
      missingHeaderError: 'CSV must include a header row and at least one data row.',
    };
  }

  const headers = parsed[0].map(normalizeHeader);
  const colIdx = (name: string) => headers.indexOf(name);
  const idIdx = colIdx('character_id');
  const urlIdx = colIdx('image_url');

  if (idIdx === -1 || urlIdx === -1) {
    return {
      rows: [],
      duplicateUrlsFound: 0,
      duplicateHashesFound: 0,
      missingHeaderError: 'CSV header must include at least "character_id" and "image_url".',
    };
  }

  const byId = new Map(allCharacters.map((c) => [c.id, c]));
  const existingUrlToIds = new Map<string, string[]>();
  for (const c of allCharacters) {
    const u = c.imageUrl?.trim();
    if (!u) continue;
    const list = existingUrlToIds.get(u) ?? [];
    list.push(c.id);
    existingUrlToIds.set(u, list);
  }

  const seenBatchUrls = new Map<string, number>();
  const seenBatchHashes = new Map<string, number>();
  const previewRows: BulkCsvPreviewRow[] = [];
  let duplicateUrlsFound = 0;
  let duplicateHashesFound = 0;

  const getCell = (r: string[], name: string) => {
    const idx = colIdx(name);
    return idx >= 0 ? (r[idx] ?? '').trim() : '';
  };

  for (let i = 1; i < parsed.length && i <= 250; i++) {
    const r = parsed[i];
    const rowNumber = i + 1;
    const characterId = getCell(r, 'character_id');
    const characterName = getCell(r, 'character_name');
    const imageUrl = getCell(r, 'image_url');
    const sourceUrl = getCell(r, 'source_url');
    const sourceName = getCell(r, 'source_name');
    const movieTitle = getCell(r, 'movie_title');
    const actorName = getCell(r, 'actor_name');
    const cinematicVersion = getCell(r, 'cinematic_version');
    const rawLicense = getCell(r, 'license_status');
    const attribution = getCell(r, 'attribution');
    const notes = getCell(r, 'notes');

    const errors: string[] = [];
    const warnings: string[] = [];
    let proposedStatus: ArtworkStatus = 'PENDING_REVIEW';
    let contentHash: string | null = null;

    const { status: licenseStatus, recognized } = normalizeLicenseStatus(rawLicense);
    if (!recognized && rawLicense) {
      warnings.push(`Unrecognized license_status "${rawLicense}" — treated as UNKNOWN (LICENSE_REVIEW).`);
    }

    const matched = byId.get(characterId);
    if (!characterId) {
      errors.push('Missing character_id.');
      proposedStatus = 'REJECTED';
    } else if (!matched) {
      errors.push(`Unknown character_id "${characterId}".`);
      proposedStatus = 'WRONG_CHARACTER';
    }

    // Cross-check mapping accuracy
    if (matched) {
      if (characterName && !fuzzyIncludes(matched.name, characterName)) {
        errors.push(`Character mismatch: CSV "${characterName}" vs DB "${matched.name}".`);
        proposedStatus = 'WRONG_CHARACTER';
      }
      if (movieTitle && !fuzzyIncludes(matched.movieTitle, movieTitle)) {
        errors.push(`Movie mismatch: CSV "${movieTitle}" vs DB "${matched.movieTitle}".`);
        proposedStatus = 'WRONG_MOVIE';
      }
      if (actorName && !fuzzyIncludes(matched.actor, actorName)) {
        errors.push(`Actor mismatch: CSV "${actorName}" vs DB "${matched.actor}".`);
        proposedStatus = 'WRONG_CHARACTER';
      }
      if (cinematicVersion && !fuzzyIncludes(matched.movieVersion, cinematicVersion)) {
        warnings.push(`Version wording differs from DB ("${matched.movieVersion}") — confirm manually.`);
      }
    }

    // Validate image_url format & safety
    let safeImageUrlObj: URL | null = null;
    if (!imageUrl) {
      errors.push('Missing image_url.');
      proposedStatus = 'BROKEN';
    } else if (!imageUrl.toLowerCase().startsWith('https://')) {
      errors.push('image_url must use https://.');
      proposedStatus = 'BROKEN';
    } else {
      const check = await validatePublicImageUrl(imageUrl);
      if (!check.ok) {
        errors.push(`Unsafe or invalid image_url: ${check.error}`);
        proposedStatus = 'BROKEN';
      } else {
        safeImageUrlObj = check.url;
      }
    }

    // Validate optional source_url
    if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) {
      warnings.push('source_url should start with http:// or https://.');
    }

    // Duplicate URL detection (batch + existing DB)
    if (safeImageUrlObj) {
      const normalizedUrl = safeImageUrlObj.toString();
      const dbOwners = (existingUrlToIds.get(normalizedUrl) ?? []).filter((id) => id !== characterId);
      const batchRow = seenBatchUrls.get(normalizedUrl);
      if (dbOwners.length > 0) {
        errors.push(`Duplicate image URL already assigned to: ${dbOwners.join(', ')}.`);
        proposedStatus = 'DUPLICATE';
        duplicateUrlsFound++;
      } else if (batchRow !== undefined) {
        errors.push(`Duplicate image URL repeated from CSV row ${batchRow}.`);
        proposedStatus = 'DUPLICATE';
        duplicateUrlsFound++;
      } else {
        seenBatchUrls.set(normalizedUrl, rowNumber);
      }
    }

    // License status gating (never silently approve unlicensed/unknown artwork)
    if (licenseStatus === 'UNLICENSED') {
      errors.push('Image is marked UNLICENSED and cannot be imported.');
      proposedStatus = 'REJECTED';
    } else if (
      errors.length === 0 &&
      (licenseStatus === 'UNKNOWN' || licenseStatus === 'FAIR_USE_REVIEW' || !attribution)
    ) {
      proposedStatus = 'LICENSE_REVIEW';
      if (!attribution) warnings.push('Missing attribution — routed to LICENSE_REVIEW.');
      else warnings.push(`License "${licenseStatus}" requires rights confirmation — routed to LICENSE_REVIEW.`);
    }

    // Optional live link & SHA-256 content-hash duplicate check
    if (options.checkRemoteLinks && safeImageUrlObj && errors.length === 0) {
      const remote = await fetchRemoteImageCheck(safeImageUrlObj);
      if (!remote.ok) {
        errors.push(`Link check failed: ${remote.error ?? 'unreachable'}.`);
        proposedStatus = 'BROKEN';
      } else if (remote.hash) {
        contentHash = remote.hash;
        const hashRow = seenBatchHashes.get(remote.hash);
        if (hashRow !== undefined) {
          errors.push(`Duplicate image content (identical SHA-256) with CSV row ${hashRow}.`);
          proposedStatus = 'DUPLICATE';
          duplicateHashesFound++;
        } else {
          seenBatchHashes.set(remote.hash, rowNumber);
        }
      }
    }

    if (!sourceName) {
      warnings.push('Missing source_name — defaulted to "Manual CSV Import".');
    }

    previewRows.push({
      rowNumber,
      characterId,
      characterName,
      imageUrl: safeImageUrlObj ? safeImageUrlObj.toString() : imageUrl,
      sourceUrl,
      sourceName: sourceName || 'Manual CSV Import',
      movieTitle,
      actorName,
      cinematicVersion,
      licenseStatus,
      attribution,
      notes,
      valid: errors.length === 0,
      proposedStatus: errors.length === 0 ? proposedStatus : proposedStatus === 'PENDING_REVIEW' ? 'REJECTED' : proposedStatus,
      errors,
      warnings,
      matchedCharacter: matched
        ? {
            id: matched.id,
            name: matched.name,
            actor: matched.actor,
            movieTitle: matched.movieTitle,
            movieYear: matched.movieYear,
            movieVersion: matched.movieVersion,
          }
        : undefined,
      contentHash,
    });
  }

  return { rows: previewRows, duplicateUrlsFound, duplicateHashesFound };
}

// ==================== BINARY IMAGE MAGIC-BYTES & DIMENSION PARSER ====================
export interface ParsedImageInfo {
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  ext: 'jpg' | 'png' | 'webp';
  width: number;
  height: number;
  sha256: string;
  sizeBytes: number;
}

export function inspectImageBuffer(buf: Buffer): { ok: true; info: ParsedImageInfo } | { ok: false; error: string } {
  if (buf.length < 24) {
    return { ok: false, error: 'File is too small to be a valid image.' };
  }
  if (buf.length > MAX_UPLOAD_BYTES) {
    return { ok: false, error: `File exceeds ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB limit.` };
  }

  let mime: ParsedImageInfo['mime'] | null = null;
  let ext: ParsedImageInfo['ext'] | null = null;
  let width = 0;
  let height = 0;

  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width/height at offset 16..24
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    mime = 'image/png';
    ext = 'png';
    width = buf.readUInt32BE(16);
    height = buf.readUInt32BE(20);
  }
  // JPEG: FF D8 FF, scan SOF0..SOF3 markers for dimensions
  else if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    mime = 'image/jpeg';
    ext = 'jpg';
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = buf[offset + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3) {
        height = buf.readUInt16BE(offset + 5);
        width = buf.readUInt16BE(offset + 7);
        break;
      }
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      const segLen = buf.readUInt16BE(offset + 2);
      if (segLen < 2) break;
      offset += 2 + segLen;
    }
  }
  // WebP: RIFF....WEBP
  else if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP' &&
    buf.length >= 30
  ) {
    mime = 'image/webp';
    ext = 'webp';
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && buf.length >= 30) {
      width = 1 + buf.readUIntLE(24, 3);
      height = 1 + buf.readUIntLE(27, 3);
    } else if (chunk === 'VP8 ' && buf.length >= 30) {
      width = buf.readUInt16LE(26) & 0x3fff;
      height = buf.readUInt16LE(28) & 0x3fff;
    } else if (chunk === 'VP8L' && buf.length >= 25) {
      const b0 = buf[21];
      const b1 = buf[22];
      const b2 = buf[23];
      const b3 = buf[24];
      width = 1 + (((b1 & 0x3f) << 8) | b0);
      height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
    }
  }

  if (!mime || !ext) {
    return { ok: false, error: 'Unsupported file type. Only valid JPEG, PNG, and WebP images are accepted.' };
  }
  if (!width || !height) {
    return { ok: false, error: 'Could not read image dimensions from file header.' };
  }
  if (width < MIN_IMAGE_DIM || height < MIN_IMAGE_DIM) {
    return {
      ok: false,
      error: `Image dimensions (${width}×${height}) are too small. Minimum ${MIN_IMAGE_DIM}×${MIN_IMAGE_DIM}px required.`,
    };
  }
  if (width > MAX_IMAGE_DIM || height > MAX_IMAGE_DIM) {
    return {
      ok: false,
      error: `Image dimensions (${width}×${height}) exceed maximum ${MAX_IMAGE_DIM}×${MAX_IMAGE_DIM}px.`,
    };
  }

  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return { ok: true, info: { mime, ext, width, height, sha256, sizeBytes: buf.length } };
}

export function saveImageToPersistentStorage(
  characterId: string,
  buf: Buffer,
  info: ParsedImageInfo,
): { ok: true; filename: string; publicPath: string } | { ok: false; error: string } {
  const storage = getPersistentUploadDir();
  if (!storage.configured || !storage.dir) {
    return { ok: false, error: storage.note };
  }
  fs.mkdirSync(storage.dir, { recursive: true });
  const safeChar = characterId.replace(/[^a-z0-9_-]/gi, '').slice(0, 48) || 'char';
  const filename = `${safeChar}-${info.sha256.slice(0, 12)}.${info.ext}`;
  const baseDir = path.resolve(storage.dir);
  const resolvedPath = path.resolve(baseDir, filename);
  if (!resolvedPath.startsWith(baseDir + path.sep)) {
    return { ok: false, error: 'Invalid upload file path.' };
  }
  fs.writeFileSync(resolvedPath, buf);
  return { ok: true, filename, publicPath: `/api/artwork/files/${filename}` };
}

export function resolveUploadedArtworkPath(filename: string): string | null {
  const storage = getPersistentUploadDir();
  if (!storage.configured || !storage.dir) return null;
  if (!/^[a-zA-Z0-9_-]+-[a-f0-9]{12}\.(jpg|png|webp)$/.test(filename)) return null;
  const baseDir = path.resolve(storage.dir);
  const resolvedPath = path.resolve(baseDir, filename);
  if (!resolvedPath.startsWith(baseDir + path.sep)) return null;
  if (!fs.existsSync(resolvedPath)) return null;
  return resolvedPath;
}
