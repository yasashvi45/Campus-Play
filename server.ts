import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import {
  clearSessionCookie,
  createGuestUser,
  getAllowedOrigins,
  isAllowedOrigin,
  isSafeCookieMutation,
  optionalAuth,
  recoverGuestUser,
  requireAdmin,
  requireUser,
  resolveUserFromCookieHeader,
  resolveUserFromToken,
  setSessionCookie,
  validateSessionSecret,
  type AuthedRequest,
} from './src/server/auth.ts';
import { sql } from 'drizzle-orm';
import { db, pool } from './src/db/index.ts';
import {
  buildArtworkAudit,
  findDuplicateImageUrls,
  getAllCharacters,
  getCompletenessReport,
  updateCharacterAdmin,
} from './src/server/characters.ts';
import {
  buildRankAudit,
  buildVerificationSummary,
  formatAttributionWithLicense,
  formatPendingReasonWithStatus,
} from './src/server/characterVerification.ts';
import {
  ALLOWED_CSV_COLUMNS,
  getPersistentUploadDir,
  inspectImageBuffer,
  resolveUploadedArtworkPath,
  saveImageToPersistentStorage,
  validateBulkCsvRows,
} from './src/server/artworkImport.ts';
import { AuctionError, auctionEngine } from './src/server/auctionEngine.ts';
import { CURRENCY_META } from './src/shared/format.ts';
import dns from 'node:dns/promises';
import net from 'node:net';

const PORT = Number(process.env['PORT'] || 3000);
const isProduction = process.env['NODE_ENV'] === 'production';
const isServerless = Boolean(process.env['VERCEL']);

export const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  // Explicit origin-checked CORS for split Vercel frontend + persistent API host
  const origin = req.headers.origin ? String(req.headers.origin) : undefined;
  const hostHeader = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '');
  if (origin && isAllowedOrigin(origin, hostHeader)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With',
    );
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  } else if (origin && req.method === 'OPTIONS' && req.path.startsWith('/api/')) {
    res.status(403).json({ error: 'Cross-origin request rejected.' });
    return;
  }

  next();
});
const jsonParser1mb = express.json({ limit: '1mb' });
app.use((req, res, next) => {
  if (req.path === '/api/admin/artwork/upload') {
    next();
    return;
  }
  jsonParser1mb(req, res, next);
});

const server = http.createServer(app);
const io: SocketIOServer | null = isServerless
  ? null
  : new SocketIOServer(server, {
      cors: {
        origin: (_origin, callback) => {
          // Actual per-request allowlist + host comparison happens in allowRequest below
          callback(null, true);
        },
        credentials: true,
      },
      allowRequest: (req, callback) => {
        const hostHeader = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '');
        const originHeader = req.headers.origin ? String(req.headers.origin) : undefined;
        if (!isAllowedOrigin(originHeader, hostHeader)) {
          callback('Cross-origin WebSocket connection rejected.', false);
          return;
        }
        callback(null, true);
      },
      transports: ['websocket', 'polling'],
    });

if (io) {
  auctionEngine.setSocketServer(io);
}

function sendRouteError(res: express.Response, err: unknown, fallback = 'Request failed') {
  if (err instanceof AuctionError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: err.issues[0]?.message ?? 'Invalid input.' });
    return;
  }
  console.error(fallback, err);
  res.status(500).json({ error: fallback });
}

// ==================== RATE LIMITING ====================
const rateBuckets = new Map<string, number[]>();

function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const cutoff = now - windowMs;
  const list = rateBuckets.get(key);
  if (!list) {
    rateBuckets.set(key, [now]);
    return true;
  }
  const fresh = list.filter((ts) => ts > cutoff);
  if (fresh.length >= maxRequests) {
    rateBuckets.set(key, fresh);
    return false;
  }
  fresh.push(now);
  rateBuckets.set(key, fresh);
  return true;
}

if (!isServerless) {
  setInterval(() => {
    const now = Date.now();
    for (const [k, list] of rateBuckets.entries()) {
      const fresh = list.filter((ts) => now - ts < 60_000);
      if (fresh.length === 0) rateBuckets.delete(k);
      else rateBuckets.set(k, fresh);
    }
  }, 60_000).unref();
}

function makeRateLimitMiddleware(bucketPrefix: string, maxRequests: number, windowMs: number) {
  return (req: AuthedRequest, res: express.Response, next: express.NextFunction) => {
    const actor = req.authUser ? `u:${req.authUser.id}` : `ip:${req.ip || 'unknown'}`;
    if (!checkRateLimit(`${bucketPrefix}:${actor}`, maxRequests, windowMs)) {
      res.status(429).json({ error: 'Too many requests. Please slow down briefly.' });
      return;
    }
    next();
  };
}

const authLimiter = makeRateLimitMiddleware('auth', 25, 60_000);
const bidLimiter = makeRateLimitMiddleware('bid', 60, 10_000);
const tradeLimiter = makeRateLimitMiddleware('trade', 25, 10_000);
const adminLimiter = makeRateLimitMiddleware('admin', 60, 60_000);
const reportLimiter = makeRateLimitMiddleware('report', 15, 60_000);

