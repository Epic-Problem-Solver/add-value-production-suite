# Cloud Sync, Billing & Signing Setup Guide

This guide walks through setting up the exact accounts and backend services needed to run **Add Value Production Suite Cloud Sync** (Indie `$9/mo` or `$24 / 3-mo Pass`, Studio `$19/mo`) on top of [`sync-relay/cloudflare/`](../sync-relay/cloudflare/).

---

## 1. Accounts to Create (In Order — Start #1 and #4 First Because of Verification Wait Times)

1. **Polar (`polar.sh`) — Merchant of Record & License Keys**
   - Handles credit cards, global sales tax/VAT, 1-click customer cancellation portal, and license key generation (4% + $0.40/tx).
   - **Action:** Create an organization, complete Stripe Express payout verification, and add links to your Terms of Service, Privacy Policy, and Refund Policy.
2. **Cloudflare (`dash.cloudflare.com`) — Workers Paid ($5/mo), Durable Objects, R2, KV**
   - Hosts the E2EE sync relay, call sheet delivery, client review links, encrypted media blobs ($0 egress), and daily encrypted backups.
3. **Resend (`resend.com`) — Transactional Call Sheet Email**
   - Free tier includes **3,000 emails/month** (100/day); upgrade to Pro ($20/mo for 50k/mo) only once you outgrow 100/day.
4. **Microsoft Azure Artifact Signing ($9.99/mo) — Windows Code Signing** *(Optional on Day 1, recommended once first sales arrive)*
   - Removes the unsigned SmartScreen block on `Production Suite.exe`. Identity validation takes 2–5 business days.
5. **Twilio (`twilio.com`) — Automated SMS for Studio Tier** *(Optional — email + one-tap `sms:` link works without this)*
   - Buy **1 Toll-Free number (~$2.15/mo)** and submit the free **Toll-Free Verification** form (takes 3–5 business days). Avoid local 10-digit A2P 10DLC numbers.

---

## 2. Configure Polar Products & Webhook

1. In Polar, create your products:
   - **Indie Cloud Sync — Monthly:** `$9/mo` recurring. Attach a **License Key** benefit (prefix e.g. `AVPS-INDIE-`).
   - **Indie Production Pass — 3 Months:** `$24` one-time. Attach a **License Key** benefit with **90-day expiration**.
   - **Indie Cloud Sync — Annual:** `$79/yr` recurring. Attach a **License Key** benefit.
   - **Studio Cloud — Monthly:** `$19/mo` recurring (and optional `$179/yr`). Attach a **License Key** benefit (prefix e.g. `AVPS-STUDIO-`).
2. Copy your **Organization ID** (`POLAR_ORGANIZATION_ID`) and the **Product IDs** of your Studio plans (`POLAR_STUDIO_PRODUCT_IDS`, comma-separated).
3. Under **Settings → Webhooks**, add an endpoint pointing to your deployed Worker:
   ```text
   https://sync.addvalueproductionsuite.com/webhooks/polar
   ```
   - Subscribe to: `subscription.active`, `subscription.updated`, `subscription.canceled`, `subscription.revoked`, `benefit_grant.created`, `benefit_grant.revoked`.
   - Copy the **Webhook Secret** (`whsec_...`) for `POLAR_WEBHOOK_SECRET`.

---

## 3. Configure Resend (Call Sheet Email)

1. In Resend, add your dedicated product domain: `addvalueproductionsuite.com`.
2. Add the SPF, DKIM, and DMARC DNS records Resend gives you in Cloudflare DNS.
3. Once verified, create a **Sending-only API Key** (`re_...`) for `RESEND_API_KEY`.
4. Choose your sender address for `CALLSHEET_FROM_EMAIL`, e.g.:
   ```text
   Add Value Production Suite <callsheets@addvalueproductionsuite.com>
   ```

---

## 4. Deploy the Cloudflare Backend (`sync-relay/cloudflare/`)

Run these commands from `sync-relay/cloudflare/`:

```bash
cd sync-relay/cloudflare
npx wrangler login

# 1. Create the R2 bucket for encrypted media & daily rolling backups
npx wrangler r2 bucket create avps-sync-media

# 2. Create the KV namespace for owner accounts, quotas & usage counters
npx wrangler kv namespace create SYNC_ACCOUNTS
```

3. Open [`sync-relay/cloudflare/wrangler.toml`](../sync-relay/cloudflare/wrangler.toml):
   - Uncomment the `[[kv_namespaces]]` block and paste the `id` printed by step 2.
   - Change `REQUIRE_AUTH = "0"` to `REQUIRE_AUTH = "1"` when you are ready to enforce paid owner keys.

4. Set your Worker secrets:

```bash
npx wrangler secret put POLAR_ORGANIZATION_ID
npx wrangler secret put POLAR_WEBHOOK_SECRET
npx wrangler secret put POLAR_STUDIO_PRODUCT_IDS
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put CALLSHEET_FROM_EMAIL

# Optional — only add after Twilio Toll-Free Verification is approved:
npx wrangler secret put TWILIO_ACCOUNT_SID
npx wrangler secret put TWILIO_AUTH_TOKEN
npx wrangler secret put TWILIO_FROM_NUMBER
```

5. Deploy:

```bash
npx wrangler deploy
```

6. In **Cloudflare Dashboard → Workers & Pages → `avps-sync-relay` → Settings → Domains & Routes**, add a custom domain:
   ```text
   sync.addvalueproductionsuite.com
   ```

7. Verify health:
   ```bash
   curl https://sync.addvalueproductionsuite.com/health
   # Expected: {"ok":true,"protocol":1,"runtime":"cloudflare-workers","authRequired":true,"deliveryMode":"email"}
   ```

---

## 5. Connect the Web App & Desktop Builds

- For your hosted Cloud PWA build, set these build-time environment variables:
  ```bash
  AVPS_ENABLE_LIVE_SYNC=1
  AVPS_SYNC_RELAY_URL=wss://sync.addvalueproductionsuite.com
  ```
- Users paste their Polar License Key once into **Settings → Live real-time sync → Cloud Sync key** and click **Check plan & usage** to confirm their plan, storage quota, email count, and backup retention.
- Crew joining a room, opening call sheets, confirming call times, or reviewing client boards **never need a key or account**.
- In [`site/index.html`](../site/index.html), replace the two `"Hosted Cloud Launching Soon"` spans with `<a class="btn btn-primary" href="YOUR_POLAR_CHECKOUT_URL">` links once your test checkout succeeds.

---

## 6. Built-In Safeguards Reference

| Safeguard | Where Enforced | Default / Limit |
|---|---|---|
| **Single-blob upload cap** | `worker.ts` (`PUT /rooms/:id/media/:hash`) | `50 MB` max per file (`413` if exceeded) |
| **Encrypted storage cap** | `worker.ts` (`SYNC_ACCOUNTS` KV) | `10 GB` Indie / `100 GB` Studio |
| **Monthly email cap** | `worker.ts` (`POST /callsheets/:id/notify`) | `100/mo` Indie / `1,000/mo` Studio |
| **Automated SMS opt-in** | `CallSheetDispatchPanel.tsx` + `worker.ts` | **Off by default** (`sendSms: false`); requires explicit checkbox + Studio quota (`200/mo`) or prepaid `smsCredits`; auto-appends `Reply STOP to opt out.` |
| **Daily encrypted backups** | `worker.ts` (`put-snapshot` → R2) | Automatic daily ciphertext copy in `backups/<roomId>/<YYYY-MM-DD>.json` |
