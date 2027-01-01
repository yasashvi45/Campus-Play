function normalizeOrigin(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Canonical public application origin (e.g. https://campusplay.vercel.app).
 * Always set VITE_PUBLIC_APP_URL in Vercel Production Environment Variables so
 * copied invite links never point to a temporary preview URL.
 */
export function getCanonicalAppOrigin(): string {
  const configured = normalizeOrigin(import.meta.env.VITE_PUBLIC_APP_URL);
  if (configured) return configured;
  if (typeof window !== 'undefined') return window.location.origin;
  return '';
}

export function isUsingCanonicalAppUrl(): boolean {
  return Boolean(normalizeOrigin(import.meta.env.VITE_PUBLIC_APP_URL));
}

/**
 * Optional external API base URL when the frontend is hosted on Vercel and the
 * persistent Express + Socket.IO backend runs on a separate Node host.
 * Leave unset when both frontend and backend share the same origin (or Vercel rewrites).
 */
export function getApiBaseUrl(): string {
  return normalizeOrigin(import.meta.env.VITE_API_BASE_URL) ?? '';
}

export function resolveApiUrl(path: string): string {
  const base = getApiBaseUrl();
  if (!base) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}

export function getFetchCredentials(): RequestCredentials {
  return getApiBaseUrl() ? 'include' : 'same-origin';
}

/**
 * Optional external Socket.IO server URL for split Vercel + persistent Node hosting.
 * Returns undefined for same-origin Socket.IO connections.
 */
export function getSocketUrl(): string | undefined {
  return normalizeOrigin(import.meta.env.VITE_SOCKET_URL) ?? (getApiBaseUrl() || undefined);
}