// ==================== HEALTH CHECK ====================
app.get('/api/health', async (_req, res) => {
  const started = performance.now();
  try {
    await db.execute(sql`SELECT 1 AS ok`);
    const dbLatencyMs = Math.round((performance.now() - started) * 10) / 10;
    const mem = process.memoryUsage();
    res.json({
      status: 'ok',
      mode: isServerless ? 'serverless' : 'persistent',
      realtimeTransport: io ? 'socketio' : 'external-required',
      allowedOriginsConfigured: getAllowedOrigins().size,
      db: 'connected',
      dbLatencyMs,
      uptimeSeconds: Math.round(process.uptime()),
      memoryMB: {
        rss: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
        heapUsed: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
      },
      socketsConnected: io?.engine?.clientsCount ?? 0,
      engineTimers: auctionEngine.getEngineMetrics(),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Health check DB failure:', err instanceof Error ? err.message : 'unknown error');
    res.status(503).json({
      status: 'degraded',
      db: 'unavailable',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  }
});

// ==================== AUTH ROUTES ====================
app.post('/api/auth/guest', authLimiter, async (req, res) => {
  try {
    const body = z
      .object({
        displayName: z.string().trim().min(1, 'Please enter your display name.').max(36),
      })
      .parse(req.body);
    const created = await createGuestUser(body.displayName);
    setSessionCookie(req, res, created.token);
    res.status(201).json(created);
  } catch (err) {
    sendRouteError(res, err, 'Could not create guest session.');
  }
});

app.post('/api/auth/recover', authLimiter, async (req, res) => {
  try {
    const body = z
      .object({
        uid: z.string().trim().min(4),
        recoveryCode: z.string().trim().min(4),
      })
      .parse(req.body);
    const recovered = await recoverGuestUser(body.uid, body.recoveryCode);
    if (!recovered) {
      res.status(401).json({ error: 'Invalid guest ID or recovery code.' });
      return;
    }
    setSessionCookie(req, res, recovered.token);
    res.json(recovered);
  } catch (err) {
    sendRouteError(res, err, 'Could not recover guest session.');
  }
});

app.post('/api/auth/logout', (req, res) => {
  const hasBearer = req.headers.authorization?.startsWith('Bearer ');
  if (!hasBearer && req.headers.cookie && !isSafeCookieMutation(req)) {
    res.status(403).json({ error: 'Cross-site request blocked.' });
    return;
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/restore', optionalAuth, async (req: AuthedRequest, res) => {
  try {
    if (!req.authUser) {
      res.json({ user: null, activeRooms: [] });
      return;
    }
    const allRooms = await auctionEngine.listRoomsForUser(req.authUser.id);
    const activeRooms = allRooms.filter(
      (r) =>
        (r.isMember || r.isHost || r.isCoHost) &&
        (r.status === 'LIVE' || r.status === 'PAUSED' || r.status === 'WAITING'),
    );
    res.json({ user: req.authUser, activeRooms });
  } catch (err) {
    sendRouteError(res, err, 'Could not restore session.');
  }
});

app.get('/api/auth/me', requireUser, (req: AuthedRequest, res) => {
  res.json({ user: req.authUser });
});

app.post('/api/auth/google', requireUser, (req: AuthedRequest, res) => {
  // Clear any leftover guest session cookie when authenticating with Google
  if (req.authUser?.authProvider === 'google' && req.headers.cookie) {
    clearSessionCookie(req, res);
  }
  res.json({ user: req.authUser });
});

// ==================== CHARACTER DATABASE ====================
app.get('/api/characters/report', async (_req, res) => {
  try {
    const report = await getCompletenessReport();
    res.json(report);
  } catch (err) {
    sendRouteError(res, err, 'Failed to load character completeness report.');
  }
});

// ==================== ADMIN CHARACTER DATABASE MANAGER ====================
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

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AuctionError('Invalid image URL format.', 400);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new AuctionError('Only http:// or https:// image URLs are allowed.', 400);
  }
  if (parsed.username || parsed.password) {
    throw new AuctionError('Image URLs with embedded credentials are not allowed.', 400);
  }
  const hostname = parsed.hostname.toLowerCase();
  if (hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new AuctionError('Private or localhost image URLs are blocked.', 400);
  }
  if (net.isIP(hostname) && isPrivateIp(hostname)) {
    throw new AuctionError('Private IP image URLs are blocked.', 400);
  }
  try {
    const lookups = await dns.lookup(hostname, { all: true, verbatim: true });
    if (lookups.length === 0 || lookups.some((entry) => isPrivateIp(entry.address))) {
      throw new AuctionError('Image host resolves to a restricted network address.', 400);
    }
  } catch (err) {
    if (err instanceof AuctionError) throw err;
    throw new AuctionError('Could not resolve image hostname.', 400);
  }
  return parsed;
}

function isLocalUploadedArtworkUrl(raw: string): boolean {
  return /^\/api\/artwork\/files\/[a-zA-Z0-9_-]+-[a-f0-9]{12}\.(jpg|png|webp)$/.test(raw.trim());
}

app.get('/api/artwork/files/:filename', (req, res) => {
  const filename = String(req.params['filename'] ?? '');
  const resolved = resolveUploadedArtworkPath(filename);
  if (!resolved) {
    res.status(404).json({ error: 'Artwork file not found.' });
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  res.setHeader('Content-Type', mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(resolved);
});

app.get('/api/admin/characters', requireAdmin, adminLimiter, async (_req: AuthedRequest, res) => {
  try {
    const all = await getAllCharacters(true);
    const report = await getCompletenessReport();
    const artworkAudit = buildArtworkAudit(all);
    const verificationSummary = buildVerificationSummary(all);
    const rankAudit = buildRankAudit(all);
    const duplicates = Object.fromEntries(findDuplicateImageUrls(all).entries());
    res.json({ characters: all, report, artworkAudit, verificationSummary, rankAudit, duplicates });
  } catch (err) {
    sendRouteError(res, err, 'Failed to load admin character catalog.');
  }
});

app.get('/api/admin/characters/verification-audit', requireAdmin, adminLimiter, async (_req: AuthedRequest, res) => {
  try {
    const all = await getAllCharacters(true);
    res.json({
      verificationSummary: buildVerificationSummary(all),
      rankAudit: buildRankAudit(all),
      artworkAudit: buildArtworkAudit(all),
    });
  } catch (err) {
    sendRouteError(res, err, 'Failed to run verification audit.');
  }
});

app.get('/api/admin/artwork/csv-template', requireAdmin, (_req: AuthedRequest, res) => {
  const header = ALLOWED_CSV_COLUMNS.join(',');
  const sampleRows = [
    'mcu-iron-man-mk85,Iron Man,https://example.com/authorized-iron-man-endgame.jpg,https://example.com/source-page,Authorized Studio Press Kit,Avengers: Endgame,Robert Downey Jr.,Mark LXXXV Nanotech Armor,PRESS_KIT,"© Marvel Studios — Authorized press still",Replace example URLs before importing',
    'mcu-captain-america,Captain America,https://example.com/authorized-cap-endgame.jpg,https://example.com/source-page,Authorized Press Kit,Avengers: Endgame,Chris Evans,Worthy Mjolnir Endgame,ATTRIBUTION_REQUIRED,"© Marvel Studios — Attribution required",Replace example URLs before importing',
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="campus-play-artwork-template.csv"');
  res.send([header, ...sampleRows].join('\n'));
});

app.post('/api/admin/artwork/bulk-csv', requireAdmin, adminLimiter, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        csvText: z.string().min(10, 'CSV content is empty.').max(600_000, 'CSV file exceeds 600 KB limit.'),
        dryRun: z.boolean().default(true),
        checkRemoteLinks: z.boolean().default(false),
      })
      .parse(req.body ?? {});

    const all = await getAllCharacters(true);
    const result = await validateBulkCsvRows(body.csvText, all, {
      checkRemoteLinks: body.checkRemoteLinks,
    });
    if (result.missingHeaderError) {
      res.status(400).json({ error: result.missingHeaderError });
      return;
    }

    let importedRows = 0;
    if (!body.dryRun) {
      for (const row of result.rows) {
        if (!row.valid) continue;
        // Never auto-verify bulk-imported images; always require human review before VERIFIED_AUTHENTIC
        const targetStatus =
          row.proposedStatus === 'LICENSE_REVIEW' ? 'LICENSE_REVIEW' : 'PENDING_REVIEW';
        const attrText = row.attribution
          ? `${row.attribution}${row.sourceUrl ? ` (${row.sourceUrl})` : ''}`
          : row.sourceUrl
            ? `Source: ${row.sourceUrl}`
            : '';
        const pendingNote = row.notes
          ? `${row.notes}${row.contentHash ? ` [sha256:${row.contentHash.slice(0, 12)}]` : ''}`
          : `Bulk CSV import from ${row.sourceName}${row.contentHash ? ` [sha256:${row.contentHash.slice(0, 12)}]` : ''}`;

        const updated = await updateCharacterAdmin(row.characterId, {
          imageUrl: row.imageUrl,
          imageSource: row.sourceName,
          imageAttribution: formatAttributionWithLicense(attrText, row.licenseStatus),
          verificationStatus: 'awaiting_artwork',
          pendingReason: formatPendingReasonWithStatus(targetStatus, pendingNote),
          lastValidatedAt: new Date(),
        });
        if (updated) importedRows++;
      }
    }

    const validRows = result.rows.filter((r) => r.valid).length;
    const nextAll = body.dryRun ? all : await getAllCharacters(true);
    res.json({
      dryRun: body.dryRun,
      totalRows: result.rows.length,
      validRows,
      importedRows,
      rejectedRows: result.rows.length - validRows,
      duplicateUrlsFound: result.duplicateUrlsFound,
      duplicateHashesFound: result.duplicateHashesFound,
      rows: result.rows,
      artworkAudit: buildArtworkAudit(nextAll),
    });
  } catch (err) {
    sendRouteError(res, err, 'Bulk CSV import failed.');
  }
});

app.post(
  '/api/admin/artwork/upload',
  express.json({ limit: '8mb' }),
  requireAdmin,
  adminLimiter,
  async (req: AuthedRequest, res) => {
    try {
      const storage = getPersistentUploadDir();
      const body = z
        .object({
          characterId: z.string().trim().min(1).max(80),
          dataBase64: z.string().min(32).max(7_500_000),
          sourceName: z.string().trim().min(2).max(200),
          sourceUrl: z.string().trim().max(500).optional(),
          attribution: z.string().trim().max(300).optional(),
          licenseStatus: z
            .enum([
              'LICENSED',
              'PRESS_KIT',
              'ATTRIBUTION_REQUIRED',
              'FAIR_USE_REVIEW',
              'UNKNOWN',
              'UNLICENSED',
            ])
            .default('UNKNOWN'),
          notes: z.string().trim().max(240).optional(),
        })
        .parse(req.body ?? {});

      if (!storage.configured) {
        res.status(501).json({
          storageConfigured: false,
          error: storage.note,
        });
        return;
      }

      const all = await getAllCharacters(true);
      const target = all.find((c) => c.id === body.characterId);
      if (!target) {
        res.status(404).json({ error: 'Character not found.' });
        return;
      }

      if (body.licenseStatus === 'UNLICENSED') {
        res.status(400).json({ error: 'Unlicensed images cannot be uploaded to the catalogue.' });
        return;
      }

      const strippedBase64 = body.dataBase64.replace(/^data:image\/[a-z+]+;base64,/i, '');
      const buf = Buffer.from(strippedBase64, 'base64');
      const inspected = inspectImageBuffer(buf);
      if (!inspected.ok) {
        res.status(400).json({ error: inspected.error });
        return;
      }

      const saved = saveImageToPersistentStorage(target.id, buf, inspected.info);
      if (!saved.ok) {
        res.status(501).json({ storageConfigured: false, error: saved.error });
        return;
      }

      const needsLicense =
        body.licenseStatus === 'UNKNOWN' ||
        body.licenseStatus === 'FAIR_USE_REVIEW' ||
        !body.attribution?.trim();
      const targetStatus = needsLicense ? 'LICENSE_REVIEW' : 'PENDING_REVIEW';
      const attrCombined = [body.attribution?.trim(), body.sourceUrl?.trim() ? `(${body.sourceUrl.trim()})` : '']
        .filter(Boolean)
        .join(' ');
      const noteText = `${body.notes?.trim() || 'Manual upload'} [${inspected.info.width}×${inspected.info.height}, sha256:${inspected.info.sha256.slice(0, 12)}]`;

      const updated = await updateCharacterAdmin(target.id, {
        imageUrl: saved.publicPath,
        imageSource: body.sourceName,
        imageAttribution: formatAttributionWithLicense(attrCombined, body.licenseStatus),
        verificationStatus: 'awaiting_artwork',
        pendingReason: formatPendingReasonWithStatus(targetStatus, noteText),
        lastValidatedAt: new Date(),
      });

      const nextAll = await getAllCharacters(true);
      res.status(201).json({
        storageConfigured: true,
        character: updated,
        imageMeta: inspected.info,
        artworkAudit: buildArtworkAudit(nextAll),
        report: await getCompletenessReport(),
        duplicates: Object.fromEntries(findDuplicateImageUrls(nextAll).entries()),
      });
    } catch (err) {
      sendRouteError(res, err, 'Manual image upload failed.');
    }
  },
);

app.patch('/api/admin/characters/:id', requireAdmin, adminLimiter, async (req: AuthedRequest, res) => {
  try {
    const id = String(req.params['id']);
    const body = z
      .object({
        name: z.string().trim().min(1).max(120).optional(),
        realName: z.string().trim().min(1).max(120).optional(),
        actor: z.string().trim().min(1).max(120).optional(),
        movieTitle: z.string().trim().min(1).max(160).optional(),
        movieYear: z.number().int().min(1980).max(2035).optional(),
        universe: z.string().trim().min(1).max(80).optional(),
        category: z.enum(['Hero', 'Villain', 'Antihero', 'Combatant']).optional(),
        teamAffiliation: z.string().trim().max(120).optional(),
        movieVersion: z.string().trim().max(160).optional(),
        tier: z.enum(['S', 'A', 'B', 'C']).optional(),
        basePrice: z.number().positive().max(10000).optional(),
        globalRank: z.number().int().positive().max(10000).optional(),
        imageUrl: z.string().trim().max(1000).nullable().optional(),
        imageSource: z.string().trim().max(240).optional(),
        imageAttribution: z.string().trim().max(400).optional(),
        verificationStatus: z.enum(['verified', 'awaiting_artwork']).optional(),
        artworkStatus: z
          .enum([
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
          ])
          .optional(),
        licenseStatus: z
          .enum([
            'LICENSED',
            'PRESS_KIT',
            'ATTRIBUTION_REQUIRED',
            'FAIR_USE_REVIEW',
            'UNKNOWN',
            'UNLICENSED',
            'ORIGINAL_ARTWORK',
          ])
          .optional(),
        pendingReason: z.string().trim().max(320).nullable().optional(),
        isEnabled: z.boolean().optional(),
        tmdbMovieId: z.number().int().positive().nullable().optional(),
        tmdbPersonId: z.number().int().positive().nullable().optional(),
        allowDuplicate: z.boolean().optional(),
        manualChecks: z
          .object({
            characterMatch: z.boolean(),
            actorMatch: z.boolean(),
            versionMatch: z.boolean(),
            movieMatch: z.boolean(),
          })
          .optional(),
      })
      .parse(req.body ?? {});

    const all = await getAllCharacters(true);
    const existing = all.find((c) => c.id === id);
    if (!existing) {
      res.status(404).json({ error: 'Character not found.' });
      return;
    }

    const finalUrl = body.imageUrl !== undefined ? (body.imageUrl ? body.imageUrl.trim() : null) : existing.imageUrl;
    if (body.imageUrl && !isLocalUploadedArtworkUrl(body.imageUrl)) {
      const safe = await assertSafePublicUrl(body.imageUrl);
      body.imageUrl = safe.toString();
    }

    // Prevent duplicate image assignments unless explicitly authorized by admin
    if (finalUrl && !body.allowDuplicate) {
      const normalizedFinal = finalUrl.trim();
      const conflicting = all.filter(
        (c) => c.id !== id && c.imageUrl?.trim() === normalizedFinal,
      );
      if (conflicting.length > 0) {
        res.status(409).json({
          error: `Duplicate image URL already assigned to: ${conflicting.map((c) => `${c.name} (${c.id})`).join(', ')}. Authorize override explicitly to reuse.`,
          duplicateIds: conflicting.map((c) => c.id),
        });
        return;
      }
    }

    const finalLicense = body.licenseStatus ?? existing.licenseStatus ?? (finalUrl ? 'UNKNOWN' : 'ORIGINAL_ARTWORK');

    // Require source, attribution, cleared license, and 4-point manual confirmation before marking verified
    const wantsVerified =
      body.verificationStatus === 'verified' || body.artworkStatus === 'VERIFIED_AUTHENTIC';
    if (wantsVerified) {
      if (!finalUrl) {
        res.status(400).json({ error: 'Cannot mark verified without an approved image URL.' });
        return;
      }
      const finalSource = (body.imageSource ?? existing.imageSource ?? '').trim();
      const finalAttribution = (body.imageAttribution ?? existing.imageAttribution ?? '').trim();
      if (!finalSource || /pending/i.test(finalSource) || !finalAttribution) {
        res.status(400).json({
          error: 'Source provider and attribution notice are required before verifying an image.',
        });
        return;
      }
      if (
        finalLicense === 'UNKNOWN' ||
        finalLicense === 'UNLICENSED' ||
        finalLicense === 'FAIR_USE_REVIEW'
      ) {
        res.status(400).json({
          error: `Cannot mark VERIFIED_AUTHENTIC while license status is "${finalLicense}". Confirm usage rights (LICENSED, PRESS_KIT, or ATTRIBUTION_REQUIRED) first.`,
        });
        return;
      }
      if (
        !body.manualChecks ||
        !(
          body.manualChecks.characterMatch &&
          body.manualChecks.actorMatch &&
          body.manualChecks.versionMatch &&
          body.manualChecks.movieMatch
        )
      ) {
        res.status(400).json({
          error: 'Confirm all 4 manual verification checks (character, actor, version, movie) before approving.',
        });
        return;
      }
    }

    const nextArtworkStatus = wantsVerified
      ? 'VERIFIED_AUTHENTIC'
      : body.artworkStatus ??
        (finalUrl
          ? finalLicense === 'UNKNOWN' || finalLicense === 'FAIR_USE_REVIEW' || finalLicense === 'UNLICENSED'
            ? 'LICENSE_REVIEW'
            : 'PENDING_REVIEW'
          : 'ORIGINAL_FALLBACK_ARTWORK');

    const {
      allowDuplicate: _allowDup,
      manualChecks: _mc,
      artworkStatus: _as,
      licenseStatus: _ls,
      ...patchFields
    } = body;

    const updatedAttr =
      body.imageAttribution !== undefined || body.licenseStatus !== undefined
        ? formatAttributionWithLicense(body.imageAttribution ?? existing.imageAttribution ?? '', finalLicense)
        : undefined;

    const updated = await updateCharacterAdmin(id, {
      ...patchFields,
      verificationStatus: wantsVerified ? 'verified' : 'awaiting_artwork',
      imageAttribution: updatedAttr,
      lastValidatedAt: wantsVerified ? new Date() : undefined,
      pendingReason: wantsVerified
        ? null
        : formatPendingReasonWithStatus(nextArtworkStatus, patchFields.pendingReason ?? existing.pendingReason),
    });
    if (!updated) {
      res.status(404).json({ error: 'Character not found.' });
      return;
    }
    const nextAll = await getAllCharacters(true);
    const report = await getCompletenessReport();
    const artworkAudit = buildArtworkAudit(nextAll);
    const duplicates = Object.fromEntries(findDuplicateImageUrls(nextAll).entries());
    res.json({ character: updated, report, artworkAudit, duplicates });
  } catch (err) {
    sendRouteError(res, err, 'Could not update character.');
  }
});

app.post('/api/admin/characters/:id/reject-image', requireAdmin, adminLimiter, async (req: AuthedRequest, res) => {
  try {
    const id = String(req.params['id']);
    const body = z
      .object({
        reason: z.string().trim().min(3).max(280),
        artworkStatus: z
          .enum([
            'REJECTED',
            'WRONG_CHARACTER',
            'WRONG_MOVIE',
            'WRONG_VERSION',
            'DUPLICATE',
            'BROKEN',
            'LICENSE_REVIEW',
          ])
          .default('REJECTED'),
      })
      .parse(req.body ?? {});

    const updated = await updateCharacterAdmin(id, {
      imageUrl: body.artworkStatus === 'LICENSE_REVIEW' ? undefined : null,
      imageSource: body.artworkStatus === 'LICENSE_REVIEW' ? undefined : 'Pending verified movie still',
      imageAttribution: body.artworkStatus === 'LICENSE_REVIEW' ? undefined : '',
      verificationStatus: 'awaiting_artwork',
      pendingReason: formatPendingReasonWithStatus(body.artworkStatus, body.reason),
      lastValidatedAt: new Date(),
    });
    if (!updated) {
      res.status(404).json({ error: 'Character not found.' });
      return;
    }
    const nextAll = await getAllCharacters(true);
    const report = await getCompletenessReport();
    const artworkAudit = buildArtworkAudit(nextAll);
    const duplicates = Object.fromEntries(findDuplicateImageUrls(nextAll).entries());
    res.json({ character: updated, report, artworkAudit, duplicates });
  } catch (err) {
    sendRouteError(res, err, 'Could not reject image.');
  }
});

app.post('/api/admin/characters/audit-urls', requireAdmin, adminLimiter, async (_req: AuthedRequest, res) => {
  try {
    const all = await getAllCharacters(true);
    const withUrls = all.filter((c) => Boolean(c.imageUrl?.trim()));
    const broken: Array<{ id: string; name: string; imageUrl: string; reason: string }> = [];

    for (const c of withUrls) {
      const url = c.imageUrl!.trim();
      try {
        const safeUrl = await assertSafePublicUrl(url);
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        try {
          let response = await fetch(safeUrl.toString(), {
            method: 'HEAD',
            redirect: 'manual',
            signal: controller.signal,
          });
          if (response.status === 405 || response.status === 403) {
            response = await fetch(safeUrl.toString(), {
              method: 'GET',
              redirect: 'manual',
              signal: controller.signal,
              headers: { Range: 'bytes=0-512' },
            });
          }
          const ct = (response.headers.get('content-type') || '').toLowerCase();
          if (response.status < 200 || response.status >= 300) {
            broken.push({ id: c.id, name: c.name, imageUrl: url, reason: `HTTP ${response.status}` });
          } else if (!ct.startsWith('image/')) {
            broken.push({ id: c.id, name: c.name, imageUrl: url, reason: `Non-image content-type: ${ct || 'unknown'}` });
          }
        } finally {
          clearTimeout(timeout);
        }
      } catch (err) {
        broken.push({
          id: c.id,
          name: c.name,
          imageUrl: url,
          reason: err instanceof Error ? err.message : 'Unreachable URL',
        });
      }
    }

    res.json({
      checkedCount: withUrls.length,
      brokenCount: broken.length,
      brokenImageUrls: broken,
      artworkAudit: buildArtworkAudit(all),
      note: 'HTTP reachability checks only verify URL availability — never visual character accuracy.',
    });
  } catch (err) {
    sendRouteError(res, err, 'Failed to audit image URLs.');
  }
});

app.post('/api/admin/characters/:id/validate-image', requireAdmin, async (req: AuthedRequest, res) => {
  try {
    const id = String(req.params['id']);
    const body = z
      .object({
        imageUrl: z.string().trim().max(1000).optional(),
      })
      .parse(req.body ?? {});

    const all = await getAllCharacters(true);
    const target = all.find((c) => c.id === id);
    if (!target) {
      res.status(404).json({ error: 'Character not found.' });
      return;
    }

    const candidateUrl = body.imageUrl ?? target.imageUrl ?? '';
    if (!candidateUrl) {
      res.json({
        ok: false,
        status: 'missing',
        reason: 'No image URL provided.',
        duplicateIds: [],
      });
      return;
    }

    const safeUrl = await assertSafePublicUrl(candidateUrl);
    const duplicateIds = all
      .filter((c) => c.id !== id && c.imageUrl?.trim() === safeUrl.toString())
      .map((c) => c.id);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6500);
    try {
      let response = await fetch(safeUrl.toString(), {
        method: 'HEAD',
        redirect: 'manual',
        signal: controller.signal,
      });
      if (response.status === 405 || response.status === 403) {
        response = await fetch(safeUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: { Range: 'bytes=0-1024' },
        });
      }
      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      const okHttp = response.status >= 200 && response.status < 300;
      const isImage = contentType.startsWith('image/');
      await updateCharacterAdmin(id, { lastValidatedAt: new Date() });
      res.json({
        ok: okHttp && isImage && duplicateIds.length === 0,
        httpStatus: response.status,
        contentType,
        isImage,
        duplicateIds,
        reason: !okHttp
          ? `Server returned HTTP ${response.status}`
          : !isImage
            ? `Expected image/* content-type, got ${contentType || 'unknown'}`
            : duplicateIds.length > 0
              ? `Duplicate image URL already used by: ${duplicateIds.join(', ')}`
              : 'Image URL reachable and unique.',
      });
    } catch (fetchErr) {
      const msg = fetchErr instanceof Error ? fetchErr.message : 'Network error';
      res.json({ ok: false, status: 'error', reason: msg, duplicateIds });
    } finally {
      clearTimeout(timeout);
    }
  } catch (err) {
    sendRouteError(res, err, 'Image validation failed.');
  }
});

