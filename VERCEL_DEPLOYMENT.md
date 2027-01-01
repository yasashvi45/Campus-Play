# Campus Play — Marvel Auction: Vercel + Railway Deployment Guide

Production architecture:
- **Vercel:** React + Vite frontend SPA (`dist/`), invite link redirects (`/room/:code`, `/rooms/:code` → `/?room=:code`), security headers, static asset caching.
- **Railway:** Persistent Node.js + Express + Socket.IO backend (`dist-server/index.mjs`), live bidding, countdown/advance/host-grace timers, presence, graceful shutdown.
- **PostgreSQL:** Existing Google Cloud SQL PostgreSQL database with Drizzle ORM (schema and records preserved).
- **Authentication:** Existing Firebase Google Sign-In + persistent signed HttpOnly guest sessions.

---

## A. GitHub Repository

1. Push the repository to GitHub (ensure `.env*` files are ignored — `.gitignore` already excludes them and keeps `.env.example`).
2. Confirm `railway.json` and `vercel.json` are committed at the repository root.
3. Confirm no external AI API keys are required — character and matchup analysis runs 100% locally via the Marvel Movie Intelligence Engine.

---

## B. Railway (Persistent Express + Socket.IO Backend)

1. Go to **Railway Dashboard → New Project → Deploy from GitHub repo**.
2. Select this repository.
3. Settings (auto-read from `railway.json`):
   - **Root Directory:** `/` (repository root)
   - **Build Command:** `npm run build:server`
   - **Start Command:** `npm run start:prod`
   - **Health Check Path:** `/api/health`
   - **Health Check Timeout:** `120`
   - **Restart Policy:** `ON_FAILURE` (max retries `5`)
4. **Environment Variables on Railway:**
   - `NODE_ENV=production`
   - `SESSION_SECRET=<generate with: openssl rand -base64 48>` (**mandatory**, min 32 high-entropy chars — Railway refuses to boot if missing or weak)
   - `PUBLIC_APP_URL=https://<your-vercel-domain>` (no trailing slash)
   - `ALLOWED_ORIGINS=https://<your-vercel-domain>` (comma-separated if adding custom domain, **never `*`**)
   - `DATABASE_URL=postgresql://<USER>:<URL_ENCODED_PASSWORD>@<HOST>:5432/<DB_NAME>?sslmode=require`
   - `DB_SSL=true`
   - `DB_POOL_MAX=10`
   - `FIREBASE_PROJECT_ID=<your-firebase-project-id>`
   - `FIREBASE_CLIENT_EMAIL=<optional service account email>`
   - `FIREBASE_PRIVATE_KEY=<optional service account private key with \n escapes>`
   - `ADMIN_EMAILS=<comma-separated verified Google admin emails>`
   - `TMDB_API_KEY=<optional server-side TMDB v3 API key>`
   *(Note: Railway injects `PORT` automatically; the server listens on `0.0.0.0:$PORT`.)*
5. In **Railway → Service → Settings → Networking**, click **Generate Domain** (e.g. `https://campus-play-production.up.railway.app`) — or attach your custom API domain.
6. Verify deployment by opening `https://<railway-domain>/api/health` → expect HTTP `200` with `"mode": "persistent"`, `"realtimeTransport": "socketio"`, `"db": "connected"`, and `"allowedOriginsConfigured": 1+`.

---

## C. Vercel (React + Vite Frontend)

1. Go to **Vercel Dashboard → Add New → Project** and import the same GitHub repository.
2. Settings (auto-read from `vercel.json`):
   - **Framework Preset:** Vite
   - **Root Directory:** `/` (repository root)
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. **Environment Variables on Vercel (Production):**
   - `VITE_PUBLIC_APP_URL=https://<your-vercel-domain>` (no trailing slash — **used for all copied invite links**)
   - `VITE_API_BASE_URL=https://<your-railway-domain>` (no trailing slash)
   - `VITE_SOCKET_URL=https://<your-railway-domain>` (no trailing slash)
   - `VITE_FIREBASE_API_KEY=<firebase web api key>`
   - `VITE_FIREBASE_AUTH_DOMAIN=<project>.firebaseapp.com`
   - `VITE_FIREBASE_PROJECT_ID=<project id>`
   - `VITE_FIREBASE_STORAGE_BUCKET=<project>.firebasestorage.app`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID=<sender id>`
   - `VITE_FIREBASE_APP_ID=<web app id>`
   - `VITE_FIREBASE_MEASUREMENT_ID=<optional>`
4. **Preview deployment safety:** Do **not** point Vercel Preview environment variables at your production Railway backend if you want preview PRs isolated from live auction rooms.
5. Deploy. After adding a custom domain under **Vercel → Settings → Domains**, update:
   - `VITE_PUBLIC_APP_URL` on Vercel (then redeploy)
   - `PUBLIC_APP_URL` and `ALLOWED_ORIGINS` on Railway (comma-separated to keep both domains working if desired)

---

## D. Firebase (Google Sign-In)

1. Open **Firebase Console → Authentication → Sign-in method** and ensure **Google** is enabled.
2. Open **Firebase Console → Authentication → Settings → Authorized domains** and add:
   - Your Vercel production domain (e.g. `campusplay.vercel.app`)
   - Your custom domain (if configured)
3. Verify the OAuth popup signs in cleanly and returns users directly to `/?room=ROOMCODE`.

---

## E. PostgreSQL (Google Cloud SQL)

1. Preserve your existing database, schema, users, rooms, auction history, and 167 character records.
2. Enable **Public IP** with **SSL required** (or configure Cloud SQL Auth Proxy / PgBouncer pooler) so Railway can connect securely over TLS.
3. Restrict authorized networks or enforce SSL client certificates, and use a dedicated least-privilege application user (never `postgres` superuser).
4. Set `DATABASE_URL` with `?sslmode=require` and `DB_POOL_MAX=10` on Railway (well under Cloud SQL connection limits).
5. Confirm `DB_SSL=true` and `DB_SSL_REJECT_UNAUTHORIZED=true` (set `false` only if using a self-signed certificate endpoint).

---

## F. Post-Deploy Verification Checklist

1. `GET https://<railway-domain>/api/health` returns `200`, `"mode": "persistent"`, `"realtimeTransport": "socketio"`, `"db": "connected"`.
2. `GET https://<railway-domain>/` returns clean `200` JSON (`service: "Campus Play — Marvel Auction API"`), never an HTML error.
3. `GET https://<vercel-domain>/room/testcode` redirects `302` → `https://<vercel-domain>/?room=testcode`.
4. Open an invite link in two independent browsers signed in with two different Gmail accounts → both return to the exact room and can bid simultaneously with instant Socket.IO updates.
5. Refresh the browser during a live auction → player identity, wallet, roster, and live countdown restore cleanly.
6. Confirm guest cookie persists across a Railway redeploy (requires persistent `SESSION_SECRET`).
7. Confirm cross-origin preflight from an unlisted origin returns `403` and never sends `Access-Control-Allow-Origin: *`.
