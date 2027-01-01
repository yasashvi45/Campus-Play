import { auth } from './firebase.ts';
import { getFetchCredentials, resolveApiUrl } from './config.ts';

let memoryGuestToken: string | null = null;

export function setMemoryGuestToken(token: string | null) {
  memoryGuestToken = token;
}

export function getMemoryGuestToken(): string | null {
  return memoryGuestToken;
}

export async function getActiveBearerToken(): Promise<string | null> {
  if (memoryGuestToken) return memoryGuestToken;
  try {
    await auth.authStateReady();
    if (auth.currentUser) {
      return await auth.currentUser.getIdToken();
    }
  } catch {
    return null;
  }
  return null;
}

export async function clearGuestSessionCookie(): Promise<void> {
  memoryGuestToken = null;
  try {
    await fetch(resolveApiUrl('/api/auth/logout'), {
      method: 'POST',
      credentials: getFetchCredentials(),
      headers: { 'X-Requested-With': 'CampusPlay' },
    });
  } catch {
    // ignore transient logout errors
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  _requireToken = false,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'CampusPlay');

  const token = await getActiveBearerToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(resolveApiUrl(path), {
    ...options,
    credentials: getFetchCredentials(),
    headers,
  });

  if (res.status === 204) {
    return {} as T;
  }

  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('text/html')) {
    throw new Error(
      'Backend API returned HTML instead of JSON. Verify VITE_API_BASE_URL is configured to your Railway backend URL.',
    );
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof (data as { error?: string }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}