app.get('/api/admin/tmdb/search', requireAdmin, adminLimiter, async (req: AuthedRequest, res) => {
  const apiKey = process.env['TMDB_API_KEY']?.trim();
  if (!apiKey) {
    res.json({
      configured: false,
      results: [],
      error: 'TMDB_API_KEY is not configured in server environment secrets. No placeholder or generic actor photos will be substituted.',
    });
    return;
  }

  const query = String(req.query['q'] ?? '').trim();
  const mode = String(req.query['mode'] ?? 'movie').trim();
  if (!query) {
    res.json({ configured: true, results: [] });
    return;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    try {
      const endpoint =
        mode === 'person'
          ? `https://api.themoviedb.org/3/search/person?query=${encodeURIComponent(query)}&include_adult=false`
          : `https://api.themoviedb.org/3/search/movie?query=${encodeURIComponent(query)}&include_adult=false`;
      const sep = endpoint.includes('?') ? '&' : '?';
      const resp = await fetch(`${endpoint}${sep}api_key=${encodeURIComponent(apiKey)}`, {
        signal: controller.signal,
      });
      if (!resp.ok) {
        res.status(502).json({ configured: true, results: [], error: `TMDB returned HTTP ${resp.status}.` });
        return;
      }
      const data = (await resp.json()) as { results?: Array<Record<string, unknown>> };
      const mapped = (data.results ?? []).slice(0, 10).map((item) => ({
        id: Number(item.id),
        title: String(item.title ?? item.name ?? ''),
        releaseDate: String(item.release_date ?? ''),
        posterUrl: item.poster_path ? `https://image.tmdb.org/t/p/w500${String(item.poster_path)}` : null,
        profileUrl: null, // Generic actor headshots excluded from curation workflow
        backdropUrl: item.backdrop_path ? `https://image.tmdb.org/t/p/w780${String(item.backdrop_path)}` : null,
        attribution: 'This product uses the TMDB API but is not endorsed or certified by TMDB.',
      }));
      res.json({ configured: true, results: mapped });
    } finally {
      clearTimeout(timeout);
    }
  } catch (err) {
    sendRouteError(res, err, 'TMDB search failed.');
  }
});

