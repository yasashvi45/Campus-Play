import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import type { AuthUserSummary } from '../shared/types.ts';

const EPHEMERAL_FALLBACK = crypto.randomBytes(32).toString('hex');
const DEFAULT_ADMIN_EMAILS = ['yasashvichowdaryvallepalli@gmail.com'];
const MIN_SESSION_SECRET_LENGTH = 32;
const PLACEHOLDER_SECRET_PATTERNS = [
  /^my[_-]?/i,
  /^change[_-]?me$/i,
  /^placeholder$/i,
  /^replace[_-]?me$/i,
  /^secret$/i,
  /^default$/i,
  /^test$/i,
];

function isWeakOrPlaceholderSecret(secret: string): boolean {
  if (secret.length < MIN_SESSION_SECRET_LENGTH) return true;
  if (PLACEHOLDER_SECRET_PATTERNS.some((re) => re.test(secret))) return true;
  if (new Set(secret).size < 10) return true;
  return false;
}

export function validateSessionSecret(): { configured: boolean; persistent: boolean } {
  const configuredSecret = process.env['SESSION_SECRET']?.trim() ?? '';
  const isProd = process.env['NODE_ENV'] === 'production';

  if (!configuredSecret) {
    if (isProd) {
      throw new Error(
        'SESSION_SECRET is missing. Set a persistent cryptographically random secret (at least 32 characters) in your deployment Secrets manager before starting in production.',
      );
    }
    console.warn(
      '[auth] SESSION_SECRET is not configured. Guest sessions use a temporary in-memory key and will expire on server restart until SESSION_SECRET is added to environment secrets.',
    );
    return { configured: false, persistent: false };
  }

  if (isWeakOrPlaceholderSecret(configuredSecret)) {
    if (isProd) {
      throw new Error(
        `SESSION_SECRET is too weak or uses a placeholder value. Configure a random secret with at least ${MIN_SESSION_SECRET_LENGTH} characters and high entropy.`,
      );
    }
    console.warn(
      `[auth] SESSION_SECRET appears too short or low-entropy (recommended: ${MIN_SESSION_SECRET_LENGTH}+ random characters).`,
    );
    return { configured: true, persistent: true };
  }

  return { configured: true, persistent: true };
}

function getAdminEmails(): Set<string> {
  const configured = process.env['ADMIN_EMAILS']?.trim();
  if (!configured) return new Set(DEFAULT_ADMIN_EMAILS);
  const parsed = configured
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return new Set(parsed.length > 0 ? parsed : DEFAULT_ADMIN_EMAILS);
}

export function isAdminEmail(email: string | null | undefined, authProvider: string): boolean {
  if (authProvider !== 'google' || !email) return false;
  return getAdminEmails().has(email.trim().toLowerCase());
}

function getSigningSecret(): string {
  const configuredSecret = process.env['SESSION_SECRET']?.trim() ?? '';
  if (configuredSecret) return configuredSecret;
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('SESSION_SECRET must be configured in production.');
  }
  return EPHEMERAL_FALLBACK;
}

export interface GuestTokenPayload {
  sub: string; // user uid (guest_...)
  userId: number;
  exp: number;
}

export function hashRecoveryCode(code: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(code.trim().toUpperCase(), salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyRecoveryCode(code: string, storedHash: string | null): boolean {
  if (!storedHash) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(code.trim().toUpperCase(), salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function generateRecoveryCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let raw = '';
  for (let i = 0; i < 8; i++) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

export function signGuestToken(userId: number, uid: string): string {
  const payload: GuestTokenPayload = {
    sub: uid,
    userId,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 30, // 30 days
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');
  return `guest.${body}.${sig}`;
}

function verifyGuestToken(token: string): GuestTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'guest') return null;
  const [, body, sig] = parts;
  const expected = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as GuestTokenPayload;
    if (!parsed.sub || typeof parsed.userId !== 'number' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function resolveUserFromToken(rawToken: string | undefined | null): Promise<AuthUserSummary | null> {
  if (!rawToken) return null;
  const token = rawToken.trim();
  if (!token) return null;

  // 1. Check signed guest session token
  if (token.startsWith('guest.')) {
    const payload = verifyGuestToken(token);
    if (!payload) return null;
    const rows = await db
      .select({
        id: users.id,
        uid: users.uid,
        displayName: users.displayName,
        email: users.email,
        authProvider: users.authProvider,
      })
      .from(users)
      .where(eq(users.id, payload.userId))
      .limit(1);
    const row = rows[0];
    if (!row || row.uid !== payload.sub) return null;
    return {
      id: row.id,
      uid: row.uid,
      displayName: row.displayName,
      email: row.email,
      authProvider: row.authProvider === 'google' ? 'google' : 'guest',
      isAdmin: row.authProvider === 'google' && isAdminEmail(row.email, row.authProvider),
    };
  }

  // 2. Otherwise verify Firebase ID token (Google Sign-In)
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email ?? null;
    const fallbackName =
      decoded.name?.trim() || (email ? email.split('@')[0] : 'Commander');
    const upserted = await db
      .insert(users)
      .values({
        uid: decoded.uid,
        displayName: fallbackName.slice(0, 40),
        email,
        authProvider: 'google',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          updatedAt: new Date(),
        },
      })
      .returning({
        id: users.id,
        uid: users.uid,
        displayName: users.displayName,
        email: users.email,
        authProvider: users.authProvider,
      });
    const row = upserted[0];
    return {
      id: row.id,
      uid: row.uid,
      displayName: row.displayName,
      email: row.email,
      authProvider: 'google',
      isAdmin: isAdminEmail(row.email, 'google'),
    };
  } catch {
    return null;
  }
}

export const SESSION_COOKIE_NAME = 'cp_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

export function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      const val = part.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return null;
}

function isSecureRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
  return req.secure || proto === 'https';
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
  ];
  if (isSecureRequest(req)) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isSecureRequest(req)) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

