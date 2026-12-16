# Feedback Relay (Cloudflare Worker)

Add Value Production Suite is a static, local-first web app with no backend server. To let users submit feedback from the top bar **without needing a GitHub account**, the app posts feedback to a tiny Cloudflare Worker (`workers/feedback-relay/`) that creates a GitHub Issue on `Epic-Problem-Solver/add-value-production-suite` (and can optionally mirror a copy to `feedback@addvaluestudios.com`).

> If the Worker URL is not configured or the user is offline, the in-app **Feedback** dialog automatically falls back to opening a pre-filled email to `feedback@addvaluestudios.com`, copying T3-Code/GitHub-ready Markdown to the clipboard, or opening a pre-filled GitHub Issue link.

---

## 5-Minute Setup

### 1. Create a Fine-Grained GitHub Token

1. Open [GitHub Settings → Developer settings → Fine-grained personal access tokens](https://github.com/settings/personal-access-tokens/new).
2. Give it a name such as `avps-feedback-relay`.
3. Under **Repository access**, select **Only select repositories** → `Epic-Problem-Solver/add-value-production-suite`.
4. Under **Permissions → Repository permissions**, set:
   - **Issues:** `Read and write`
   - Leave every other permission as **No access**.
5. Generate the token and copy it once (you will paste it into Wrangler in step 3).

### 2. Log in to Cloudflare with Wrangler

From the project root:

```bash
cd workers/feedback-relay
npx wrangler login
```

### 3. Store the GitHub Token Secret & Deploy

```bash
npx wrangler secret put GITHUB_TOKEN
# Paste your fine-grained GitHub token when prompted

npx wrangler deploy
```

Wrangler will print your live Worker URL, for example:

```text
https://avps-feedback-relay.<your-subdomain>.workers.dev
```

*(Optional)* You can also map a custom route like `https://feedback.addvaluestudios.com` in the Cloudflare Dashboard under **Workers & Pages → avps-feedback-relay → Settings → Domains & Routes**.

### 4. Wire the Worker URL into Production Suite Builds

1. **GitHub Pages & Release builds (recommended):**
   - Go to your GitHub repo → **Settings → Secrets and variables → Actions → Variables** tab.
   - Click **New repository variable**:
     - **Name:** `AVPS_FEEDBACK_URL`
     - **Value:** `https://avps-feedback-relay.<your-subdomain>.workers.dev`
   - Both `.github/workflows/pages.yml` and `.github/workflows/release.yml` pass `VITE_FEEDBACK_URL: ${{ vars.AVPS_FEEDBACK_URL }}` automatically on the next build.

2. **Local development (`.env.local`):**
   Create a `.env.local` file in the repo root (git-ignored):

   ```env
   VITE_FEEDBACK_URL=https://avps-feedback-relay.<your-subdomain>.workers.dev
   ```

   Then restart `npm run dev`.

### 5. Verify It Works

Check health:

```bash
curl https://avps-feedback-relay.<your-subdomain>.workers.dev/health
```

Send a test submission:

```bash
curl -X POST https://avps-feedback-relay.<your-subdomain>.workers.dev \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:5173" \
  -d '{"type":"general","area":"Home","summary":"Test feedback relay","details":"Testing 1-click feedback issue creation."}'
```

You should receive `{"ok":true,"issueNumber":...,"issueUrl":"..."}` and see the new issue appear in GitHub immediately.

---

## Optional: Also Email `feedback@addvaluestudios.com`

GitHub already emails repository watchers whenever a new issue is created, and each issue body is formatted cleanly for copy/pasting into T3 Code.

If you also want Cloudflare to send a direct plain-text email copy to `feedback@addvaluestudios.com`:

1. Enable **Email Routing** for `addvaluestudios.com` in the Cloudflare Dashboard and verify `feedback@addvaluestudios.com` as a destination address.
2. Uncomment the `[[send_email]]` block at the bottom of `workers/feedback-relay/wrangler.toml`.
3. Re-run `npx wrangler deploy`.

---

## Security & Anti-Abuse Built In

- **Minimal token scope:** `GITHUB_TOKEN` only has `Issues: Read and write` on this single repository and is stored as an encrypted Cloudflare Worker secret.
- **Origin allowlist:** Only requests from `ALLOWED_ORIGINS` (GitHub Pages, `productionsuite.addvaluestudios.com`, and local launcher/dev origins) are accepted. Update `ALLOWED_ORIGINS` in `wrangler.toml` if you add a custom domain.
- **Honeypot field:** Automated bots that fill hidden form fields receive a silent 200 without creating an issue.
- **Rate limiting:** Sliding-window per-IP cap (5 submissions per 15 minutes).
- **Zero project data:** The app only sends what the user types in the form plus optional version/viewport/browser metadata — never any script text, project title, contacts, or `.avps` files.