// Server-side movie-specific image candidate lookup with cast credit matching (requires manual admin approval)
app.get('/api/admin/tmdb/candidates', requireAdmin, adminLimiter, async (req: AuthedRequest, res) => {
  const apiKey = process.env['TMDB_API_KEY']?.trim();
  if (!apiKey) {
    res.json({
      configured: false,
      movie: null,
      creditMatch: null,
      candidates: [],
      error: 'TMDB_API_KEY is not configured in server environment secrets. Add it server-side to fetch official TMDB movie posters and stills for manual review.',
    });
    return;
  }

  const movieTitle = String(req.query['movieTitle'] ?? '').trim();
  const movieYear = String(req.query['movieYear'] ?? '').trim();
  const actor = String(req.query['actor'] ?? '').trim();
  const characterName = String(req.query['characterName'] ?? '').trim();
  if (!movieTitle) {
    res.status(400).json({ configured: true, error: 'movieTitle is required.' });
    return;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const yearParam = /^\d{4}$/.test(movieYear) ? `&year=${encodeURIComponent(movieYear)}` : '';
      const searchUrl = `https://api.themoviedb.org/3/search/movie?query=${encodeURIComponent(movieTitle)}${yearParam}&include_adult=false&api_key=${encodeURIComponent(apiKey)}`;
      const searchResp = await fetch(searchUrl, { signal: controller.signal });
      if (!searchResp.ok) {
        res.status(502).json({ configured: true, error: `TMDB movie search returned HTTP ${searchResp.status}.` });
        return;
      }
      const searchJson = (await searchResp.json()) as { results?: Array<Record<string, unknown>> };
      const topMovie = searchJson.results?.[0];
      if (!topMovie) {
        res.json({
          configured: true,
          movie: null,
          creditMatch: null,
          candidates: [],
          error: `No TMDB movie match found for "${movieTitle}"${movieYear ? ` (${movieYear})` : ''}.`,
        });
        return;
      }

      const movieId = Number(topMovie.id);
      const [imagesResp, creditsResp] = await Promise.all([
        fetch(
          `https://api.themoviedb.org/3/movie/${movieId}/images?include_image_language=en,null&api_key=${encodeURIComponent(apiKey)}`,
          { signal: controller.signal },
        ),
        fetch(
          `https://api.themoviedb.org/3/movie/${movieId}/credits?api_key=${encodeURIComponent(apiKey)}`,
          { signal: controller.signal },
        ),
      ]);

      const imagesJson = imagesResp.ok
        ? ((await imagesResp.json()) as {
            posters?: Array<Record<string, unknown>>;
            backdrops?: Array<Record<string, unknown>>;
          })
        : { posters: [], backdrops: [] };
      const creditsJson = creditsResp.ok
        ? ((await creditsResp.json()) as { cast?: Array<Record<string, unknown>> })
        : { cast: [] };

      const actorNorm = actor.toLowerCase().split('/')[0]?.trim() ?? '';
      const charNorm = characterName.toLowerCase().replace(/\([^)]*\)/g, '').trim();
      const matchedCredit = (creditsJson.cast ?? []).find((member) => {
        const castName = String(member.name ?? '').toLowerCase();
        const castRole = String(member.character ?? '').toLowerCase();
        const actorOk = Boolean(actorNorm) && castName.includes(actorNorm);
        const charOk = Boolean(charNorm) && castRole.includes(charNorm);
        return actorOk || charOk;
      });

      const attribution = 'This product uses the TMDB API but is not endorsed or certified by TMDB.';
      const posters = (imagesJson.posters ?? []).slice(0, 12).map((p) => {
        const filePath = String(p.file_path ?? '');
        const w = Number(p.width ?? 0);
        const h = Number(p.height ?? 0);
        return {
          url: `https://image.tmdb.org/t/p/w500${filePath}`,
          previewUrl: `https://image.tmdb.org/t/p/w342${filePath}`,
          kind: 'movie_poster' as const,
          width: w,
          height: h,
          aspectRatio: h > 0 ? Number((w / h).toFixed(2)) : null,
          source: 'TMDB Movie Poster',
          attribution,
          requiresManualApproval: true,
        };
      });
      const backdrops = (imagesJson.backdrops ?? []).slice(0, 12).map((b) => {
        const filePath = String(b.file_path ?? '');
        const w = Number(b.width ?? 0);
        const h = Number(b.height ?? 0);
        return {
          url: `https://image.tmdb.org/t/p/w780${filePath}`,
          previewUrl: `https://image.tmdb.org/t/p/w500${filePath}`,
          kind: 'movie_still' as const,
          width: w,
          height: h,
          aspectRatio: h > 0 ? Number((w / h).toFixed(2)) : null,
          source: 'TMDB Movie Still / Backdrop',
          attribution,
          requiresManualApproval: true,
        };
      });

      res.json({
        configured: true,
        movie: {
          id: movieId,
          title: String(topMovie.title ?? movieTitle),
          releaseDate: String(topMovie.release_date ?? ''),
        },
        creditMatch: matchedCredit
          ? {
              tmdbPersonId: Number(matchedCredit.id),
              actorName: String(matchedCredit.name ?? ''),
              characterRole: String(matchedCredit.character ?? ''),
            }
          : null,
        candidates: [...backdrops, ...posters],
        attributionNote: attribution,
        verificationWarning:
          'API candidates are never auto-verified. Visually confirm exact character, actor, cinematic version, and movie appearance before approving.',
      });
    } finally {
      clearTimeout(timeout);
    }
  } catch (err) {
    sendRouteError(res, err, 'TMDB candidate lookup failed.');
  }
});

