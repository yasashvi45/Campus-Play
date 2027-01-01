# Campus Play — Production Blocker Runbook

## Baseline Database Table Counts (Captured Live Before Any Backup Drill)
| Table | Row Count |
|---|---|
| `characters` | 167 |
| `users` | 87 |
| `rooms` | 37 |
| `room_players` | 74 |
| `auction_rounds` | 1,114 |
| `bids` | 74 |
| `purchases` | 34 |
| `trades` | 5 |
| `auction_events` | 1,377 |

---

## Task 1 — Persistent `SESSION_SECRET` (Action Required in Platform Secrets)
1. Generate a strong secret on your local machine (do not commit or share it):
   ```bash
   openssl rand -base64 48
   ```
   *(Alternative: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`) *
2. Store it as **`SESSION_SECRET`** in:
   - **AI Studio Secrets panel** (for dev/preview restarts), AND
   - **Cloud Run / Secret Manager** (so every production container instance uses the exact same secret).
3. Restart/redeploy the service and run this 1-minute verification:
   - Create a guest account, join a live room, refresh the browser, restart the server/revision, reopen the app, confirm the same guest identity & active room restore, Socket.IO reconnects, bidding works, and logout clears `cp_session`.
4. Production startup now **refuses to boot** if `NODE_ENV=production` and `SESSION_SECRET` is missing, shorter than 32 characters, low-entropy, or a placeholder value.

---

## Task 2 — Cloud SQL Backups & Point-in-Time Recovery (`ai-studio-412a7ef1`, `asia-south1`)
Run in Google Cloud Console (**SQL → `ai-studio-412a7ef1` → Backups**) or via `gcloud`:
```bash
# 1. Enable automated daily backups + 7-day retention + Point-in-Time Recovery (PITR)
gcloud sql instances patch ai-studio-412a7ef1 \
  --backup-start-time=20:00 \
  --retained-backups-count=7 \
  --enable-point-in-time-recovery \
  --retained-transaction-log-days=7

# 2. Trigger an immediate on-demand backup before launch
gcloud sql backups create --instance=ai-studio-412a7ef1 --description="Pre-launch baseline"

# 3. Verify backup status & list backups
gcloud sql backups list --instance=ai-studio-412a7ef1

# 4. Safe restore drill (clones into a SEPARATE temporary instance — NEVER overwrites live DB)
gcloud sql instances clone ai-studio-412a7ef1 ai-studio-412a7ef1-restore-drill \
  --point-in-time="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
```
Compare row counts on `ai-studio-412a7ef1-restore-drill` against the Baseline Table Counts above, verify zero duplicate purchases / negative purses, then **delete the temporary clone instance** to avoid extra cost:
```bash
gcloud sql instances delete ai-studio-412a7ef1-restore-drill
```

---

## Task 3 — External Uptime Monitoring (`GET /api/health`)
- **URL:** `https://<your-deployed-domain>/api/health`
- **Method:** `GET` | **Interval:** 60 seconds | **Expected HTTP:** `200` | **Expected JSON:** `"status":"ok"` and `"db":"connected"`
- **Alerts:** Notify on 2+ consecutive failures (`503`/timeout), p95 response time > `2,000ms`, or error rate > `2%`.
- **Verified payload contains zero secrets:** `status`, `db`, `dbLatencyMs`, `uptimeSeconds`, `memoryMB`, `socketsConnected`, `engineTimers`, `timestamp`.

---

## Task 4 — Deployment Rollback Procedure
1. **Before every production deploy:** Record the current known-good Cloud Run revision name:
   ```bash
   gcloud run revisions list --service=<service-name> --region=<region>
   ```
2. **Instant traffic rollback (zero data loss):**
   ```bash
   gcloud run services update-traffic <service-name> \
     --region=<region> \
     --to-revisions=<KNOWN_GOOD_REVISION>=100
   ```
3. **Database safety rules:**
   - Only run additive schema migrations (new nullable columns/tables) before releasing new code.
   - Never drop columns/tables in the same deploy as application code.
   - Verify `GET /api/health` returns `200` after rollback.

---

## Task 5 — Physical Device & Browser QA Checklist (Manual)
Mark each item only after testing on the real device/browser:
- [ ] **Android 360px:** Compact auction header, card, and bid buttons fit without horizontal overflow or excessive scrolling.
- [ ] **Android 390px:** Touch scrolling inside Bid Log / My Team / Trade Center is smooth.
- [ ] **Android 430px:** Back button and bottom controls are thumb-reachable and tap cleanly.
- [ ] **iPhone-sized screen (Safari/Chrome):** `HttpOnly` cookie persists across refresh; safe-area spacing looks clean.
- [ ] **Tablet (portrait & landscape):** Grid layouts, flip-card animations, and modals resize cleanly.
- [ ] **Desktop:** Multi-column layout, keyboard focus, and live updates sync with mobile devices.
- [ ] **Google Sign-In:** Sign in succeeds, admin account unlocks Character Database Manager, non-admin stays blocked.
- [ ] **Browser & hardware Back button:** Leaving Trade, My Team, Host Hub, History, or Results returns to the live auction state without full reload.
- [ ] **Card flipping:** Front/back 3D flip works smoothly via tap on both mobile and desktop.
- [ ] **Live bidding & network recovery:** Toggle airplane mode briefly mid-auction; verify `reconnecting` → `reconnected` banner restores authoritative timer, purse, and bid state.
