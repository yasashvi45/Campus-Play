# Security Summary

**Reviewed Files**: `server.ts`, `src/server/auth.ts`, `src/server/auctionEngine.ts`, `src/db/index.ts`, `src/shared/scoring.ts`, `.env.example`, `package.json`
**Issues Resolved**: 7

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Concurrent Bid Serialization | `src/server/auctionEngine.ts` | 1514–1730 | Simultaneous equal bids on the same round could read a stale joined round snapshot under concurrent transactions and both succeed (verified live: two equal 3.00 bids accepted 9.7ms apart). | High | Fixed | Acquired the room lock first before querying and locking the active round directly, and added a conditional `UPDATE` guard enforcing strict bid progression. Verified with 3-way simultaneous equal bids (1 accepted, 2 rejected). |
| WebSocket Origin Validation | `server.ts` | 44–76 | Socket.IO reflected any request origin with credentials enabled. | Medium | Fixed | Added `allowRequest` same-host origin checking so cross-origin browser WebSocket connections are rejected while same-origin and token clients continue normally. |
| Admin Artwork Verification Bypass | `server.ts` | 331–346 | Updating a character to `verified` without sending `manualChecks` skipped the 4-point confirmation check. | Medium | Fixed | Required `manualChecks` with all four flags set to `true` whenever transitioning a character to `verified`. |
| Re-Ending Completed / Archived Rooms | `src/server/auctionEngine.ts` | 2305–2342 | Calling `/api/rooms/:id/end` on an already completed or archived room reset status to `COMPLETED` and duplicated completion events. | Medium | Fixed | Locked the room row inside a transaction and returned `409` if status is already `COMPLETED` or `ARCHIVED`. |
| Logout Cross-Site Protection | `server.ts` | 145–153 | Cookie-authenticated `POST /api/auth/logout` cleared the session cookie without checking same-origin request headers. | Low | Fixed | Exported and enforced `isSafeCookieMutation` on cookie-based logout requests (cross-origin attempt blocked with `403`). |
| Trade Counter-Offer Overlap | `src/server/auctionEngine.ts` | 3245–3250 | Counter-offers lacked the overlap check preventing the same character on both sides of the swap. | Low | Fixed | Added the overlap check matching `proposeTrade` (returns `400`). |
| Error Handling & Security Headers | `server.ts` | 35–42, 1373–1420 | Unknown `/api/*` routes fell back to HTML, malformed JSON triggered default error output, Socket.IO bid errors forwarded raw unexpected messages, and standard browser security headers were unset. | Low | Fixed | Added `nosniff`, `Referrer-Policy`, `Permissions-Policy`, disabled `x-powered-by`, added `/api/health`, JSON `404` for unknown `/api/*`, malformed JSON `400` handler, safe Socket.IO error messages, and process rejection/exception logging. |
| Persistent Signing Secret | `.env.example` / Runtime Env | 20 | `SESSION_SECRET` is not set in runtime secrets, so guest session cookies signed with the ephemeral fallback invalidate on server restart (verified `401` after restart). | High | Needs Follow-Up | Configure a persistent `SESSION_SECRET` in environment secrets before production launch. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Admin & Artwork Secrets | `server.ts`, `src/server/auth.ts` | `TMDB_API_KEY` stays server-only; admin routes strictly require a verified Google account in the admin allowlist (`401`/`403` confirmed). |
| Database Queries | `src/server/auctionEngine.ts`, `src/server/characters.ts` | Uses Drizzle ORM and parameterized SQL queries throughout; SQL-like display names stored safely as plain text. |
| Outbound URL Safety | `server.ts` | `assertSafePublicUrl` restricts protocols, rejects embedded credentials, resolves DNS, blocks private/loopback networks, and disables automatic redirects. |
| Session Cookies & CSRF | `src/server/auth.ts` | Uses `HttpOnly` cookies (`SameSite=None; Secure; Partitioned` over HTTPS) and validates same-origin headers or `X-Requested-With: CampusPlay` on mutations. |
| Rate Limiting | `server.ts` | Enforces per-user/IP limits on auth (`25/60s`), REST & WebSocket bids (`60/10s`), trades (`25/10s`), and admin routes (`60/60s`). |
| Risky DOM / Code Sinks | Client & Server | Static scan found zero `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `eval`, `new Function`, `sql.raw`, or `execSync` calls. |
| Dependency Audit | `bun.lock` | `bun audit` found 1 moderate dev-only transitive advisory (`drizzle-kit > esbuild@0.18.20` dev server); production runtime does not expose the esbuild server. |

## PoC Verification

### Concurrent Equal Bid Serialization
#### Summary
| Field | Value |
|---|---|
| Issue Type | Concurrent Bid Race Condition |
| Impact | High |
| Affected File | `src/server/auctionEngine.ts:1514-1730` |
| Test Scenario | Three simultaneous equal Socket.IO bids (`3.00`) from Alice, Bob, and Charlie on the same active round. |

#### How It Was Fixed
Locked the room row first inside the transaction, then read and locked the active round directly in a fresh statement snapshot, and guarded the round update with a strict SQL condition requiring either the first bid or a strictly higher bid from a different bidder.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Three equal bids arrive simultaneously at `auctionEngine.placeBid` | All three wait on `SELECT ... FROM rooms WHERE id = ... FOR UPDATE` |
| 2 | First transaction acquires lock, updates round to `3.00`, inserts bid, commits | 1 accepted (`QA_Charlie3`) |
| 3 | Second and third transactions acquire lock, read fresh committed `current_bid = 3.00` | Both rejected with `Bid must be higher than ₹3 Cr.` |

#### Conclusion
**Fix Verified** - Concurrent equal bids are strictly serialized and duplicate equal high bids can no longer be accepted.

### Cross-Origin WebSocket & Logout Protection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Origin Request / WebSocket Check |
| Impact | Medium |
| Affected File | `server.ts:44-76, 145-153` |
| Test Scenario | WebSocket handshake and cookie-authenticated `POST /api/auth/logout` sent with `Origin: https://evil.example`. |

#### How It Was Fixed
Added same-host validation in Socket.IO `allowRequest` and reused `isSafeCookieMutation` on cookie-based logout requests.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Cross-origin WebSocket request hits `allowRequest` | Host mismatch detected; handshake rejected |
| 2 | Cross-origin logout hits `POST /api/auth/logout` | Cookie present without same-origin match; returns `403` |

#### Conclusion
**Fix Verified** - Cross-origin browser WebSocket connections and cross-origin cookie logouts are blocked.