app.get('/api/characters', async (req, res) => {
  try {
    const all = await getAllCharacters();
    const search = String(req.query['q'] ?? '').trim().toLowerCase();
    const category = String(req.query['category'] ?? '').trim();
    const universe = String(req.query['universe'] ?? '').trim();
    const tier = String(req.query['tier'] ?? '').trim();
    const artwork = String(req.query['artwork'] ?? '').trim();
    const sort = String(req.query['sort'] ?? 'rank').trim();

    let filtered = all;
    if (search) {
      filtered = filtered.filter((c) => {
        const haystack = [
          c.name,
          c.realName,
          c.movieTitle,
          c.universe,
          c.actor,
          c.teamAffiliation,
          ...c.aliases,
          ...c.powers,
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(search);
      });
    }
    if (category && category !== 'ALL') {
      filtered = filtered.filter((c) => c.category === category);
    }
    if (universe && universe !== 'ALL') {
      filtered = filtered.filter((c) => c.universe === universe);
    }
    if (tier && tier !== 'ALL') {
      filtered = filtered.filter((c) => c.tier === tier);
    }
    if (artwork === 'verified' || artwork === 'awaiting_artwork') {
      filtered = filtered.filter((c) => c.verificationStatus === artwork);
    }

    const sorted = [...filtered];
    switch (sort) {
      case 'name':
        sorted.sort((a, b) => a.name.localeCompare(b.name));
        break;
      case 'movie':
        sorted.sort((a, b) => a.movieTitle.localeCompare(b.movieTitle));
        break;
      case 'tier': {
        const order = { S: 0, A: 1, B: 2, C: 3 };
        sorted.sort((a, b) => order[a.tier] - order[b.tier] || a.globalRank - b.globalRank);
        break;
      }
      case 'strength':
        sorted.sort((a, b) => b.strength - a.strength);
        break;
      case 'intelligence':
        sorted.sort((a, b) => b.intelligence - a.intelligence);
        break;
      case 'speed':
        sorted.sort((a, b) => b.speed - a.speed);
        break;
      case 'energyProjection':
        sorted.sort((a, b) => b.energyProjection - a.energyProjection);
        break;
      case 'combatSkills':
        sorted.sort((a, b) => b.combatSkills - a.combatSkills);
        break;
      default:
        sorted.sort((a, b) => a.globalRank - b.globalRank);
    }

    res.json({ characters: sorted, total: sorted.length });
  } catch (err) {
    sendRouteError(res, err, 'Failed to load character catalog.');
  }
});

// ==================== ROOM ROUTES ====================
const createRoomSchema = z.object({
  roomName: z.string().trim().min(2, 'Room name must be at least 2 characters.').max(64),
  maxPlayers: z.number().int().min(2).max(10).default(10),
  minPlayers: z.number().int().min(2).max(10).optional(),
  currencyCode: z.enum(['INR', 'USD', 'EUR', 'GBP', 'AED', 'CUSTOM']).default('INR'),
  currencySymbol: z.string().trim().min(1).max(6).optional(),
  displayUnit: z.enum(['regular', 'thousands', 'lakhs', 'crores', 'millions']).default('crores'),
  startingPurse: z.number().positive().max(1000000).default(50),
  characterSlots: z.number().int().min(1).max(20).default(7),
  startingBid: z.number().positive().max(100000).default(1),
  countdownSeconds: z.number().int().min(5).max(120).default(20),
  antiSnipeSeconds: z.number().int().min(0).max(20).default(5),
  warningSeconds: z.number().int().min(2).max(20).default(5),
  auctionSpeed: z.enum(['slow', 'normal', 'fast']).default('normal'),
  bidIncrements: z.array(z.number().positive().max(10000)).min(1).max(5).default([1, 2, 5, 10]),
  allowSpectators: z.boolean().default(true),
  hostGraceSeconds: z.number().int().min(10).max(300).default(30),
  unsoldRule: z.enum(['skip', 'reauction']).default('reauction'),
  budgetExhaustedPolicy: z
    .enum([
      'disable_keep_slots',
      'auto_allocate_unsold',
      'leave_empty',
      'end_participation',
      'final_allocation_round',
    ])
    .default('disable_keep_slots'),
  autoAllocateMaxCount: z.number().int().min(0).max(20).default(2),
  autoAllocatePrice: z.number().min(0).max(100000).default(0.5),
  autoAllocateTiers: z.array(z.enum(['S', 'A', 'B', 'C'])).default(['C', 'B']),
  allowAutoAllocateCombatants: z.boolean().default(true),
  minPurseThreshold: z.number().min(0).max(100000).default(0),
  hostHandoverPolicy: z
    .enum(['cohost_then_earliest', 'cohost_only', 'allow_return'])
    .default('cohost_then_earliest'),
  allowOriginalHostReturn: z.boolean().default(true),
  isPrivate: z.boolean().default(false),
  sharedDeviceMode: z.boolean().default(false),
  tradingEnabled: z.boolean().default(true),
  tradeExpirySeconds: z.number().int().min(30).max(900).default(180),
  removedPlayerPolicy: z.enum(['freeze_roster', 'release_to_pool']).default('freeze_roster'),
  selectedCategories: z.array(z.string()).default([]),
  selectedUniverses: z.array(z.string()).default([]),
  excludedCharacterIds: z.array(z.string()).default([]),
});

app.get('/api/rooms', optionalAuth, async (req: AuthedRequest, res) => {
  try {
    const includeHidden = String(req.query['includeHidden'] ?? '') === 'true';
    const rooms = await auctionEngine.listRoomsForUser(req.authUser?.id ?? null, {
      includeHidden,
      isAdmin: Boolean(req.authUser?.isAdmin),
    });
    res.json({ rooms });
  } catch (err) {
    sendRouteError(res, err, 'Failed to list auction rooms.');
  }
});

app.post('/api/rooms', requireUser, async (req: AuthedRequest, res) => {
  try {
    const body = createRoomSchema.parse(req.body);
    const meta = CURRENCY_META[body.currencyCode];
    const snapshot = await auctionEngine.createRoom(req.authUser!.id, req.authUser!.displayName, {
      ...body,
      currencySymbol: body.currencyCode === 'CUSTOM' ? body.currencySymbol || '¤' : meta.symbol,
    });
    res.status(201).json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Failed to create auction room.');
  }
});

app.get('/api/rooms/:idOrCode', optionalAuth, async (req: AuthedRequest, res) => {
  try {
    const room = await auctionEngine.resolveRoomRow(String(req.params['idOrCode']));
    if (!room) {
      res.status(404).json({ error: 'Room not found. Check the room code or invite link.' });
      return;
    }
    const snapshot = await auctionEngine.buildRoomState(room.id, req.authUser?.id ?? null);
    const isAuthorized = snapshot.mePlayerId !== null || snapshot.isHost || snapshot.isCoHost;
    if (room.isPrivate && !isAuthorized && room.status !== 'WAITING') {
      res.status(403).json({ error: 'This private room is restricted to its joined participants.' });
      return;
    }
    if (!room.allowSpectators && !isAuthorized && (room.status === 'LIVE' || room.status === 'PAUSED')) {
      res.status(403).json({ error: 'Spectators are disabled in this auction room.' });
      return;
    }
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Failed to fetch room state.');
  }
});

app.post('/api/rooms/:idOrCode/join', requireUser, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        displayName: z.string().trim().min(1).max(36).optional(),
      })
      .parse(req.body ?? {});
    const name = body.displayName || req.authUser!.displayName;
    const snapshot = await auctionEngine.joinRoom(
      String(req.params['idOrCode']),
      req.authUser!.id,
      name,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not join auction room.');
  }
});