export function getAllowedOrigins(): Set<string> {
  const allowed = new Set<string>();
  const rawList = [
    process.env['ALLOWED_ORIGINS'] ?? '',
    process.env['PUBLIC_APP_URL'] ?? '',
    process.env['APP_URL'] ?? '',
  ];
  for (const entry of rawList) {
    for (const part of entry.split(',')) {
      const cleaned = part.trim().replace(/\/+$/, '');
      if (!cleaned) continue;
      try {
        allowed.add(new URL(cleaned).origin.toLowerCase());
      } catch {
        // ignore invalid origin strings
      }
    }
  }
  return allowed;
}

export function isAllowedOrigin(origin: string | undefined, hostHeader: string | undefined): boolean {
  if (!origin) return true; // Non-browser / same-origin clients without Origin header
  try {
    const parsedOrigin = new URL(origin);
    const originNormalized = parsedOrigin.origin.toLowerCase();
    if (getAllowedOrigins().has(originNormalized)) {
      return true;
    }
    if (!hostHeader) return false;
    const requestHost = hostHeader.split(',')[0].trim().toLowerCase();
    return parsedOrigin.host.toLowerCase() === requestHost;
  } catch {
    return false;
  }
}

export function isSafeCookieMutation(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const origin = req.headers.origin;
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '').split(',')[0].trim();
  if (origin) {
    return isAllowedOrigin(origin, host);
  }
  if (req.headers['x-requested-with'] === 'CampusPlay') return true;
  return false;
}

function extractRequestToken(req: Request): { token: string | null; fromCookie: boolean } {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    const bearer = header.slice('Bearer '.length).trim();
    if (bearer) return { token: bearer, fromCookie: false };
  }
  const cookieToken = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
  if (cookieToken) {
    return { token: cookieToken, fromCookie: true };
  }
  return { token: null, fromCookie: false };
}

export async function resolveUserFromCookieHeader(
  cookieHeader: string | undefined,
): Promise<AuthUserSummary | null> {
  const token = parseCookieValue(cookieHeader, SESSION_COOKIE_NAME);
  if (!token) return null;
  return resolveUserFromToken(token);
}

export interface AuthedRequest extends Request {
  authUser?: AuthUserSummary;
}

export async function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction): Promise<void> {
  try {
    const { token, fromCookie } = extractRequestToken(req);
    if (token && (!fromCookie || isSafeCookieMutation(req))) {
      req.authUser = (await resolveUserFromToken(token)) ?? undefined;
    }
  } catch (error) {
    console.error('Optional auth lookup failed:', error);
  }
  next();
}

export async function requireUser(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { token, fromCookie } = extractRequestToken(req);
    if (!token) {
      res.status(401).json({ error: 'Please sign in as a guest or with Google to continue.' });
      return;
    }
    if (fromCookie && !isSafeCookieMutation(req)) {
      res.status(403).json({ error: 'Cross-site request blocked.' });
      return;
    }
    const user = await resolveUserFromToken(token);
    if (!user) {
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }
    req.authUser = user;
    next();
  } catch (error) {
    console.error('Auth verification failed:', error);
    res.status(500).json({ error: 'Authentication verification failed.' });
  }
}

export async function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  await requireUser(req, res, () => {
    if (!req.authUser || !req.authUser.isAdmin) {
      res.status(403).json({ error: 'Administrator access requires a verified admin Google account.' });
      return;
    }
    next();
  });
}

export async function createGuestUser(displayName: string) {
  const cleanName = displayName.trim().slice(0, 36);
  const uid = `guest_${crypto.randomUUID()}`;
  const recoveryCode = generateRecoveryCode();
  const recoveryCodeHash = hashRecoveryCode(recoveryCode);

  const inserted = await db
    .insert(users)
    .values({
      uid,
      displayName: cleanName,
      email: null,
      authProvider: 'guest',
      recoveryCodeHash,
    })
    .returning({
      id: users.id,
      uid: users.uid,
      displayName: users.displayName,
      email: users.email,
      authProvider: users.authProvider,
    });

  const user = inserted[0];
  const token = signGuestToken(user.id, user.uid);
  return {
    user: {
      id: user.id,
      uid: user.uid,
      displayName: user.displayName,
      email: user.email,
      authProvider: 'guest' as const,
    },
    token,
    recoveryCode,
  };
}

export async function recoverGuestUser(uid: string, recoveryCode: string) {
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.uid, uid.trim()))
    .limit(1);
  const row = rows[0];
  if (!row || row.authProvider !== 'guest') return null;
  if (!verifyRecoveryCode(recoveryCode, row.recoveryCodeHash)) return null;

  const token = signGuestToken(row.id, row.uid);
  return {
    user: {
      id: row.id,
      uid: row.uid,
      displayName: row.displayName,
      email: row.email,
      authProvider: 'guest' as const,
      isAdmin: false,
    },
    token,
  };
}
