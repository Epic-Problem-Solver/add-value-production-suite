# Live Real-Time Sync (E2EE)

Add Value Production Suite supports optional, end-to-end encrypted real-time sync for `.avps` projects across devices (Desktop, Tablet, Phone) without requiring accounts or cloud lock-in.

## Security Model

- Every command, project snapshot, presence update, and media blob is encrypted client-side with **AES-256-GCM** using the Web Crypto API before leaving the browser.
- The 256-bit room key is embedded strictly in the URL `#` fragment (`#sync=<roomId>.<key>&relay=...`), which browsers never send in HTTP requests.
- The relay server only stores and forwards opaque ciphertext.
- If a device goes offline on set, edits queue persistently in IndexedDB (`syncOutbox`) and flush automatically when the connection returns.
- If two devices edit the script concurrently, the app automatically saves a local backup snapshot under **Script → Revisions** before applying the incoming edit.

## Running the Local / Self-Hosted Node Relay

No extra dependencies are required (Node 22+ built-ins only):

```bash
npm run sync:relay
```

By default it listens on `ws://127.0.0.1:8787` (memory-only). For LAN or VPS self-hosting with disk persistence:

```bash
node sync-relay/node/cli.mjs --host 0.0.0.0 --port 8787 --data-dir ./sync-data
```

## Deploying to Cloudflare Workers (Durable Objects + R2)

The Cloudflare target in [`sync-relay/cloudflare/`](../sync-relay/cloudflare/) speaks the exact same wire protocol and encrypted media API:

1. Create the R2 bucket:
   ```bash
   wrangler r2 bucket create avps-sync-media
   ```
2. Deploy from `sync-relay/cloudflare/`:
   ```bash
   cd sync-relay/cloudflare
   wrangler deploy
   ```
3. Paste your deployed `wss://<your-worker>.workers.dev` URL into **Settings → Live real-time sync (E2EE) → Sync relay URL** (or set `AVPS_SYNC_RELAY_URL` at build time).

## Build Flags (Separating Live Sync from the Public Beta Web Build)

Live real-time sync is controlled at build time via Vite environment variables:

- `AVPS_ENABLE_LIVE_SYNC=0` — Completely tree-shakes the Live Sync UI, `#sync=` URL auto-join, and WebSocket sync client out of the production bundle. Used by [`.github/workflows/pages.yml`](../.github/workflows/pages.yml) so the public beta web app stays 100% local-only with zero server dependencies.
- `AVPS_ENABLE_LIVE_SYNC=1` *(default in local dev/builds)* — Enables the E2EE Live Sync panel, top-bar status pill, and the **Call Sheets → Send & track** live delivery tab.
- `AVPS_SYNC_RELAY_URL=wss://...` *(optional)* — Sets the default relay URL baked into the build instead of `ws://127.0.0.1:8787`.

## Automated Call Sheet Delivery & Read Receipts

Both the Node relay (`sync-relay/node/`) and the Cloudflare Workers target (`sync-relay/cloudflare/`) also serve tokenized mobile call sheets with live **Sent → Opened → Confirmed (RSVP)** tracking:

- **Zero-config local preview mode (default):** Publishing a call sheet under **Call Sheets → Send & track** immediately generates personalized crew links you can copy or open on phones, tracking opens and RSVP confirmations live.
- **Email delivery (optional):** Set `RESEND_API_KEY` and `CALLSHEET_FROM_EMAIL` on the relay (or as Cloudflare Worker secrets).
- **SMS delivery (optional):** Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_FROM_NUMBER` on the relay (or as Cloudflare Worker secrets).

## Shareable Client Review Links (Lookbooks, Storyboards & Shot Lists)

When Live Sync is enabled (`AVPS_ENABLE_LIVE_SYNC=1`), **Mood Boards**, **Storyboards**, and **Shot Lists** include a **Client review** button that publishes a clean, read-only tokenized web presentation to the same relay (`/reviews/:id/v/:token`):

- Clients open the link with zero login, browse frames/swatches/shot notes, pin comments to specific items, and click **Approve** or **Request changes**.
- Producers watch live approval status and comments update inside the app, post replies, resolve comments, and publish updated versions (`v2`, `v3`, …) without breaking the client's existing link.

## Live In-App Presence, Team Comments & Studio Workspace Sync

- **Presence & Encrypted Team Notes:** Connected project rooms display live teammate presence chips in the top bar (click to jump to a teammate's active section) plus an E2EE **Team notes** drawer that syncs section-tagged notes and resolution status across all devices.
- **Home Studio Workspace Sync:** Under **Home → Studio Identity → Live Studio Sync (E2EE)**, you can start or join an encrypted `#studio-sync=...` room to keep your Gear Locker, Crew & Clients Vault, Contacts, Legal Docs, and Studio Identity synced live across your devices.