app.post('/api/rooms/:idOrCode/shared-players', requireUser, async (req: AuthedRequest, res) => {
  try {
    const body = z.object({ displayName: z.string().trim().min(1).max(36) }).parse(req.body);
    const snapshot = await auctionEngine.addSharedModePlayer(
      String(req.params['idOrCode']),
      req.authUser!.id,
      body.displayName,
    );
    res.status(201).json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not add shared-device player.');
  }
});

app.post('/api/rooms/:idOrCode/co-host', requireUser, async (req: AuthedRequest, res) => {
  try {
    const body = z.object({ playerId: z.number().int().positive().nullable() }).parse(req.body);
    const snapshot = await auctionEngine.appointCoHost(
      String(req.params['idOrCode']),
      req.authUser!.id,
      body.playerId,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not update co-host.');
  }
});

app.post('/api/rooms/:idOrCode/transfer-host', requireUser, async (req: AuthedRequest, res) => {
  try {
    const body = z.object({ playerId: z.number().int().positive() }).parse(req.body);
    const snapshot = await auctionEngine.transferHost(
      String(req.params['idOrCode']),
      req.authUser!.id,
      body.playerId,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not transfer host controls.');
  }
});

app.post('/api/rooms/:idOrCode/claim-host', requireUser, async (req: AuthedRequest, res) => {
  try {
    const snapshot = await auctionEngine.claimHost(
      String(req.params['idOrCode']),
      req.authUser!.id,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not claim host controls.');
  }
});

app.post('/api/rooms/:idOrCode/reclaim-host', requireUser, async (req: AuthedRequest, res) => {
  try {
    const snapshot = await auctionEngine.reclaimHost(
      String(req.params['idOrCode']),
      req.authUser!.id,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not reclaim host controls.');
  }
});

app.post('/api/rooms/:idOrCode/ready', requireUser, async (req: AuthedRequest, res) => {
  try {
    const body = z.object({ ready: z.boolean().optional() }).parse(req.body ?? {});
    const snapshot = await auctionEngine.toggleReady(
      String(req.params['idOrCode']),
      req.authUser!.id,
      body.ready,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not update ready status.');
  }
});

app.delete('/api/rooms/:idOrCode/players/:playerId', requireUser, async (req: AuthedRequest, res) => {
  try {
    const playerId = Number(req.params['playerId']);
    if (!Number.isInteger(playerId) || playerId <= 0) {
      res.status(400).json({ error: 'Invalid player ID.' });
      return;
    }
    const body = z
      .object({
        reason: z.string().trim().max(140).optional(),
      })
      .parse(req.body ?? {});
    const snapshot = await auctionEngine.removePlayer(
      String(req.params['idOrCode']),
      req.authUser!.id,
      playerId,
      body.reason,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not remove player.');
  }
});

app.post('/api/rooms/:idOrCode/lock-lobby', requireUser, async (req: AuthedRequest, res) => {
  try {
    const body = z.object({ locked: z.boolean() }).parse(req.body);
    const snapshot = await auctionEngine.setLobbyLock(
      String(req.params['idOrCode']),
      req.authUser!.id,
      body.locked,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not update lobby lock.');
  }
});

app.post('/api/rooms/:idOrCode/start', requireUser, async (req: AuthedRequest, res) => {
  try {
    const snapshot = await auctionEngine.startAuction(
      String(req.params['idOrCode']),
      req.authUser!.id,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not start auction.');
  }
});

app.post('/api/rooms/:idOrCode/bid', requireUser, bidLimiter, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        amount: z.number().positive(),
        clientRequestId: z.string().max(80).optional(),
        onBehalfOfPlayerId: z.number().int().positive().optional(),
      })
      .parse(req.body);
    const result = await auctionEngine.placeBid(
      String(req.params['idOrCode']),
      req.authUser!.id,
      body.amount,
      {
        clientRequestId: body.clientRequestId,
        onBehalfOfPlayerId: body.onBehalfOfPlayerId,
      },
    );
    res.json(result);
  } catch (err) {
    sendRouteError(res, err, 'Bid rejected.');
  }
});

app.post('/api/rooms/:idOrCode/pass', requireUser, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        onBehalfOfPlayerId: z.number().int().positive().optional(),
      })
      .parse(req.body ?? {});
    const snapshot = await auctionEngine.passRound(
      String(req.params['idOrCode']),
      req.authUser!.id,
      body.onBehalfOfPlayerId,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not pass round.');
  }
});

app.post('/api/rooms/:idOrCode/pause', requireUser, async (req: AuthedRequest, res) => {
  try {
    const snapshot = await auctionEngine.pauseAuction(
      String(req.params['idOrCode']),
      req.authUser!.id,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not pause auction.');
  }
});

app.post('/api/rooms/:idOrCode/resume', requireUser, async (req: AuthedRequest, res) => {
  try {
    const snapshot = await auctionEngine.resumeAuction(
      String(req.params['idOrCode']),
      req.authUser!.id,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not resume auction.');
  }
});

app.post('/api/rooms/:idOrCode/skip', requireUser, async (req: AuthedRequest, res) => {
  try {
    const snapshot = await auctionEngine.skipCurrentRound(
      String(req.params['idOrCode']),
      req.authUser!.id,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not skip character.');
  }
});

app.post('/api/rooms/:idOrCode/reauction', requireUser, async (req: AuthedRequest, res) => {
  try {
    const body = z.object({ characterId: z.string().min(1) }).parse(req.body);
    const snapshot = await auctionEngine.requeueUnsoldCharacter(
      String(req.params['idOrCode']),
      req.authUser!.id,
      body.characterId,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not queue re-auction.');
  }
});

app.patch('/api/rooms/:idOrCode/settings', requireUser, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        countdownSeconds: z.number().int().min(5).max(120).optional(),
        antiSnipeSeconds: z.number().int().min(0).max(20).optional(),
        warningSeconds: z.number().int().min(2).max(20).optional(),
        auctionSpeed: z.enum(['slow', 'normal', 'fast']).optional(),
        bidIncrements: z.array(z.number().positive().max(10000)).min(1).max(5).optional(),
        allowSpectators: z.boolean().optional(),
        hostGraceSeconds: z.number().int().min(10).max(300).optional(),
        tradingEnabled: z.boolean().optional(),
        tradeExpirySeconds: z.number().int().min(30).max(900).optional(),
        removedPlayerPolicy: z.enum(['freeze_roster', 'release_to_pool']).optional(),
      })
      .parse(req.body ?? {});
    const snapshot = await auctionEngine.updateRoomSettings(
      String(req.params['idOrCode']),
      req.authUser!.id,
      body,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not update auction settings.');
  }
});

// ==================== TRADING ROUTES ====================
app.post('/api/rooms/:idOrCode/trades', requireUser, tradeLimiter, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        recipientPlayerId: z.number().int().positive(),
        offeredCharacterIds: z.array(z.string().min(1)).max(20).default([]),
        requestedCharacterIds: z.array(z.string().min(1)).max(20).default([]),
        offeredCurrency: z.number().min(0).max(1000000).default(0),
        requestedCurrency: z.number().min(0).max(1000000).default(0),
        message: z.string().trim().max(180).optional(),
        onBehalfOfPlayerId: z.number().int().positive().optional(),
      })
      .parse(req.body ?? {});
    const snapshot = await auctionEngine.proposeTrade(
      String(req.params['idOrCode']),
      req.authUser!.id,
      body,
    );
    res.status(201).json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not propose trade.');
  }
});

