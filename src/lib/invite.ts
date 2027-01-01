import { getCanonicalAppOrigin } from './config.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Generates a canonical, shareable room invitation URL.
 * Prefers VITE_PUBLIC_APP_URL so links always use the configured production
 * domain instead of ephemeral preview origins.
 */
export function buildShareableInviteUrl(roomCode: string): string {
  const code = roomCode.trim().toUpperCase();
  const origin = getCanonicalAppOrigin();
  return `${origin}/?room=${encodeURIComponent(code)}`;
}

/**
 * Extracts a normalized room code (or UUID) from:
 * - `?room=CODE`
 * - `/room/CODE` or `/rooms/CODE`
 * - Full URLs with or without `https://`
 * - Raw room codes (case-insensitive, trimmed)
 */
export function extractRoomCodeFromInput(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  if (UUID_RE.test(trimmed)) return trimmed;

  const sanitizeExtracted = (raw: string): string => {
    const cleaned = raw.trim().replace(/[-.,;!?)}\]>/"'\\]+$/g, '');
    return UUID_RE.test(cleaned) ? cleaned : cleaned.toUpperCase();
  };

  // Match query parameter (?room=CODE, &room=CODE, or bare room=CODE) even without protocol
  const queryMatch = trimmed.match(/(?:[?&]|\b)room=([A-Za-z0-9-]+)/i);
  if (queryMatch?.[1]) {
    const sanitized = sanitizeExtracted(queryMatch[1]);
    if (sanitized) return sanitized;
  }

  // Match path style (/room/CODE or /rooms/CODE)
  const pathMatch = trimmed.match(/\/rooms?\/([A-Za-z0-9-]+)/i);
  if (pathMatch?.[1]) {
    const sanitized = sanitizeExtracted(pathMatch[1]);
    if (sanitized) return sanitized;
  }

  // Strip stray trailing slashes or punctuation on raw pasted codes
  const cleaned = trimmed.replace(/[.,;!?/\s)\]>/"'\\]+$/g, '').replace(/^["'(<[\s]+/g, '').trim();
  return sanitizeExtracted(cleaned);
}

export function extractRoomCodeFromLocation(loc: Pick<Location, 'search' | 'pathname'>): string | null {
  const params = new URLSearchParams(loc.search);
  const queryRoom = params.get('room');
  if (queryRoom && queryRoom.trim()) {
    return extractRoomCodeFromInput(queryRoom);
  }
  const pathMatch = loc.pathname.match(/^\/rooms?\/([A-Za-z0-9-]+)\/?$/i);
  if (pathMatch?.[1]) {
    return extractRoomCodeFromInput(pathMatch[1]);
  }
  return null;
}
