# Security Summary

This walkthrough documents the production-readiness audit, database accuracy fixes, room-invite hardening, and verification checks performed for **Campus Play — Marvel Auction**. All historical records were preserved intact (`characters: 167`, `rooms: 50`, `room_players: 100`, `auction_rounds: 1171`, `bids: 81`, `purchases: 39`, `trades: 7`, `users: 117`). No image or artwork assets were downloaded, replaced, or altered.

## Key Safeguards Verified & Hardened
- **Authentication & session protection:** Production startup validates that `SESSION_SECRET` is present and not a weak placeholder. Session cookies use `HttpOnly`, `Secure`, `SameSite=None`, and `Partitioned` attributes over HTTPS. Unauthenticated requests to `/api/admin/characters`, `/api/rooms` (POST), and `/api/admin/artwork/upload` return `401`.
- **Cross-origin & request-origin enforcement:** Explicit CORS allowlist rejects disallowed origins (`403`) rather than allowing wildcards. Cookie-authenticated state-changing requests reject mismatched `Origin` headers (`403`).
- **Request-size scoping (`server.ts`):** Scoped the global `1mb` JSON parser to skip `/api/admin/artwork/upload` so the route's dedicated authenticated `8mb` parser can execute safely without letting unrelated endpoints accept oversized payloads.
- **Transactional auction integrity (`src/server/auctionEngine.ts`):**
  - `archiveRoom` is now wrapped in a locked database transaction (`SELECT ... FOR UPDATE`), closing a race window between concurrent room archive and auction start actions.
  - `placeBid`, `finalizeActiveRound`, and `endAuction` enforce row-level locks, idempotency keys, purse/slot checks, and unique purchase constraints to prevent duplicate sales, double deductions, or double finalization.
- **Room invitation & real-time reliability (`src/lib/invite.ts`, `src/views/LobbyView.tsx`, `src/App.tsx`):**
  - Hardened room code extraction to handle trailing hyphens/punctuation and bare `room=CODE` tokens in pasted WhatsApp/SMS messages.
  - Added clipboard fallback and error feedback in `LobbyView` for restricted browsers/WebViews.
  - Added acknowledgment callbacks on `room:subscribe` in `App.tsx` so failed channel subscriptions display an error toast instead of failing silently.
- **External URL protection & secrets hygiene:** Admin URL validation blocks private/internal network targets before fetching. No hardcoded preview URLs, Cloud Run URLs, or secrets exist in frontend or backend source files.
- **Dependency check (`bun audit`):** Zero high or critical runtime vulnerabilities. One moderate advisory exists inside nested `drizzle-kit` tooling (`esbuild@0.18.20`, CLI/dev-only; root `esbuild` is `0.25.12` and Vite uses `0.28.2`).

## Database & Movie-Accuracy Updates (Zero Image Changes)
- Applied targeted atomic SQL updates across **30 enabled characters** (29 movie-accuracy / TV-bleed / comic-bleed / attribution / label fixes + `mcu-hulk.energy_projection` adjusted from `42` to `18` + `mcu-loki.team_affiliation` corrected to `Asgard` + `sony-knull` clarified as voice/mocap cameo with no direct on-screen physical combat).
- Synced matching changes into `src/data/charactersSeed.ts`, `src/data/charactersExpansion.ts`, and `src/data/charactersExpansionPhase2.ts`.
- Preserved all 167 character IDs, `global_rank` values, `base_price` (`1.00`), disabled records (`5` total, including `mcu-happy-hogan` referenced by a historical purchase in paused room `C33EW8`), and all image fields.

---

## PoC Verification

All checks below were executed against the running local server (`http://127.0.0.1:3000`) and live Cloud SQL PostgreSQL database without modifying or deleting any historical rooms, users, bids, purchases, trades, or rounds.

### Build & Type Checks
- `compile_applet` (production Vite build): **PASS** (`Build succeeded`)
- `lint_applet` (`tsc --noEmit`): **PASS** (0 errors)
- `npm run build:server` (Railway ESM bundle): **PASS** (`dist-server/index.mjs`, `515.4kb`)

### Automated Invite, API, Security & Socket.IO Checks
- **Invite extraction (14 edge cases + 4 location cases):** **PASS** (bare codes, lowercase, whitespace, quotes, trailing punctuation/hyphens, WhatsApp text with bare `room=CODE`, `/room/CODE`, `/rooms/CODE`, UUIDs, missing protocol).
- **Seed count check:** `163` seed entries (`162` enabled + `1` disabled `mcu-white-vision`). Live DB has `167` total (`162` enabled + `5` disabled); the 4 additional disabled Supporting characters remain only in PostgreSQL to protect historical foreign keys.
- `GET /api/health`: **PASS** (`200`, `{"status":"ok","db":"connected","mode":"persistent","realtimeTransport":"socketio"}`)
- `GET /api/characters`: **PASS** (`200`, `162` enabled characters; verified updated profiles for Hulk, Loki, Black Bolt, Scarlet Witch, Captain Marvel, Cyclops, Kraven, Punisher 2004, Knull, and Sam Wilson)
- `GET /api/characters/report`: **PASS** (`200`, `totalCharacters: 167`, `enabledCharacters: 162`, `disabledCharacters: 5`)
- `GET /room/ABC123` and `GET /rooms/abc123`: **PASS** (`302` → `/?room=ABC123`)
- `GET /api/rooms/NONEXISTENT99`: **PASS** (`404`)
- `GET /api/rooms/C33EW8` (public `PAUSED` room with spectators enabled): **PASS** (`200`)
- `GET /api/admin/characters` (unauthenticated): **PASS** (`401`)
- `POST /api/rooms` (unauthenticated): **PASS** (`401`)
- `OPTIONS /api/rooms` with `Origin: https://evil.example`: **PASS** (`403`)
- `POST /api/auth/logout` with `Origin: https://evil.example` and cookie: **PASS** (`403`)
- `POST /api/admin/artwork/upload` with `1.5MB` payload (unauthenticated): **PASS** (`401`, confirming the global `1mb` parser is skipped for that route rather than returning `413`)
- **Socket.IO live check (`transport=websocket`):** **PASS** (connected cleanly, `room:subscribe` for `NONEXISTENT99` returned `{"ok":false,"error":"Room not found."}`, public room `C33EW8` subscribed cleanly with `status=PAUSED, players=2`, disconnected cleanly).

### Live Database Integrity Post-Audit
- `characters`: `167` total (`162` enabled, `5` disabled) — unchanged from baseline.
- `rooms`: `50`, `room_players`: `100`, `auction_rounds`: `1171`, `bids`: `81`, `purchases`: `39`, `trades`: `7`, `users`: `117` — unchanged from baseline.
- Verified persisted values for `mcu-hulk` (`energy_projection = 18`), `mcu-loki` (`team_affiliation = 'Asgard'`), and `sony-knull` (voice/mocap no-direct-combat note).

### Items Not Tested / Blocked by Environment
- **Visual/device browser QA** (iPhone Safari, Android Chrome, 320px–1920px rendered screenshots, copy-paste from physical WhatsApp/SMS apps): **NOT TESTED** (no headless browser binary in container).
- **Two-account live Google OAuth sign-in & full multi-user live auction/trade write cycle:** **NOT TESTED** (requires real interactive Google accounts and must not mutate historical rooms).
- **Live Vercel + Railway production deployment verification:** **BLOCKED** (missing deployment platform access and production environment secrets such as `SESSION_SECRET`, `RAILWAY_VOLUME_MOUNT_PATH`/`UPLOAD_DIR`, and `TMDB_API_KEY`).