app.post('/api/rooms/:idOrCode/trades/:tradeId/respond', requireUser, tradeLimiter, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        action: z.enum(['accept', 'reject', 'cancel', 'counter']),
        onBehalfOfPlayerId: z.number().int().positive().optional(),
        counterOffer: z
          .object({
            offeredCharacterIds: z.array(z.string().min(1)).max(20).default([]),
            requestedCharacterIds: z.array(z.string().min(1)).max(20).default([]),
            offeredCurrency: z.number().min(0).max(1000000).default(0),
            requestedCurrency: z.number().min(0).max(1000000).default(0),
            message: z.string().trim().max(180).optional(),
            onBehalfOfPlayerId: z.number().int().positive().optional(),
          })
          .optional(),
      })
      .parse(req.body ?? {});
    const snapshot = await auctionEngine.respondToTrade(
      String(req.params['idOrCode']),
      req.authUser!.id,
      String(req.params['tradeId']),
      body.action,
      body.counterOffer,
      body.onBehalfOfPlayerId,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not respond to trade offer.');
  }
});

app.post('/api/rooms/:idOrCode/timer', requireUser, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        deltaSeconds: z.number().min(-60).max(120).optional(),
        setSeconds: z.number().min(3).max(180).optional(),
      })
      .refine((v) => v.deltaSeconds !== undefined || v.setSeconds !== undefined, {
        message: 'Provide deltaSeconds or setSeconds.',
      })
      .parse(req.body ?? {});
    const snapshot = await auctionEngine.adjustRoundTimer(
      String(req.params['idOrCode']),
      req.authUser!.id,
      body,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not adjust round timer.');
  }
});

app.post('/api/rooms/:idOrCode/end', requireUser, async (req: AuthedRequest, res) => {
  try {
    const snapshot = await auctionEngine.endAuction(
      String(req.params['idOrCode']),
      req.authUser!.id,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not end auction.');
  }
});

app.post('/api/rooms/:idOrCode/archive', requireUser, async (req: AuthedRequest, res) => {
  try {
    const snapshot = await auctionEngine.archiveRoom(
      String(req.params['idOrCode']),
      req.authUser!.id,
    );
    res.json(snapshot);
  } catch (err) {
    sendRouteError(res, err, 'Could not archive room.');
  }
});

app.post('/api/rooms/:idOrCode/hide', requireUser, async (req: AuthedRequest, res) => {
  try {
    const result = await auctionEngine.hideRoomForUser(
      String(req.params['idOrCode']),
      req.authUser!.id,
    );
    res.json(result);
  } catch (err) {
    sendRouteError(res, err, 'Could not remove room from your list.');
  }
});

app.delete('/api/rooms/:idOrCode/hide', requireUser, async (req: AuthedRequest, res) => {
  try {
    const result = await auctionEngine.unhideRoomForUser(
      String(req.params['idOrCode']),
      req.authUser!.id,
    );
    res.json(result);
  } catch (err) {
    sendRouteError(res, err, 'Could not restore room to your list.');
  }
});

app.delete('/api/rooms/:idOrCode', requireUser, async (req: AuthedRequest, res) => {
  try {
    const result = await auctionEngine.deleteRoom(
      String(req.params['idOrCode']),
      req.authUser!.id,
      Boolean(req.authUser!.isAdmin),
    );
    res.json(result);
  } catch (err) {
    sendRouteError(res, err, 'Could not delete room.');
  }
});

const characterReportSchema = z.object({
  roomId: z.string().max(120).optional().nullable(),
  category: z.enum(['rating', 'power_fact', 'movie_version', 'weakness', 'other']).default('rating'),
  details: z.string().trim().min(10, 'Please describe the issue in at least 10 characters.').max(1200),
});

app.post('/api/characters/:id/report', optionalAuth, reportLimiter, async (req: AuthedRequest, res) => {
  try {
    const body = characterReportSchema.parse(req.body);
    const saved = await auctionEngine.submitCharacterReport({
      characterId: String(req.params['id']),
      roomId: body.roomId ?? null,
      reporterUserId: req.authUser?.id ?? null,
      reporterName: req.authUser?.displayName ?? 'Guest Player',
      category: body.category,
      details: body.details,
    });
    res.status(201).json({ ok: true, reportId: saved.id, status: saved.status });
  } catch (err) {
    sendRouteError(res, err, 'Could not submit character feedback report.');
  }
});

app.get('/api/admin/character-reports', requireAdmin, adminLimiter, async (_req: AuthedRequest, res) => {
  try {
    const reports = await auctionEngine.listCharacterReports();
    res.json({ reports });
  } catch (err) {
    sendRouteError(res, err, 'Could not load character feedback reports.');
  }
});

app.get('/api/rooms/:idOrCode/results', optionalAuth, async (req: AuthedRequest, res) => {
  try {
    const room = await auctionEngine.resolveRoomRow(String(req.params['idOrCode']));
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    if (room.isPrivate) {
      const snapshot = await auctionEngine.buildRoomState(room.id, req.authUser?.id ?? null);
      const isAuthorized = snapshot.mePlayerId !== null || snapshot.isHost || snapshot.isCoHost;
      if (!isAuthorized) {
        res.status(403).json({ error: 'Results for this private room are restricted to its participants.' });
        return;
      }
    }
    const results = await auctionEngine.getResults(room.id);
    res.json(results);
  } catch (err) {
    sendRouteError(res, err, 'Could not load championship results.');
  }
});

// ==================== SOCKET.IO REAL-TIME ENGINE ====================
if (io) {
  io.on('connection', (socket) => {
    const joinedRooms = new Map<string, number | null>();

  socket.on('room:subscribe', async (payload: { roomId?: string; token?: string | null }, cb?: (res: unknown) => void) => {
    try {
      const roomKey = String(payload?.roomId ?? '').trim();
      if (!roomKey) return;
      const room = await auctionEngine.resolveRoomRow(roomKey);
      if (!room) {
        cb?.({ ok: false, error: 'Room not found.' });
        return;
      }

      const authUser = payload?.token
        ? await resolveUserFromToken(payload.token)
        : await resolveUserFromCookieHeader(socket.handshake.headers.cookie);
      const snapshot = await auctionEngine.buildRoomState(room.id, authUser?.id ?? null);
      const isAuthorized = snapshot.mePlayerId !== null || snapshot.isHost || snapshot.isCoHost;

      if (room.isPrivate && !isAuthorized && room.status !== 'WAITING') {
        cb?.({ ok: false, error: 'Unauthorized for private room.' });
        return;
      }
      if (!room.allowSpectators && !isAuthorized && (room.status === 'LIVE' || room.status === 'PAUSED')) {
        cb?.({ ok: false, error: 'Spectators are disabled in this auction room.' });
        return;
      }

      socket.join(`room:${room.id}`);
      joinedRooms.set(room.id, authUser?.id ?? null);

      if (authUser && snapshot.mePlayerId !== null) {
        await auctionEngine.setPlayerConnection(room.id, authUser.id, 'online');
      }

      cb?.({ ok: true, state: snapshot });
      socket.emit('room:state', snapshot);
    } catch (err) {
      console.error('Socket room:subscribe error:', err);
      cb?.({ ok: false, error: 'Failed to join room channel.' });
    }
  });

  socket.on('room:unsubscribe', (payload: { roomId?: string }) => {
    const roomId = String(payload?.roomId ?? '').trim();
    if (!roomId) return;
    socket.leave(`room:${roomId}`);
    joinedRooms.delete(roomId);
  });

  socket.on('room:leave', (payload: { roomId?: string }) => {
    const roomId = String(payload?.roomId ?? '').trim();
    if (!roomId) return;
    socket.leave(`room:${roomId}`);
    joinedRooms.delete(roomId);
  });

  socket.on(
    'auction:bid',
    async (
      payload: { roomId: string; token?: string | null; amount: number; clientRequestId?: string; onBehalfOfPlayerId?: number },
      cb?: (res: unknown) => void,
    ) => {
      try {
        const user = payload?.token
          ? await resolveUserFromToken(payload.token)
          : await resolveUserFromCookieHeader(socket.handshake.headers.cookie);
        if (!user) {
          cb?.({ ok: false, error: 'Please sign in to place bids.' });
          return;
        }
        if (!checkRateLimit(`sock_bid:u:${user.id}`, 60, 10_000)) {
          cb?.({ ok: false, error: 'Too many bids in a short time. Please wait a moment.' });
          return;
        }
        const result = await auctionEngine.placeBid(payload.roomId, user.id, Number(payload.amount), {
          clientRequestId: payload.clientRequestId,
          onBehalfOfPlayerId: payload.onBehalfOfPlayerId,
        });
        cb?.(result);
      } catch (err) {
        const message = err instanceof AuctionError ? err.message : 'Bid rejected. Please try again.';
        if (!(err instanceof AuctionError)) {
          console.error('Socket auction:bid internal error:', err instanceof Error ? err.message : 'unknown');
        }
        cb?.({ ok: false, error: message });
      }
    },
  );

  socket.on('disconnect', () => {
    for (const [roomId, userId] of joinedRooms.entries()) {
      if (userId !== null) {
        void auctionEngine.setPlayerConnection(roomId, userId, 'offline').catch(() => {});
      }
    }
    joinedRooms.clear();
  });
});
}

// ==================== API 404 & ERROR HANDLING ====================
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Malformed JSON request body.' });
    return;
  }
  if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.too.large') {
    res.status(413).json({ error: 'Request payload is too large.' });
    return;
  }
  console.error('Unhandled API error:', err instanceof Error ? err.message : 'unknown error');
  res.status(500).json({ error: 'An unexpected server error occurred.' });
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason instanceof Error ? reason.message : String(reason));
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err.message);
});

// ==================== INVITE PATH REDIRECTS ====================
app.get(['/room/:code', '/rooms/:code'], (req, res) => {
  const raw = String(req.params['code'] ?? '').trim().toUpperCase();
  if (!raw || !/^[A-Z0-9-]{2,64}$/.test(raw)) {
    res.redirect(302, '/');
    return;
  }
  res.redirect(302, `/?room=${encodeURIComponent(raw)}`);
});

// ==================== VITE / STATIC / API-ONLY SERVING ====================
let shuttingDown = false;
function registerGracefulShutdown() {
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[server] Received ${signal}. Starting graceful shutdown...`);
    const forceTimer = setTimeout(() => {
      console.error('[server] Forced shutdown after 10s timeout.');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    auctionEngine.shutdownTimers();

    const finish = () => {
      void pool
        .end()
        .catch((err) => {
          console.error('[server] Error closing PostgreSQL pool:', err instanceof Error ? err.message : err);
        })
        .finally(() => {
          clearTimeout(forceTimer);
          console.log('[server] Graceful shutdown complete.');
          process.exit(0);
        });
    };

    if (io) {
      io.close(() => {
        server.close(finish);
      });
    } else {
      server.close(finish);
    }
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

async function startServer() {
  validateSessionSecret();
  if (isProduction && getAllowedOrigins().size === 0) {
    console.warn(
      '[cors] ALLOWED_ORIGINS / PUBLIC_APP_URL is not configured. Cross-origin requests from a separate Vercel domain will be rejected until ALLOWED_ORIGINS is set.',
    );
  }

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    if (fs.existsSync(indexHtmlPath)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(indexHtmlPath);
      });
    } else {
      // Backend-only deployment mode (e.g. Railway while Vercel serves the SPA)
      app.get('/', (_req, res) => {
        res.json({
          service: 'Campus Play — Marvel Auction API',
          status: 'ok',
          realtime: 'socketio',
          health: '/api/health',
        });
      });
      app.use((_req, res) => {
        res.status(404).json({ error: 'Endpoint not found on API server.' });
      });
    }
  }

  registerGracefulShutdown();

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Campus Play — Marvel Auction running on http://0.0.0.0:${PORT}`);
    // Non-blocking recovery of live room timers after server is ready
    setTimeout(() => {
      void auctionEngine.recoverActiveRooms();
    }, 2500);
  });
}

if (!isServerless) {
  startServer().catch((err) => {
    console.error('[server] Fatal startup error:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

export default app;
