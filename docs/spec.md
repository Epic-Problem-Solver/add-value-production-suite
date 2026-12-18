# Add Value Production Suite: MVP spec

- **Owner:** Micah Beckley, Add Value Studios
- **Written:** 3 December 2026, Eastern Time (America/Indianapolis)
- **Source of truth:** `/workspace/shared/film-suite/project.md` (decisions 1 to 21, roles map, pre-launch checklist, naming). This spec does not change a decision. Where it picks a default, the default is listed in "Spec defaults" and in "Open questions for Micah".
- **Roadmap:** kickoff Page, 146 rows. The Page listed 70 as MVP; after decision 14, 66 remain in the MVP and 4 (CO-01, CO-04, NW-03, NW-04) moved to post-MVP (https://cursor.com/canvas/store-ed1feddc-0c3c-4ba8-bf79-a619b0f72690/3c3b9d33-2b59-4826-b042-251ac811af7f). Every current MVP row maps to a build step in the appendix.
- **Build prompt:** `grok-build-prompt.md` (same text as `paste.txt`).

## 1. Goal

An installable web app that takes an indie shoot from script to call sheet with no account, no server and no internet on set. The user imports a Fountain, Final Draft or text-layer PDF script, breaks it down, schedules it on a stripboard, and exports call sheets and script sides as PDFs they email or print themselves.

Public claim: "Open source, local-first StudioBinder alternative for indie shoots, from script to call sheet." Lead with the offline pipeline from script to schedule. Call sheets alone are free in many tools (project.md 2.11).

Never say "open-sourced StudioBinder" or "replaces StudioBinder".

**First real test:** one of Micah's upcoming shoots, crewed by his brothers. The core (stages 0 to 6) must be enough to run that shoot. Target: 3 to 5 weeks part-time for the core, 8 to 12 weeks for the full MVP (estimates).

### Locked decisions this spec builds on

| Decision | Effect on the build |
|---|---|
| AGPL-3.0 | `LICENSE` at the root; every dependency on an allowlist (section 9) |
| $19.99 one-time via Polar, no feature gating, no licence key (decision 15) | Source is on GitHub; anyone can build it for free. The paid item is a ready-to-run official download. Templates and the sample project ship in every build. Updates are free for every build. |
| Local-first PWA plus a project file, no Tauri or wrapper | Static app plus `.avps` project file. The official build serves it from `http://localhost:8742` through a small launcher program (decision 18, F12 resolved). It is not Tauri and not a desktop wrapper. |
| PDFs the user sends, no in-app sending | No email, SMS or share-link code anywhere |
| NW-11 rules estimator and NW-08 StudioBinder CSV import in the MVP | Stages 3.6 and 7.1 |
| NW-12 bundled model deferred; BYO key and Ollama cut from the MVP (decision 14) | No model download, no cloud key, no Ollama in this build. The rules estimator (NW-11) stays. |
| No hosted multi-user service | No backend, no accounts, no sync |
| Name: Add Value Production Suite | Recorded as decision 12 on 3 Dec 2026, relayed by Idea Refiner. Trademark caution in project.md 5.4 still applies |
| Look and density (decision 13) | Micah's words: "Follow the device's light/dark setting, with both themes designed." And: "Compact on desktop, roomy on phone automatically." Token sets and the density rule are in section 6. |
| BYO AI and Ollama (decision 14) | Micah's words: "Cut BYO AI key and Ollama from the MVP." CO-01, CO-04, NW-03 and NW-04 move to post-MVP. |
| No licence key; buy the build or build from source; free updates; templates in every build; check for updates (decision 15) | Micah's words: "Source is on GitHub and they can build it for free or they can buy the build from me. Updates are free and can be received by any build. (Check for updates should be a feature) No licence key. Templates are in every build. Where would I put a supporter credit?" |
| Support (decision 16) | Micah's words: "Support: GitHub Discussions plus email, reply within 3 business days is OK." |
| Model A: no free public hosted copy; the paid build runs with nothing else installed (decision 17) | Micah's choice, quoted: "A. What happens if 1,000 people opt in for the supporter credit? where and how would that be displayed? Are such credits used on other sites?" Idea Refiner reads "A" as the Aseprite model: the site is a landing page, docs and a demo; $19.99 buys a ready-to-run build; source stays free to self-build; no key, no gating, free updates, templates in every build. The reading is Idea Refiner's. See 3.1 and 3.4. |
| Launcher program now; Azure signing deferred until revenue (decision 18) | Micah's words: "Defer until revenue." Idea Refiner's reading, which they told him and he can correct: allow the small exe now, but defer Azure signing until revenue. Ship it unsigned and include SmartScreen "More info, then Run anyway" instructions. This spec applies that reading. F12 is resolved. See 3.1. |
| Supporter name approval and checkout disclosure (decision 19) | Micah's words: "Yes, I approve each name before it's published, and checkout says removed names can remain in older copies and GitHub history." Exact checkout copy is in 3.4. |
| Platforms (decision 20) | Micah's words: "Windows and Linux, Mac with disclaimer." Official paid builds: Windows x64 and Linux x64, plus Linux arm64 (included, see 3.1). Mac arm64 and Mac amd64 ship with an "untested, unsupported" disclaimer. |
| No phone support in the MVP (decision 21) | Micah's words: "OK, no phone support in the MVP." Cast and crew still get PDFs and the phone call sheet page. Roomy density tokens stay. `static-site/` and `docs/self-host.md` remain an unsupported, documented option. |
| Open beta, then Model A at v1.0.0 (decision 22) | During v0.x (current v0.2.0), `/app/` and preview launcher binaries on GitHub Releases stay free. AGPL-3.0 source stays free to self-build forever. At v1.0.0, GitHub Releases publish source archives only; official ready-to-run builds move to Polar; the hosted site becomes the Decision 23 sandbox. Two one-time products, no feature gating, no licence key: Indie Founder Build `$19.99` at launch then `$29`; Studio Backer Pack `$89` (same software, priority email, featured credit and link, accounting invoice). Both include a 30-day no-questions-asked refund. The first ~6 sales fund Azure Artifact Signing. Pre-1.0.0 gate: one real test shoot, Studio Stage S2, move off `github.io` to `productionsuite.addvaluestudios.com`, Polar solo US seller approval with File Downloads and the supporter checkout disclosure. A non-blocking hosted-app notice tells beta users to download `.avps` projects before the site becomes a demo. |
| Sandbox demo, refund, free lead-in tools (decision 23) | At v1.0.0 the public site runs `/app/` as an in-memory sandbox preloaded with the sample project and sample studio. Visitors can edit scenes, drag stripboard cards, and tag elements. Save and production exports (PDF, CSV, call sheets, sides, NLE timelines) open a modal pointing to Polar, with a secondary link to the AGPL source. No timed trials, accounts, or licence-key checks. Landing pricing states the 30-day refund for both products. A Free Tools section (planned) hosts zero-login utilities from existing modules, starting with an offline phone call sheet generator and a script eighths and page-count calculator, each with a quiet link to the full suite. Studio Cloud Sync (`$15/month` flat per studio) stays post-1.0.0 and waits until paying users ask for it. |

## 2. Who uses it (three role layers)

| Layer | Who | What they touch | What they never see |
|---|---|---|---|
| Operator | Micah, as maintainer and seller | GitHub repo, the site on Cloudflare Pages or GitHub Pages, Polar dashboard, releases (and a signing account once there is revenue) | Any user's project, script or contacts. The app sends him nothing |
| Filmmaker | Producer, AD or writer-director who owns the project file | Every screen | n/a |
| Cast and crew | Recipients of call sheets and sides | Exported PDFs and the single-file mobile call sheet | The app, other people's private notes, phone numbers the owner didn't mark as shareable |

Department heads and clients from the roles map (project.md 3.1) receive exports in version 1, the same as cast and crew. Their logins are a later self-host phase.

## 3. Behaviour by layer

### 3.1 Operator: release, purchase and updates


**Hosting (the site, not the app).** `productionsuite.addvaluestudios.com` on Cloudflare Pages or GitHub Pages serves a landing page, docs, a read-only **demo**, a Supporters page, `version.json` and `supporters.json`. It does not serve a working copy of the app (decision 17). Pull requests can use preview deployments.

**What actually needs a server?** Micah asked: "What in the full suite would actually need hosting?" The app itself does not. It is a static PWA plus a project file, and the official build serves it from the user's own machine. Polar, as merchant of record, handles checkout and the file download. A server of Micah's would only be needed later, for features this MVP does not have: live sync between devices, per-recipient live call-sheet links with confirmations, team editing, and cloud backup.

**Working domain:** `productionsuite.addvaluestudios.com` (a response to Micah's question "Would a .productionsuite subdomain of addvaluestudios work?"). Under model A this changes what a move costs. Installed copies run at `http://localhost:8742`, so saved data belongs to that origin and not to the domain. Moving the site later breaks no one's data. What must keep working is the URL of `version.json` and `supporters.json` inside shipped builds, so keep the old host redirecting if the site moves. Confirm that Micah owns addvaluestudios.com and can add the DNS record. This is a working domain, not a locked decision.

**Support (decision 16).** GitHub Discussions plus email, with a reply within 3 business days. The email address is still to be named (open question 4).

**What "the build" is (decision 17, model A).**

Micah's choice, quoted: "A. What happens if 1,000 people opt in for the supporter credit? where and how would that be displayed? Are such credits used on other sites?" Idea Refiner's reading of "A" is the Aseprite model. That reading is Idea Refiner's. Under it:
- There is no free public hosted copy of the app. The site is a landing page, docs and a demo.
- **$19.99** buys a ready-to-run build that needs nothing else installed (no Python, no Node).
- The source stays free to self-build under AGPL.
- No licence key, no gating, free updates for every build, templates and the sample project in every build.

**Conflict flag F12 (resolved, decision 18).** "Nothing else installed" needs a small launcher program. Locked NW-13 and decision 10 still rule out Tauri or a desktop wrapper. Micah said: "Defer until revenue." Idea Refiner's reading, which they told him and he can correct: allow the small exe now, but defer Azure signing until revenue; ship it unsigned and include SmartScreen "More info, then Run anyway" instructions. This spec applies that reading. The launcher (option a) is allowed: it is not Tauri and not a wrapper, and the app still runs in the user's browser as the same PWA. Option (b) would still reverse NW-13 and stays out. Signing starts once there is revenue (START-HERE trigger). Until then the Windows build is unsigned, and the buyer-facing install copy in 3.1 (and `install-copy/`) covers SmartScreen and the SHA-256 check.

**AGPL reality check (F13).** Aseprite stops buyers from passing the binary on with a licence agreement. AGPL does not let Micah do that. Any buyer may share the exe or host the app. Model A under AGPL sells convenience, a ready-to-run build, support and a credit. It does not create scarcity. Micah's part is only that he does not host a free full copy himself.

**Options for "nothing to install"** (prices and licences read 3 Dec 2026; sizes are release assets):

| Option | What the buyer gets | Nothing to install? | Cost and risk | Verdict |
|---|---|---|---|---|
| **(a) Own launcher exe** | One `Production Suite.exe`, about 6.8 MB for a placeholder app (measured, Go, `-ldflags="-s -w"`, Windows x64) plus the app inside it. Runs a server on `127.0.0.1:8742`, opens the browser at `http://localhost:8742`. The app installs as a PWA from Edge or Chrome | Yes. Windows 10 or 11 x64 plus Edge or Chrome (Edge ships with Windows 11) | About 150 lines of Go. Ships unsigned until there is revenue (decision 18). SmartScreen warns (install copy below). Go standard library is BSD-3-Clause: ship Go's LICENSE in `THIRD_PARTY.md` | **Chosen** (decision 18) |
| (a2) Bundle an existing static server | `static-web-server` ([static-web-server/static-web-server](https://github.com/static-web-server/static-web-server), 2,426 stars, LICENSE-MIT and LICENSE-APACHE files, Windows x64 zip 3.11 MB at v2.44.3) or `miniserve` ([svenstaro/miniserve](https://github.com/svenstaro/miniserve), 8,199 stars, MIT, 2.19 MB exe at v0.35.0), plus a `.bat` and the app folder. Caddy (Apache-2.0, 79,911 stars) is 18.4 MB, too big | Yes | No code to write, but the third-party exe is not ours to sign cleanly and ships as a folder plus a script. Must force `--host 127.0.0.1` (a server that listens on all interfaces would expose the app on the LAN) | Fallback if the launcher spike fails |
| (b) Tauri or WebView2 wrapper | Installer or exe with its own window. Tauri has MIT and Apache-2.0 licence files | Yes on Windows 11 (WebView2 runtime ships); Windows 10 may need the runtime installer | **Reverses NW-13 and decision 10.** Installer, signing, auto-update and per-OS CI. About 1 to 2 extra weeks (project.md 2.9) | Out. Decision 18 allows the launcher, not a wrapper |
| (c) Buyer-only hosted URL | A login-gated copy on Micah's host | Yes | Needs an access gate and accounts to run; it is a hosted copy, which model A rules out; AGPL lets any buyer republish it anyway | Reject |
| (d1) `.bat` plus PowerShell `HttpListener` script | A zip with scripts, no exe, so no exe signing | Probably (Windows PowerShell 5.1 ships with Windows) | **Unverified:** whether it listens on localhost without admin rights, and how SmartScreen or Defender treat a downloaded `.ps1`. Test on Micah's laptop in the step 11.1 spike | Cheaper fallback to test |
| (d2) Open `index.html` from disk | A folder | Yes | Service workers need an http or https origin, so it would not install or work offline as a PWA (to be confirmed in the spike) | Reject |
| (d3) Microsoft Store MSIX | A Store listing; Microsoft signs it | Yes | Store review, a different packaging model, and Microsoft's commerce takes 15% for apps if used. Not scoped | Later, if ever |

**Recommendation: (a).** Step 11.1 starts with a one-hour spike on Micah's Windows laptop: build `launcher-prototype/` into a Windows exe (the packet carries the source only, not a binary), run it, install the PWA from Edge, quit the exe, and open the installed app. If the installed app does not open offline without the exe running, the launcher still works (the server is needed only to install and to update), but the README must say so. If the exe is blocked outright, fall back to (a2) or (d1).

**Launcher behaviour** (prototype tested on Linux and cross-compiled for Windows; not run on Windows yet):
- Binds `127.0.0.1:8742` only. It refuses any other `Host` header (HTTP 421) and redirects `127.0.0.1:8742` to `localhost:8742`, so the app has exactly one origin.
- The port is fixed. A PWA's saved data is tied to its origin, port included, so a random port would strand every user's projects. If the port is busy and the other program is this app (`/__avps/ping`), it opens the browser and exits. If another program holds it, the console says "Port 8742 is in use by another program. Close that program and run this again."
- Pins MIME types for `.js`, `.css`, `.json`, `.webmanifest`, `.wasm`, `.svg`, `.woff2`, `.pdf`, because Go on Windows reads them from the registry, which can be wrong. `sw.js` and `index.html` are served `no-cache`.
- No outside requests, no logging to disk. The console prints "Close this window to stop it. Installed copies keep working offline." and the exact URL.
- Opens the default browser. README tells buyers to use Edge or Chrome for installing and for saving in place. In Firefox the app still runs and Save downloads a copy.

**Windows SmartScreen and code signing** (read 3 Dec 2026):

| Route | Price | Fits a paid exe? | Source |
|---|---|---|---|
| **Azure Artifact Signing, Basic** (formerly Trusted Signing) | $9.99 a month, about $120 a year; 5,000 signatures, then $0.005 each | **Yes.** Individuals in the US or Canada qualify. The Azure billing account type must be Individual and its legal name must match a government ID. Identity validation takes a few business days. Signs from GitHub Actions with no hardware token | [Azure pricing](https://azure.microsoft.com/en-us/products/artifact-signing), [Microsoft Learn quickstart](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart), [Microsoft Learn: signing options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options) |
| Traditional OV certificate (DigiCert, Sectigo, others) | $150 to $300 a year (Microsoft's range); key must live on a hardware token or cloud HSM | Yes | Microsoft Learn: signing options |
| Certum Standard code signing | from EUR 139 (code only, needs your own card and reader), EUR 169 with card, EUR 209 cloud | Yes | [Certum shop](https://shop.certum.eu/code-signing.html?product_list_order=price), [listing](https://codesigningsolution.com/certum/) |
| EV certificate | $400 or more (Microsoft); Certum from EUR 329 | Not worth it. Since 2024 EV no longer skips SmartScreen | Microsoft Learn: signing options |
| Certum Open Source | EUR 25, 49 or 69 | **No.** Individuals signing non-commercial open source only; Certum revokes it if used on commercially distributed software | Certum shop; [My-SSL guide](https://my-ssl.com/learn/open-source-code-signing-certificate) |
| SignPath Foundation | free | **Probably not.** Needs an OSI licence "without commercial dual-licensing", and the publisher on the certificate is SignPath Foundation. One third-party write-up says distributions must be downloadable for free. Ask SignPath before counting on it | [SignPath terms](https://signpath.org/terms.html), [write-up](https://zenn.dev/shm_7ec/articles/signpath-oss-code-signing?locale=en) |
| Microsoft Store MSIX | registration free for individuals; Microsoft signs | Not scoped (option d3) | [Microsoft Learn](https://learn.microsoft.com/en-us/windows/apps/publish/whats-new-individual-developer) |
| No signature | $0 | Microsoft: "strong SmartScreen block" | Microsoft Learn: signing options |

Signing does not end the warnings. Microsoft says a new signed file can still show SmartScreen until reputation builds, and that signing consecutive releases with the same identity lets reputation carry over. Microsoft also describes an unsigned file as a "strong SmartScreen block", and says enterprises may block it entirely ([Microsoft Learn: signing options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)). Microsoft's "Publish your first Windows app" page tells developers to set expectations with "click 'More info' then 'Run anyway'".

**Decision 18:** do not start Azure Artifact Signing until there is revenue. The Windows exe ships unsigned. Buyer-facing steps are below and in `install-copy/README-windows.txt`. A START-HERE item triggers signing once there is revenue: identity validation takes a few business days, so start it when the first sales come in, not the day after. About 6 sales at $19.99 cover a year of signing, before payment fees (not checked). Until then, every Windows README must include the SmartScreen steps and the SHA-256 check. Confirm on Micah's Windows 11 laptop, in the stage 11.1 spike, that the click-through matches the copy; update the wording if Windows shows something different.

**Phones (decision 21).** Micah asked: "Why wouldn't a web app work on a phone?" Under model A there is no free public hosted copy of the app. The official app runs at `http://localhost:8742` from a program on the computer. A phone cannot run that program. A web app would work on a phone if it were served from an https origin (for example a copy the buyer hosts themselves). Opening the laptop's server from the phone over Wi-Fi is not a way around this: `http://192.168.x.x` is not a secure context (MDN), so there is no install, no offline use and no file saving. Idea Refiner recommended no phone support in the MVP. Micah's words: "OK, no phone support in the MVP."

- There is no phone support in the MVP.
- Cast and crew still get the call sheet and sides PDFs, and the single-file phone call sheet page. Nothing about those exports changes.
- Each paid zip still includes a `static-site/` folder and `docs/self-host.md`, as an unsupported, documented option. The folder is already produced for the launcher, and the guide is a short Markdown file, so the extra cost is almost nothing. A buyer who wants the app on a phone can drag that folder into their own free Cloudflare Pages Direct Upload project ([Cloudflare docs](https://developers.cloudflare.com/pages/get-started/direct-upload/): up to 1,000 files, each up to 25 MiB) and install the PWA from their own `*.pages.dev` address. It is the buyer's copy, not Micah's, and it is not a supported configuration in the MVP. Projects move as `.avps` files.
- Roomy density tokens stay. Touch laptops, tablets and a narrow desktop window still use them (decision 13).

**Platforms (decision 20).** Micah's words: "Windows and Linux, Mac with disclaimer."

| Platform | Arch | Status | Artifact | What we can test |
|---|---|---|---|---|
| Windows | x64 (amd64) | Official, paid, supported | `production-suite-vX.Y.Z-windows-x64.zip` with `Production Suite.exe` | Micah's Alienware, plus the stage 11.1 spike |
| Linux | x64 (amd64) | Official, paid, supported | `production-suite-vX.Y.Z-linux-x64.zip` with `production-suite` | Automated G6 in CI (`ubuntu-24.04`). Micah has no dedicated Linux machine; a hands-on check on WSL or a live USB is welcome but not required to ship |
| Linux | arm64 | Official, paid, included | `production-suite-vX.Y.Z-linux-arm64.zip` with `production-suite` | **Included** because Go cross-compilation and a GitHub Actions `ubuntu-24.04-arm` G6 run cost almost nothing, and adding the file later is messier for buyers. Micah has no ARM Linux machine for a hands-on check. The README says it is official, CI-tested, and not hands-on tested by him |
| macOS | arm64 (Apple silicon) | Shipped, untested, unsupported | `production-suite-vX.Y.Z-macos-arm64.zip` with `production-suite` | No Mac in the shop. README carries the disclaimer and the Gatekeeper steps |
| macOS | amd64 (Intel) | Shipped, untested, unsupported | `production-suite-vX.Y.Z-macos-amd64.zip` with `production-suite` | Same. Two binaries, not a universal build: Go cross-compiles both from Linux CI; making a universal binary needs `lipo` on a Mac, which we do not have. A `.app` bundle can wait until someone with a Mac verifies it |
| Windows | arm64 | Not shipped in the MVP | n/a | Not requested. Revisit later |
| Phone as an app | n/a | Not supported in the MVP (decision 21) | PDFs and the phone call sheet page; `static-site/` is an unsupported option | n/a |

**Linux install** (official). In a terminal, in the unzipped folder:

```
chmod +x production-suite
./production-suite
```

The launcher binds `127.0.0.1:8742` and opens the default browser with `xdg-open` (already in the prototype). If no browser opens, install `xdg-utils` or open `http://localhost:8742` yourself. Keep the terminal open while you use the app; close it or press Ctrl+C to stop the server. Use Firefox, Chromium or Chrome; Chromium and Chrome can install the PWA and save in place. Verify the zip against `SHA256SUMS.txt` first: `sha256sum -c SHA256SUMS.txt` (check the line for your zip before you unzip, using the sums file published next to the download). Full copy: `install-copy/README-linux.txt`.

**Mac install** (untested, unsupported; unsigned and not notarized). Apple's current rule, read 3 Dec 2026: in macOS Sequoia, Control-click then Open no longer overrides Gatekeeper for software that is not signed correctly or notarized. Users go to System Settings > Privacy & Security instead ([Apple Developer, 6 Aug 2024](https://developer.apple.com/news/?id=saqachfa)). The click-through below follows [Safely open apps on your Mac](https://support.apple.com/en-us/102445) (published 27 May 2026) and [Open an app by overriding security settings](https://support.apple.com/guide/mac-help/open-an-app-by-overriding-security-settings-mh40617/mac).

Pick the zip that matches the Mac: Apple silicon (`macos-arm64`) or Intel (`macos-amd64`). Verify the SHA-256 (`shasum -a 256`). Unzip, then in Terminal:

```
chmod +x production-suite
./production-suite
```

The first open is usually blocked. Then:

1. Try to open `production-suite` once, so macOS records the attempt. Dismiss the alert.
2. Open System Settings, click Privacy & Security, and scroll to Security.
3. Within about an hour of the attempt, click Open Anyway (Apple says the button is available for about an hour).
4. The warning appears again. If you are sure this is the file you just checked, click Open. Enter your login password if asked, then click OK.
5. After that, you can open it again in the usual way. The launcher should open your default browser at `http://localhost:8742`. If it does not, open that address yourself.

The Mac README must start with: "Untested and unsupported. Micah has no Mac. Use this at your own risk. Support will take a report, but there is no promise it works." Full copy: `install-copy/README-macos.txt`. Notarization would need a $99 a year Apple Developer Program membership and is out of scope until (if ever) there is a Mac to test on.

**Open beta, then the public site (decisions 22 and 23).** Through v0.x the full app is hosted (today on GitHub Pages at `/app/`) and preview launcher zips are on GitHub Releases. That hosted copy shows a dismissible notice: download `.avps` projects before v1.0.0, when the hosted app becomes a demo and official builds move to Polar. At v1.0.0, `productionsuite.addvaluestudios.com` runs `/app/` as an in-memory sandbox preloaded with the sample project and sample studio. Visitors can click through phases, edit scenes, drag stripboard cards, and tag breakdown elements. Saving an `.avps` file and exporting production deliverables (PDFs, CSVs, call sheets, sides, NLE timelines) are intercepted by a modal that points to the Polar product page, with a secondary link to build from source on GitHub. No timed trials, no accounts, and no licence-key checks. The sandbox writes nothing the visitor can take home, registers no installable service worker for the demo origin, and is Micah's site choosing not to host a full working copy. AGPL still lets anyone build and host a full copy from source.

**The paid download (Polar File Downloads only, from v1.0.0).** Two products. Both are one-time, cover the same official and disclaimer builds, ship with free updates, and include a plain 30-day no-questions-asked refund. **Indie Founder Build:** $19.99 at launch, then $29 (community support, opt-in supporter credit). **Studio Backer Pack:** $89 (priority email, Featured Studio Backers credit and link, accounting invoice). Polar files, each with a SHA-256 shown by Polar:

1. `production-suite-vX.Y.Z-windows-x64.zip`
2. `production-suite-vX.Y.Z-linux-x64.zip`
3. `production-suite-vX.Y.Z-linux-arm64.zip`
4. `production-suite-vX.Y.Z-macos-arm64.zip`
5. `production-suite-vX.Y.Z-macos-amd64.zip`
6. `source-vX.Y.Z.zip`
7. `SHA256SUMS.txt` (SHA-256 of each of the six zips)

Each platform zip contains: the launcher binary for that platform, `README.txt` (the install copy for that platform), `SHA256SUMS.txt` (hashes of the files inside the zip), `static-site/`, `docs/self-host.md` (unsupported self-host and phone option), `LICENSE`, `THIRD_PARTY.md`. The Windows binary is named `Production Suite.exe`. Linux and Mac binaries are named `production-suite`. Until there is revenue, every binary is unsigned.

Files added later reach existing buyers (Polar docs), which is how paid users get updates. During the v0.x open beta, GitHub Releases include the preview launcher zips. From v1.0.0 onward, GitHub Releases carry the tag and the source zip only. Micah uploads the CI-built zips and `SHA256SUMS.txt` in the Polar dashboard by hand, so no Polar token sits in CI. The first ~6 sales fund Azure Artifact Signing (decision 18).

**Buyer-facing install copy, Windows, unsigned** (also `install-copy/README-windows.txt`; ship as `README.txt` inside the Windows zip). Confirm the SmartScreen wording in the 11.1 spike and edit if Windows shows something different.

---

Add Value Production Suite (Windows)

This download is the official Windows build. It is not code-signed yet. Windows Defender SmartScreen will likely show "Windows protected your PC" the first time you run it. That warning means Windows does not recognise the file yet, not that it has found malware. Only continue if you got this file from your Polar purchase or from Micah, and if the checksum matches.

1. Download `production-suite-vX.Y.Z-windows-x64.zip` from your Polar customer portal (polar.sh, the email you bought with, then the 6-digit code).
2. Check the file. Open PowerShell in the folder that holds the zip and run:

       Get-FileHash -Algorithm SHA256 .\production-suite-vX.Y.Z-windows-x64.zip

   Compare the hash, character for character, with the SHA-256 Polar shows for that file and with the matching line in `SHA256SUMS.txt`. If they do not match, do not open the zip. Email support instead.
3. Unzip the file. Double-click `Production Suite.exe`.
4. If you see a blue "Windows protected your PC" screen, click More info. Check that the file name is `Production Suite.exe`. Then click Run anyway. (This is Microsoft's usual path for an unrecognised app. It allows this file only; it does not turn SmartScreen off.)
5. A console window stays open and your browser should open at http://localhost:8742. Use Edge or Chrome to install the app and to save project files in place. In Firefox the app still runs; Save downloads a copy. Leave the console window open while you work. Close it to stop the app. Installed copies are expected to keep working offline; if the stage 11.1 spike finds otherwise, this paragraph will be updated.
6. If there is no "Run anyway" button, or Windows blocks the file outright, your PC may be managed by an organisation, or a Windows 11 setting such as Smart App Control may be on. Microsoft notes that enterprises may block unsigned programs entirely. Do not turn security features off to get past this. Email support, and use the source build or the unsupported `static-site/` self-host guide if you already know how.

Support: GitHub Discussions, or email {address}. We reply within 3 business days.

---

**Versions.** Two numbers, kept apart:
- `appVersion`: semver from `package.json`, shown in Settings > About. A git tag `vX.Y.Z` and a `CHANGELOG.md` entry come with every release.
- `formatVersion`: an integer inside every project file. It changes only when the saved shape changes.


**PWA updates (every copy that runs from a service worker).** That means the official launcher at `http://localhost:8742`, a buyer's own Pages copy, and `npm run preview`. `vite-plugin-pwa` with `registerType: 'prompt'`. When a new service worker is waiting, the app shows "Update ready. Reload to update." The app never reloads on its own. Before reload it flushes autosave and refuses to reload during an export. Hashed asset names handle cache busting. A buyer updates by downloading the new zip for their platform, running the new launcher, and pressing Reload. Installing or reloading a new version **never writes or migrates a project file**. Project-file migrations run only when the user opens a project, as below.

**Check for updates (every build: the paid exe, self-built copies, buyer-hosted copies).** Micah asked for this as a feature, and said updates are free for any build.

- **Manifest.** A static `version.json` at `https://productionsuite.addvaluestudios.com/version.json`. CI writes it on every release:

```json
{
  "version": "1.2.0",
  "released": "2026-12-15",
  "notes": "Call sheet privacy fix. Faster stripboard.",
  "notesUrl": "https://github.com/OWNER/REPO/releases/tag/v1.2.0",
  "sourceUrl": "https://github.com/OWNER/REPO/releases/tag/v1.2.0",
  "buyerUrl": "https://polar.sh/ORG-SLUG/portal",
  "supporters": { "url": "https://productionsuite.addvaluestudios.com/supporters.json", "updated": "2026-12-14", "count": 1042 }
}
```

  Served with `Cache-Control: no-cache` and `Access-Control-Allow-Origin: *` (a Cloudflare Pages `_headers` file, or the GitHub Pages equivalent). Every copy fetches this URL from another origin, so the CORS header is required. `buyerUrl` is the Polar customer portal (`https://polar.sh/<org-slug>/portal`; customers sign in with the email they bought with and get a 6-digit code, Polar docs).
- **Why not the GitHub Releases API.** `GET https://api.github.com/repos/OWNER/REPO/releases/latest` allows CORS, but unauthenticated use is limited to **60 requests an hour per IP**, shared with every other unauthenticated client on that address. A public app must not depend on it. The static `version.json` has no such cap. Do not call `api.github.com` from the app.
- **Compare.** The app compares `version` to its own `appVersion` (semver). A higher manifest version is an update.
- **What the user sees.** If a service worker is already waiting, the existing "Update ready. Reload to update." path is used. If the manifest is newer and no worker is waiting, the copy is "Update available: {version}. {notes}" with two buttons: "Get it from your purchase" (opens `buyerUrl`) and "Get the source" (opens `sourceUrl`), plus "What's new" (`notesUrl`). The app does not know which kind of copy it is, so it offers both. The app never downloads a zip itself and never overwrites its own files or any project file.
- **Manual and automatic.** Settings > About has "Check for updates". A toggle, "Check for updates automatically (at most once a day)", defaults to on. The automatic check uses a timestamp in the device settings store and will not fetch again until 24 hours have passed. The request is a GET of `version.json`. If `supporters.updated` is newer than the cached supporters file, one more GET fetches `supporters.json` (3.4). No install id, no app usage data, no telemetry.
- **Failures.** An automatic check that is offline or that gets a non-200 response fails silently. A manual check that is offline shows "You're offline. Try again when you're online." A manual check that fails for any other reason shows "Couldn't check for updates. Try again, or open the releases page." with a link to the repo's releases list.
- **Project files.** Checking for or applying an update never opens, writes or migrates a project. Migrations happen only when a project is opened, as below.

**Project file migrations.**
1. Each format change adds one pure function `migrations/NNNN-to-MMMM.ts` and one fixture file `tests/fixtures/format-N.avps`. CI opens every fixture with the current app.
2. Opening an older file migrates it in memory and shows "This project was upgraded from an older format. Saving will update the file. Older versions of the app can't open it after that." The original file is untouched until the user saves. A copy of the pre-migration project goes to the on-device backups store (last 5 kept). This path is the same after the user has just updated the app.
3. Opening a newer file shows "This project was saved by a newer version of Production Suite. Check for updates, then open it again." and opens nothing.


**Purchase through Polar** (File Downloads only; Polar docs, 3 Dec 2026). There is **no licence key**, no License Keys benefit and no key field in the app (decision 15, check G2). The download is described above under "The paid download". Optional checkout fields for the supporter credit are in 3.4.

**Supporter credit.** Designed in 3.4. It answers Micah's three questions: what happens at 1,000 opt-ins, where and how it is shown, and whether other projects do this.

**AGPL obligations the operator meets.** Every build links to its exact source tag in About. The Polar download includes the source zip, and GitHub carries the same tag. The launcher is part of the repo (`launcher/`) and is AGPL-3.0-or-later. Forks must rename (trademark note in project.md 2.8). A Developer Certificate of Origin is required before outside contributions (decision 11d).

**What the app sends over the network.** Nothing by default, except an optional GET of `version.json` at most once a day when automatic update checks are on, and one GET of `supporters.json` when the manifest says it changed. Other outside calls happen only after a user action: a manual update check, weather (api.weather.gov), and address or hospital lookup (nominatim.openstreetmap.org, at most 1 request a second, attribution shown). The app never calls Polar or `api.github.com`. Settings > Network lists each URL. No analytics, no crash reporting, no licence-key traffic. The launcher makes no outside requests at all.

### 3.2 Filmmaker

The filmmaker's core path, all offline after first load:

1. **Home.** Projects list with New project, Open file, and the sample project. Groups and archive (PA-01).
2. **Import.** Drop or pick a `.fountain`, `.fdx`, `.txt` or `.pdf`. The import check report (NW-06) shows scene count, headings it couldn't read, odd character cues and the source side by side. The user fixes or accepts, then the project opens.
3. **Breakdown.** Script view on the left, scene panel on the right. Select text and tag it into a category (BD-11). Cast IDs are filled in automatically (BD-02). The estimator (NW-11) proposes elements as suggestions the user accepts or rejects.
4. **Stripboard.** One strip per scene, coloured by INT/EXT and DAY/NIGHT, with a text label too. Drag or use the keyboard to move strips into days. Day breaks show total eighths. Banners for meals and company moves. Boneyard for unscheduled strips.
5. **Reports.** One-liner, shooting schedule, Day Out of Days, breakdown sheets, element list, all as PDF and CSV.
6. **Call sheet.** Pick a shoot day; the builder fills scenes, cast, locations and times from the schedule. Add call times, weather, hospital and notes. Export one PDF, per-person PDFs, or the single-file mobile call sheet.
7. **Sides.** Pick a day, scenes or a character. Export a print-ready PDF.
8. **Save.** Autosave to the device every change; "Save" writes the `.avps` file. In Chromium browsers (Windows Edge or Chrome, Pixel Vanadium or Chrome 132 and later) Save writes in place. Firefox and Safari download a copy instead.

After the cut line: StudioBinder CSV import, contacts CSV, Fountain and FDX export, the script editor, revision snapshots, shot lists, storyboards, check for updates, About and release packaging. Templates and the sample project are already in the core build.

### 3.3 Cast and crew

They never open the app. What they receive must work on a phone and on paper.

**Call sheet PDF.**
- US Letter by default, A4 in settings. Black on white at all times, whatever the app theme.
- Top third, in this order: production title, shoot day "Day 3 of 8", date, general crew call, the reader's own call time (per-person copies), location address with parking, weather, nearest hospital with address and phone.
- Sizes: crew call and personal call 20 pt bold; headings 11 pt bold; body 9 pt minimum. Embedded fonts only.
- Tables have a header row on every page. Nothing depends on colour.
- The header and footer print the production name, day and "Page 1 of 2".
- PDF metadata: Title is set; Author is the production company; no device user name.

**Single-file mobile call sheet (CS-11).** One `.html` file, under 300 KB, no outside requests, no scripts needed to read it. Single column at 360 px wide, text at least 16 px, tap-to-call and tap-to-map links only for numbers the owner shared. It prints the same content as the PDF.

**Sides PDF.** The script pages for the chosen scenes, at true screenplay layout, with non-selected scenes on those pages struck through with a diagonal line and marked "NOT SHOOTING". A cover line names the day and scenes. For PDF-imported scripts, sides copy the original pages.

**Contact privacy.**
- Each contact has "Show on call sheets": Name and role (default), plus phone, plus email.
- "Hide phone numbers on crew list" is on by default for any export marked "For cast" (project.md 3.4).
- Private notes go only into that person's own copy.
- Per-person file names hold the day and the person's initials, not their full name: `2026-12-12_Day03_CallSheet_JD.pdf`.
- "Remove from project" and "Remove from this device" both exist, so a crew member's removal request can be met in one action.

### 3.4 Supporter credits

Micah asked: "What happens if 1,000 people opt in for the supporter credit? where and how would that be displayed? Are such credits used on other sites?" The roll, the search, the fetched list and the Polar fields are Idea Refiner's design; Micah asked about the credit and did not object, so those parts stay a default. Decision 19 confirms name approval and the checkout disclosure.

**Where it shows.** The same list in three places:
1. Settings > About > Supporters, as a slow end-credits roll with a search box and a plain list.
2. `SUPPORTERS.md` in the repo.
3. A Supporters page on the site.

**How a name gets there.**
1. At Polar checkout the buyer sees two optional custom fields (Polar docs, Products > Custom Fields): a checkbox `list_as_supporter` and a text field `supporter_name`, `max_length` 40. Neither is required. **Checkout disclosure (exact copy, decision 19):**

    Checkbox label: "List my name as a supporter on the About screen, the website and GitHub"

    Checkbox help text: "Only the display name you enter is published. Your email is never published. If you later ask us to remove your name, we will take it off the live list and the website. Removed names can remain in older copies of the app and in GitHub history. To request a removal, email {address}."

    Text field label: "Display name"

    Text field help text: "The name to show if you ticked the box above. Up to 40 characters."
2. Micah runs `scripts/supporters-publish` on his own machine. It reads the opted-in orders, applies the filter below, writes `supporters.json` and `SUPPORTERS.md`, and puts anything doubtful in a private `pending-review.txt`. Nothing goes public until Micah has looked at the pending list and run the publish step. Reading orders uses Polar's order data (`custom_field_data`); the token stays on his machine, never in CI or the app.
3. He commits `SUPPORTERS.md` and deploys the site, which serves `supporters.json` and the page.
4. `version.json` carries `supporters.updated` and `count`. Builds check it on their daily check and fetch `supporters.json` only when it is newer. The file is cached on the device. Offline, the app shows the cache, or the snapshot bundled at build time if there is no cache. Older builds therefore show current names as soon as they go online. The bundled snapshot is the only place a removed name can linger (F15).

**File format.** `supporters.json`: `{ "updated": "2026-12-14", "names": ["Ada L.", "..."] }`, newest first. Order ids and emails are never in it. `SUPPORTERS.md` is the same names, sorted A to Z.

**At 1,000 and 10,000 names.** Sizes and times below use synthetic names (example data, not real people) measured on 3 Dec 2026. Roll speed is 60 px a second, rows 32 px (compact, 3 columns) or 44 px (roomy, 1 column).

| Names | One name per line | JSON | Gzip of JSON | Roll, desktop 3 columns | Roll, phone 1 column | Search in the browser |
|---|---|---|---|---|---|---|
| 100 | about 1.5 KB | about 1.8 KB | n/a | 0.3 min | 1.2 min | instant |
| 1,000 | 14.8 KB | 17.8 KB | 3.7 KB (synthetic names compress better than real ones) | 3.0 min | 12.2 min | instant |
| 10,000 | 170 KB | 200 KB | 47 KB | 29.6 min | 122 min | 0.56 ms per keystroke over 10,000 names (Node, substring match) |

So a 10,000-name roll would not finish in any sensible time. Rule: **the roll is capped at 3 minutes.** If everyone fits, everyone rolls. If not, it rolls the newest names that fit (about 1,000 on desktop, about 245 on a phone) and ends with "...and {n} more. Search for any name." The list view and the search always include everyone. For scale: Mighty No. 9 credited 67,226 backers in 3 h 47 min 50 s, about 4.9 names a second. The 3-column desktop roll runs at about 5.6 names a second, a similar pace.

**Moderation.** Offensive names are the real risk, and no filter is perfect, so there are two layers:
- *Filter* (`moderation/rules.ts`, with unit tests): trim; normalise to NFC; collapse spaces; 2 to 40 characters; reject control characters, zero-width and bidirectional override characters, emoji, any `://`, `www.`, `@` or ".com"-style text; match a blocklist after lowercasing, stripping accents and separators, and mapping common look-alikes (0 to o, 1 to i, 3 to e, 4 to a, 5 to s, $ to s). Matches go to `pending-review.txt`, not to the public file.
- *Micah's review and hide list (decision 19).* He approves each name before it is published. He skims the new names and the pending-review file before each publish (1,000 lines is a few minutes). `moderation/hidden.txt` holds names or order ids that must never appear and survives every publish. Names are rendered as text, never as HTML.
- Identical display names are allowed (two people can be "John Smith"). Duplicates are removed by order id only.

**Privacy and removal.** Opt-in only: the checkbox starts unticked, and a buyer who skips it is never listed. A name is removed by emailing the support address; Micah adds it to `hidden.txt` and publishes, usually within minutes. Online copies drop it at their next daily check (up to 24 hours), or at once on a manual check. Copies that are offline keep their cached list until they go online. Already-downloaded builds keep the snapshot bundled in them, and `SUPPORTERS.md` keeps the name in git history unless history is rewritten. The checkout help text says this, as confirmed in decision 19 (F15).

**Are credits like this used elsewhere? Yes.** Sources read 3 Dec 2026:

| Who | What it shows | Link |
|---|---|---|
| Blender Development Fund | Named individual supporters by tier. The page showed 7,829 individuals and 47 corporate members. The archived 2013 page said "Crediting is opt-in, you will be personally asked for permission to add your name here" | [fund.blender.org](https://fund.blender.org/), [archive](https://archive.blender.org/www/blenderorg/blender-foundation/development-fund/index.html) |
| Godot Development Fund | Credits by tier next to 1,859 members. Members with a credit tier set their own name and link in account settings. A box reads "I want to remain anonymous", and the page counts anonymous donors ("And 126 anonymous donors") | [fund.godotengine.org](https://fund.godotengine.org/) |
| Mighty No. 9 (game) | Every Kickstarter backer, 67,226 names, in end credits that run 3 hours 47 minutes 50 seconds (Guinness record) | [Kotaku](https://kotaku.com/mighty-no-9s-end-credits-are-nearly-four-hours-long-1782502481), [Guinness World Records](https://www.guinnessworldrecords.com/world-records/434262-longest-end-credits-in-a-videogame) |
| Baldi's Basics Plus (game) | 2,176 Kickstarter backers revealed in the credits. A community wiki list notes some names were removed on user request | [wiki list](https://baldisbasics.miraheze.org/wiki/Kickstarter_backer) (fan wiki, not the studio) |
| Dismembering Christmas (film) | Backers of $25 or more are credited in the film's end credits. The studio posted the names and an email for corrections | [Slasher Studios](https://www.slasherstudios.com/2015/07/13/a-killer-dismembering-christmas-special-thanks/) |

Not used: the 2014 *Veronica Mars* film had 91,585 Kickstarter donors (Wikipedia), but I could not confirm that every name ran in its credits, so it is not cited as a credit example.

## 4. Data shapes and interfaces (sketched before code)

Design choice (architect pass). Two shapes were considered:
- A. Normalised tables in IndexedDB (Dexie), one row per scene, strip and element.
- B. One immutable `Project` document in memory, changed only through `apply(project, command)`, autosaved whole to IndexedDB, and serialised as the file.

**B is chosen.** The project and the file are the same shape, so there is one owner of state, one save path, one migration target, and undo is a stack of previous documents. A feature film's project is a few megabytes of JSON, which fits. Images live in a separate blob store keyed by hash.

```ts
// src/model/types.ts
type Id = string;                       // nanoid-style, stable across re-parse
type Eighths = number;                  // integer; 1 page = 8

interface Project {
  formatVersion: number;                // starts at 1
  appVersion: string;                   // semver of the app that last saved
  id: Id; title: string; company?: string; group?: string; archived: boolean;
  hiddenModules: ModuleKey[];           // PA-01 "hide unused features"
  settings: ProjectSettings;
  script: Script | null;                // null for schedule-without-script (SC-03)
  scenes: Scene[];
  categories: Category[];
  elements: Element[];
  schedules: Schedule[]; activeScheduleId: Id;   // SC-09
  contacts: ContactRef[];               // project roles for device contacts
  locations: Location[];
  callSheets: CallSheet[];
  shotLists: ShotList[]; storyboards: Storyboard[];
  snapshots: Snapshot[];                // SW-09; script text plus scene ids
  media: Record<string, MediaRef>;      // sha256 -> {mime, bytes, name}
}

interface ProjectSettings { paper: 'letter' | 'a4'; timeZone: string; linesPerPage: number; dayLengthHours: number; eighthsPerDay: number; }

interface Script {
  source: 'fountain' | 'fdx' | 'txt' | 'pdf';
  fountain: string;                     // CO-02: source of truth
  titlePage: Record<string, string>;
  locked: boolean;                      // SW-10
  pdfPages?: string;                    // media hash of the original PDF, for sides
  importReport: ImportReport;
}

interface Scene {
  id: Id; number: string;               // "12", "12A"
  omitted: boolean;
  intExt: 'INT' | 'EXT' | 'INT/EXT';
  set: string; timeOfDay: string;       // "DAY", "NIGHT", "DUSK"...
  heading: string;
  lineStart: number; lineEnd: number;   // lines in script.fountain
  pageStart: number; eighths: Eighths;  // from pagination
  synopsis: string; notes: string;      // BD-05
  locationId?: Id;                      // BD-06
  storyDay?: string;                    // BD-08
  estPrepMin?: number; estShootMin?: number;
  elementIds: Id[];
  highlights: Highlight[];              // tagged text inside the scene
}

interface Highlight { elementId: Id; quote: string; occurrence: number; lost?: boolean; }

interface Category { id: Id; name: string; color: TokenName; letter: string; builtin: boolean; }
interface Element {
  id: Id; name: string; categoryIds: Id[];  // BD-01: several categories allowed
  castId?: number;                      // BD-02, cast only
  notes: string; photo?: string;        // media hash
  source: 'manual' | 'script' | 'estimator' | 'fdx-tag' | 'studiobinder';
  status: 'accepted' | 'suggested';     // estimator output starts as suggested
}

interface Schedule { id: Id; name: string; strips: Strip[]; startDate?: string; }
type Strip =
  | { kind: 'scene'; id: Id; sceneId: Id; dayId: Id | null }      // null = boneyard
  | { kind: 'manual'; id: Id; title: string; eighths: Eighths; dayId: Id | null; castIds: Id[] } // SC-03
  | { kind: 'day'; id: Id; date?: string; label: string }          // day break
  | { kind: 'banner'; id: Id; text: string; type: 'meal' | 'move' | 'note'; durationMin?: number };

interface ShootDay { dayId: Id; number: number; date?: string; strips: Strip[]; eighths: Eighths; }  // derived

interface Contact {                     // stored in the device library (CL-03)
  id: Id; name: string; phone?: string; email?: string; photo?: string; notes: string;
  shareOnCallSheet: 'name-role' | 'name-role-phone' | 'name-role-phone-email';
}
interface ContactRef { contactId: Id; departmentId: Id; role: string; castElementId?: Id; }

interface Location {
  id: Id; name: string; address: string; lat?: number; lon?: number;
  parking: string; contactId?: Id; scoutingNotes: string; group?: string;
  hospital?: { name: string; address: string; phone: string; source: 'manual' | 'osm' };
}

interface CallSheet {
  id: Id; dayId: Id; scheduleId: Id;
  generalCall: string;                  // "06:30"
  calls: { contactId: Id; time: string; privateNote?: string }[];  // CS-01
  locationIds: Id[];
  weather?: { summary: string; high: string; low: string; sunrise?: string; sunset?: string; fetchedAt: string; source: 'nws' | 'manual' };
  notes: { departmentId?: Id; text: string }[];                  // CS-03
  links: { label: string; url: string }[];
  forCast: boolean;                     // turns on phone hiding
}

interface ImportReport {
  sceneCount: number; pageCount: number;
  issues: { line: number; kind: 'unreadable-heading' | 'odd-cue' | 'cont-d' | 'empty-scene' | 'pdf-no-text'; text: string }[];
}
```

**Commands.** Every change is a command: `apply(project: Project, cmd: Command): Project`. Commands are plain objects (`{type: 'tag', sceneId, elementId, quote}`), so undo, autosave and tests share one path. Undo keeps 200 steps per session.

**Re-parse rule.** Editing or replacing the script re-parses it. Scenes keep their ids by matching locked scene numbers first, then heading text and order (diff of headings). Highlights are found again by `quote` plus `occurrence`; one that can't be found is kept with `lost: true` and listed in the breakdown as "Tag text not found after the script changed".

**Modules and their single owners.**

| Module | Owns | Public interface |
|---|---|---|
| `model/` | types, zod schema, `apply`, migrations | `apply`, `validate`, `migrate` |
| `store/` | in-memory project, undo stack, autosave to IndexedDB (`idb`) | `useProject()`, `dispatch(cmd)` |
| `files/` | `.avps` read and write (fflate zip), File System Access with fallback | `openProjectFile()`, `saveProjectFile()` |
| `import/` | Fountain, FDX, TXT, PDF to `Script` and `Scene[]`; import report | `importScript(file): ImportResult` |
| `paginate/` | screenplay line layout, pages, eighths | `paginate(fountain, profile): PageMap` |
| `estimate/` | rules estimator | `estimate(project): Suggestion[]` |
| `schedule/` | derived shoot days, totals, auto-order, DOOD | pure functions |
| `pdf/` | every PDF; script and sides on pdf-lib, reports and call sheets on pdfmake | `renderX(project, opts): Uint8Array` |
| `export/` | CSV, JSON bundle, mobile HTML | pure functions |
| `net/` | NWS, Nominatim, Polar, each behind one function with a timeout | `getForecast`, `lookupPlace`, `checkKey` |
| `ui/` | screens and tokens | React components |

**File format.** `.avps` is a zip:
```
project.json        // Project without media bytes; pretty-printed, stable key order
script.fountain     // copy of project.script.fountain, for humans and git
media/<sha256>.<ext>
original/<name>.pdf // when imported from PDF
```

## 5. Edge cases

| Case | Behaviour |
|---|---|
| FDX from Final Draft with tags | Read `TagData` categories and tags into elements with `source: 'fdx-tag'` (CO-05) |
| FDX that isn't valid XML | Import report error "This Final Draft file couldn't be read. Re-save it from Final Draft and try again." Nothing is created |
| Scanned PDF (no text layer) | "This PDF has no text to read. Export the script from your writing app as PDF, FDX or Fountain." |
| PDF with scene numbers in margins | Keep them as scene numbers; flag mismatches in the report |
| "(CONT'D)", "(V.O.)", "(O.S.)" on cues | Stripped for cast matching; listed under "odd cues" only if the base name is new |
| All-caps action lines like "GET. OUT." | Not a cue unless followed by dialogue; listed for review (project.md 2.3 pain point) |
| Scene with no heading text after INT. | Import report "unreadable-heading" with the line |
| Dual dialogue | Parsed; both characters counted as speaking |
| Script locked, then a scene added | New scene gets an A-number, e.g. "12A" (SW-10) |
| Omitted scene | Stays in the list as "OMITTED", removed from strips and totals, restorable (BD-07) |
| Strip with no day (boneyard) | Excluded from day totals and DOOD |
| Empty day | Shows "No scenes on this day" and 0 eighths; call sheet builder warns |
| Two strips with the same cast on one day | Normal; DOOD counts the day once |
| Browser storage cleared | On next open: "Your last on-device copy is gone. Open your project file to continue." Prompt to save the file after every import and once an hour of edits |
| Storage persistence denied | Settings shows "This browser may clear saved data. Save your project file often." |
| File handle permission lost after restart | Save asks again with the browser prompt; on refusal it downloads a copy |
| Firefox or Safari | Save downloads `title.avps`; the button reads "Download project file" |
| Weather outside the US or offline | Manual weather fields; no error state on the call sheet |
| Nominatim returns nothing | "No hospital found near this address. Enter it by hand." |
| Contact with no phone | Row shows name and role only |
| Time zone | All times are wall-clock in the project's time zone; dates are ISO dates, no UTC conversion |
| Project file from a newer app | Refused with the newer-version message (3.1) |
| Very large script (150+ pages) | Parse and paginate in a Web Worker; progress shown after 1 s |
| Port 8742 busy with another copy of this app | The launcher opens the browser at the running copy and exits |
| Port 8742 busy with another program | Console: "Port 8742 is in use by another program. Close that program and run this again." No other port is tried, because that would change the origin and hide saved projects |
| App opened at `127.0.0.1:8742` | Redirected to `localhost:8742`, the one origin that holds saved data |
| Installed app opened while the launcher is not running | Expected to open from the service-worker cache and work offline. Update checks fail silently. Verified in the step 11.1 spike, not assumed |
| New launcher version, same port | Same origin, so saved projects stay. The app shows "Update ready. Reload to update." |
| `supporters.json` malformed, over 1 MB, or not JSON | Ignored. The cached list stays. A manual check shows "Couldn't refresh the supporters list. Showing the list from {date}." |
| Supporter name containing markup or bidirectional characters | Rendered as inert text; the publish script rejects bidirectional and control characters |
| Demo build | No saving, importing, exporting, install or service worker |

## 6. UI/UX

### Users and primary job
- Who: indie filmmaker, AD or producer, comfortable with spreadsheets, often new to stripboards. On a Windows laptop at home, on a Pixel on set.
- Job: turn a script into a schedule and a call sheet the crew can read.
- Success: a call sheet PDF and sides PDF for day 1 saved to disk.

### Screens and states

| Screen / component | Empty | Loading | Partial | Error | Success | Disabled / read-only |
|---|---|---|---|---|---|---|
| Home (projects) | "No projects yet. Import a script or open the sample project." Buttons: "Import script", "Open sample project", "Open project file" | none; list reads from IndexedDB under 100 ms | archived hidden behind "Show archived (3)" | "Couldn't read saved projects on this device. Open your project file instead." + "Open project file" | list with title, last saved, group | n/a |
| Import | drop zone "Drop a script here, or choose a file. Fountain, Final Draft (.fdx), text or PDF." | "Reading script…" after 1 s; % after 10 s | report with issues listed | per-case messages in section 5 | "Imported 54 scenes, 98 pages." + "Open breakdown" | n/a |
| Import check report | n/a | as Import | issues list next to source view | n/a | "No problems found." | n/a |
| Breakdown | no script: "No script yet. Import one, or add scenes by hand." + "Import script", "Add scene" | skeleton of scene list | scenes without elements show "Not broken down" | inline at the field | "Tagged 'Red umbrella' as Props" (live region) | locked script: editing text disabled, tagging allowed; note "Script is locked. Unlock in Script settings to edit text." |
| Elements manager | "No elements yet. Tag text in the breakdown or add one here." + "Add element" | none | suggestions shown under "Suggested (12)" | merge conflict: "These elements are in different categories. Pick one category to keep." | "Merged 3 elements into 'Sheriff's truck'" + Undo | n/a |
| Stripboard | "No strips yet. Import a script, or add a strip by hand." + "Add strip" | none | boneyard has strips: "Boneyard (6)" | move rejected: "Day breaks can't go inside the boneyard." | totals update in place | read-only for an archived schedule version |
| Reports | "Schedule some scenes first to build this report." + "Open stripboard" | "Building PDF…" after 1 s | n/a | "Couldn't build the PDF. Your project is unchanged. Try again, or report this with the file." | file saved; toast "One-liner saved" | n/a |
| Call sheet builder | no days: "Add a day break on the stripboard to make a shoot day." | weather: "Getting forecast…" | missing call times flagged per row "No call time" | weather fetch failed: "Couldn't get the forecast. Enter it by hand." | preview updates | n/a |
| Call sheet preview | n/a | n/a | n/a | n/a | three tabs: Desktop, Phone, Print | n/a |
| Sides | "Pick a shoot day, scenes or a character." | "Building sides…" | n/a | PDF-imported page missing: "Page 14 of the original PDF is missing. Re-import the script." | file saved | n/a |
| Contacts | "No contacts yet. Add one, or import a CSV." | none | n/a | invalid email or phone inline | "Contact added" | n/a |
| Locations | "No locations yet. Add the first shoot location." | lookup: "Looking up address…" | no coordinates: "Add an address to show a map link." | "No match for that address. Check it, or enter coordinates." | saved | lookup button disabled offline with "You're offline. Lookup needs internet." |
| Settings > About, updates | n/a | "Checking for updates…" | automatic check found a newer version and no worker is waiting: banner "Update available: 1.3.0." + "Get it from your purchase" / "Get the source" / "What's new" | manual, offline: "You're offline. Try again when you're online." Manual, other failure: "Couldn't check for updates. Try again, or open the releases page." Automatic failure: silent | up to date: "You're on the latest version, 1.2.0." A waiting worker: "Update ready. Reload to update." | automatic toggle off: no background fetch; the button still works |
| Supporters, credits roll | 0 names: "No supporters listed yet." (no roll, no search) | refreshing: "Updating the list…" as a small status; the cached or bundled names stay on screen | more names than fit in 3 minutes: roll ends with "...and 8,988 more. Search for any name." | refresh failed (manual only): "Couldn't refresh the supporters list. Showing the list from Dec 3, 2026." | roll plays; "List updated Dec 14, 2026." | reduced motion: no roll and no "Play credits" button, the list is shown; offline: "Showing the list from Dec 3, 2026. You're offline." |
| Supporters, list and search | same as above | same as above | search with no match: "No supporters match “zzz”." + "Clear search" | same as above | "12 of 1,042 supporters" (live region) | n/a |
| Demo banner | n/a | n/a | n/a | n/a | Sandbox stays editable in memory (decision 23). Save and production export open a modal: buy the official build on Polar, or build from source. | No timed trial, account, or licence key. |
| Settings > Appearance | n/a | none; theme applies in under 100 ms | density line shows the active mode | n/a | theme matches the chosen option; with System, a change to the device setting updates the app without a reload | n/a |
| Save status (header) | n/a | "Saving…" | "Saved on this device. Project file not saved since 2:14 PM." | "Couldn't save the project file. Your work is still on this device." + "Try again" | "Saved" | n/a |
| Update banner | n/a | n/a | n/a | n/a | "Update ready. Reload to update." + "Reload" | hidden during export |

### Primary flow
1. Home > "Import script" opens the file picker. The drop zone reacts on drag-over within 100 ms.
2. File read and parsed in a worker. Report appears; focus moves to its heading.
3. "Open breakdown" shows scene 1. Select text, press a category key (1 to 9) or pick from the tag menu. The tag appears at once.
4. Stripboard: Space picks up a strip, arrows move it, Space drops it, Esc cancels. Mouse drag works too.
5. "Add day break" splits days; totals update.
6. Call sheet > pick "Day 1" > fill call times > "Export call sheet PDF" > saved.
7. Sides > "Day 1" > "Export sides PDF" > saved.
Exits: Esc closes every menu and panel and returns focus to its trigger. Undo (Ctrl+Z) covers every command, including delete.

### Copy

| Element | Text | Notes |
|---|---|---|
| App name in header | "Production Suite" | full name in About and the manifest |
| Home primary | "Import script" | |
| Save button | "Save project file" | Firefox/Safari: "Download project file" |
| Save done | "Project file saved" | |
| Tag menu title | "Tag as" | |
| Suggestions header | "Suggested by the script reader (12)" | buttons "Accept", "Reject", "Accept all in this scene" |
| Estimator summary | "Estimate: 98 pages, 54 scenes, 14 speaking roles, 9 locations, about 12 to 15 shoot days at 6 to 8 pages a day." | always says "Estimate", shows the pace used, editable |
| Stripboard add | "Add day break", "Add banner", "Add strip" | |
| Auto-order | "Sort strips" with options "By set", "INT/EXT", "Day/Night", "Cast" | Undo toast "Strips sorted. Undo" |
| Delete strip | no confirm; toast "Strip moved to the boneyard. Undo" | delete from boneyard: "Strip deleted. Undo" |
| Delete project | confirm "Delete 'Harvest Moon' from this device? Your project file on disk is not touched." buttons "Delete project" / "Keep" | no default on Delete |
| Call sheet export | "Export call sheet PDF", "Export a PDF for each person", "Export phone call sheet" | |
| For cast toggle | "For cast (hide crew phone numbers)" | on by default for per-person cast copies |
| Sides export | "Export sides PDF" | |
| Appearance heading | "Appearance" | |
| Theme label | "Theme" | |
| Theme options | "System", "Light", "Dark" | System is the default |
| Theme help | "System follows this device's light or dark setting." | |
| Density compact | "Layout: Compact. This window is wide and a mouse or trackpad is in use." | read-only |
| Density roomy | "Layout: Roomy, with larger taps. This is a phone-sized window, or the main pointer is a touch screen." | read-only |
| Density compact-touch | "Layout: Compact, with 44 px targets on the stripboard and buttons, because a touch screen is also available." | read-only; touch laptop |
| Network page intro | "Production Suite only goes online when you ask it to. Here is every service it can contact." | |
| About | "Add Value Production Suite {version}. Open source under AGPL-3.0. Source for this version: {link}." | |
| Supporters heading | "Supporters" | |
| Supporters empty | "No supporters listed yet." | |
| Supporters count | "{n} supporters" ("1 supporter") | |
| Supporters search label | "Search supporters" | placeholder "Example: Ada" |
| Roll controls | "Play credits", "Pause credits", "Resume credits", "Show list" | roll is hidden from screen readers |
| Roll end card | "Thank you to everyone who supports Production Suite." | then, if capped: "...and {n} more. Search for any name." |
| Supporters no match | "No supporters match “{query}”." + button "Clear search" | |
| Supporters result count | "{shown} of {total} supporters" | live region, polite, 300 ms after typing stops |
| Supporters updated | "List updated {date}." | |
| Supporters stale offline | "Showing the list from {date}. You're offline." | |
| Supporters refresh failed | "Couldn't refresh the supporters list. Showing the list from {date}." | manual only |
| Sandbox export modal | "This sandbox keeps your edits in memory. Buy the official ready-to-run build, or build it from source." | Polar product page, plus the GitHub source |
| Port busy (launcher console) | "Port 8742 is in use by another program. Close that program and run this again." | not UI; README quotes it |
| Supporters privacy | "Names appear only when a buyer asks to be listed. To remove a name, email {address}." | under the list, on the site, and in Polar checkout help |
| Check for updates | "Check for updates" | |
| Auto-check toggle | "Check for updates automatically (at most once a day)" | default on |
| Up to date | "You're on the latest version, {version}." | |
| Update available | "Update available: {version}. {notes}" | buttons: "Get it from your purchase" (opens `buyerUrl`), "Get the source" (opens `sourceUrl`), "What's new" (opens `notesUrl`) |
| Update ready | "Update ready. Reload to update." | service-worker prompt, shown in every copy |
| Checking | "Checking for updates…" | |
| Update check offline | "You're offline. Try again when you're online." | manual only |
| Update check failed | "Couldn't check for updates. Try again, or open the releases page." | manual only |
| Support | "Support: GitHub Discussions, or email {address}. We reply within 3 business days." | address still to be named |

### Layout and tokens

The look is settled (decision 13). Micah's words, relayed by Idea Refiner: "Follow the device's light/dark setting, with both themes designed." And: "Compact on desktop, roomy on phone automatically."

Every colour, size, font, radius and density value lives in `tokens/tokens.css` in this packet (copy to `src/ui/tokens.css`). Components use tokens only. PDFs never read app tokens; they use `src/pdf/print-tokens.ts` (black on white at all times). Mockups of the settled look are in `mockups/`.

#### Theme

Two full token sets, dark and light, both using the Add Value amber identity. The amber fill is `#ffb454` in both themes, with dark ink `#0c0c0d` on top of it. In the light theme, `#ffb454` is never used as text: it is 1.76:1 on white and fails 4.5:1. Light-theme links, focus rings and accent text use `#8a4b00`, which is 6.80:1 on `#ffffff`, 6.23:1 on `#f5f5f3` and 5.70:1 on `#ebebe8`.

**Follow `prefers-color-scheme` live.** When the theme is System, a change to the device setting updates the app at once, with no reload, by listening to the `change` event on that media query.

**Override (spec choice, not confirmed by Micah):** Settings > Appearance offers System, Light and Dark, with System the default. The choice is stored in the device settings store, not in the project file, so opening a project on another machine does not change that machine's theme. System still follows the device. This is a small control for people who want a light board on a dark OS, or the reverse. Micah can drop the override if he wants the device setting to be the only path.

#### Contrast pairs

Checked 3 December 2026, Eastern Time. WCAG 2.2 AA: text 4.5:1, UI borders, icons and focus 3:1. Every pair below meets its bar.

Dark theme (`#0c0c0d` house background, accent `#ffb454`):

| Foreground | Background | Ratio | Role |
|---|---|---|---|
| `#f2f2f0` text | `#0c0c0d` bg | 17.44 | body text |
| `#f2f2f0` | `#161618` surface | 16.12 | body on panels |
| `#f2f2f0` | `#1f1f22` surface-2 | 14.67 | body on raised panels |
| `#a6a6a0` muted | `#0c0c0d` / `#161618` / `#1f1f22` | 7.99 / 7.39 / 6.72 | secondary text |
| `#888882` disabled | `#0c0c0d` / `#161618` / `#1f1f22` | 5.48 / 5.07 / 4.61 | disabled text |
| `#ffb454` accent text | `#0c0c0d` / `#161618` / `#1f1f22` | 11.09 / 10.25 / 9.32 | links, focus |
| `#0c0c0d` on-accent | `#ffb454` fill | 11.09 | button label |
| `#0c0c0d` | `#ffc473` hover fill | 12.47 | button hover |
| `#0c0c0d` | `#e6a04c` pressed fill | 8.84 | button pressed |
| `#ff6b6b` danger | `#0c0c0d` / `#161618` / `#1f1f22` | 7.05 / 6.51 / 5.92 | errors |
| `#5fd08a` success | `#0c0c0d` / `#161618` / `#1f1f22` | 10.13 / 9.36 / 8.51 | success |
| `#6b6b70` border | `#0c0c0d` / `#161618` / `#1f1f22` | 3.69 / 3.41 / 3.10 | borders, icons |

Light theme (darker amber `#8a4b00` for text):

| Foreground | Background | Ratio | Role |
|---|---|---|---|
| `#141414` text | `#ffffff` bg | 18.42 | body text |
| `#141414` | `#f5f5f3` surface | 16.88 | body on panels |
| `#141414` | `#ebebe8` surface-2 | 15.42 | body on raised panels |
| `#55554f` muted | `#ffffff` / `#f5f5f3` / `#ebebe8` | 7.50 / 6.87 / 6.28 | secondary text |
| `#63635f` disabled | `#ffffff` / `#f5f5f3` / `#ebebe8` | 6.03 / 5.53 / 5.05 | disabled text |
| `#8a4b00` accent text | `#ffffff` / `#f5f5f3` / `#ebebe8` | 6.80 / 6.23 / 5.70 | links, focus |
| `#6e3b00` accent text hover | `#ffffff` / `#f5f5f3` / `#ebebe8` | 9.18 / 8.41 / 7.68 | link hover |
| `#0c0c0d` on-accent | `#ffb454` fill | 11.09 | button label (same fill as dark) |
| `#0c0c0d` | `#ffc473` / `#e6a04c` | 12.47 / 8.84 | button hover / pressed |
| `#b3261e` danger | `#ffffff` / `#f5f5f3` / `#ebebe8` | 6.54 / 5.99 / 5.47 | errors |
| `#1e6b3a` success | `#ffffff` / `#f5f5f3` / `#ebebe8` | 6.52 / 5.98 / 5.46 | success |
| `#7a7a74` border | `#ffffff` / `#f5f5f3` / `#ebebe8` | 4.32 / 3.96 / 3.61 | borders, icons |

Do not use `#ffb454` as text or as a focus ring on light surfaces. The light border is `#7a7a74`, not a lighter grey: `#8a8a85` on `#ebebe8` is 2.90:1 and fails the 3:1 bar.

#### Stripboard colours

The same four paper colours are used in both themes, with dark ink and a dark edge, plus a text label, so colour is never the only cue.

| Strip | Paper | Ink `#111111` on paper | Label on the strip |
|---|---|---|---|
| INT / DAY | `#ffffff` | 18.88:1 | "INT DAY" |
| EXT / DAY | `#fff3a6` | 16.75:1 | "EXT DAY" |
| INT / NIGHT | `#b9d3ff` | 12.43:1 | "INT NIGHT" |
| EXT / NIGHT | `#b8e6c1` | 13.60:1 | "EXT NIGHT" |

`--color-strip-edge` is `#111111` in both themes (18.88:1 on white paper), so an INT/DAY strip stays visible on the light theme's white page. Day-break rows use surface-2 and the theme's body text, not a paper colour. Category chips are pastel papers with `#111111` text and a one-letter code (Cast "C", Props "P", and so on) in both themes.

Breakdown categories (industry convention, editable): Cast, Background, Stunts, Vehicles, Props, Special effects, Wardrobe, Makeup and hair, Animals, Sound and music, Set dressing, Special equipment, Notes.

#### Density

Automatic. There is no density control in Settings. The rule is in `tokens.css` and updates live when the window is resized or the pointer type changes.

**Roomy** when the viewport is under 720 px, or when the primary pointer is coarse (`pointer: coarse`). Rows 44 px, tight rows 40 px, strip rows 44 px, padding 12 px / 16 px, gap 12 px, targets 44 px, body 16 px, small 14 px. This covers phones, most tablets, and a desktop window dragged narrow.

**Compact** when the viewport is 720 px or wider, and the primary pointer is fine with hover (`pointer: fine` and `hover: hover`). Rows 32 px, tight rows 28 px, strip rows 32 px, padding 6 px / 12 px, gap 8 px, targets 24 px (primary actions 32 px), body 14 px, small 12 px. This is a Windows laptop with a mouse or trackpad at a normal window size.

**Edge cases:**

| Case | What the media queries see | Result |
|---|---|---|
| Pixel 6, any orientation | width often under 720 px, `pointer: coarse` | Roomy, 44 px targets, bottom nav |
| Desktop window resized below 720 px | width < 720 px, even with a mouse | Roomy and bottom nav, live, no reload |
| Desktop window resized back to 1280 px with a mouse | width >= 720 px, `pointer: fine`, `hover: hover` | Compact again |
| Tablet in landscape, width 720 px or more | usually `pointer: coarse` | Roomy throughout, even when wide |
| Touch laptop (wide, trackpad plus a touch screen) | `pointer: fine`, `hover: hover`, `any-pointer: coarse` | Compact typography and list rows, but `--density-target` and `--density-strip` stay 44 px, so stripboard rows and buttons remain tappable |

Settings > Appearance shows a read-only line for the active mode (copy table above) so the change is visible when a window is resized.

#### Type, space, layout

- Fonts: `--font-ui: system-ui, "Segoe UI Variable", "Segoe UI", Roboto, sans-serif`. `--font-script: "Courier Prime"` (bundled, OFL) for script views and script PDFs.
- Type scale: 12, 14, 16, 20, 24, 32 px. Body uses `--density-font-body`. Tabular numerals in tables and totals.
- Spacing: 4, 8, 12, 16, 24, 32, 48. Radius: 4 controls, 8 panels. One shadow token for menus only.
- Layout: left nav (collapses to a bottom bar under 720 px), main area, right panel for details.

```
+------------------------------------------------------------------+
| Production Suite  Harvest Moon      Saved  [Save project file]   |
+----------+-------------------------------------+-----------------+
| Script   | 12  EXT. FARMHOUSE - DAY   1 2/8    | Scene 12        |
| Breakdown| ...script text with tags...         | Set: Farmhouse  |
| Strips   |                                     | Story day: 2    |
| Reports  |                                     | Elements (6)    |
| Call     |                                     |  C1 MAE (cast)  |
| Sides    |                                     |  P  Red umbrella|
| Contacts |                                     | Notes           |
| Settings |                                     |                 |
+----------+-------------------------------------+-----------------+
```

Mockups (example data, labelled as such): `mockups/stripboard-desktop-dark.png`, `mockups/stripboard-desktop-light.png`, `mockups/call-sheet-phone-roomy.png`.

### Supporters credits roll (UI)

Applies the same `ui-ux-spec` rules as the rest of section 6. The state matrix rows and copy are above; this is the behaviour.

- **Where.** Settings > About > Supporters opens a full panel (not a modal) with a heading, a count, a search field, a view toggle, and the roll or the list.
- **Two views of one list.** *Credits roll* (default when motion is allowed): centred film-style credits, newest names first, 60 px a second (`--credits-speed`), rows at `--density-row`, columns = floor(width / 220 px) so 3 on a 1280 px window and 1 on a phone. No gradient fades or glow (rule 16): the roll is clipped by a hard edge. It is drawn in at most 60 DOM rows and moves with a CSS transform, so 10,000 names cost nothing extra. *List*: alphabetical (`Intl.Collator`), letter headings A to Z and "#", windowed to about 60 rows.
- **Playing.** The roll starts when the panel opens (a user action) and stops itself after two passes. "Pause credits" is always visible and reachable by Tab. It pauses on hover, on keyboard focus inside the panel, while the search field has focus, and when the tab is hidden. It is capped at 3 minutes (3.4).
- **Search.** Typing switches to the list and filters on every keystroke (case and accent insensitive substring). Esc or "Clear search" clears it. Results are announced once, 300 ms after typing stops, in the polite live region.
- **Reduced motion.** With `prefers-reduced-motion: reduce` the roll never runs, "Play credits" and the toggle are not rendered, and the searchable list is the whole feature.
- **Screen readers.** The roll is `aria-hidden="true"` (it repeats the list). The list is a real `<ul aria-label="Supporters">`; the search is `role="search"` with a visible label.
- **Density.** Compact: 32 px rows, 3 columns. Roomy: 44 px rows, 1 column, search field 44 px high, bottom nav stays.
- **Names are text.** Rendered with `textContent`; never injected as HTML.

### Interaction and feedback
- Visible reaction under 100 ms; spinner after 1 s (shown at least 300 ms); percent after 10 s.
- Undo instead of confirm for every recoverable action. Confirm only "Delete project from this device" and "Replace script".
- Busy buttons keep their label ("Export call sheet PDF" + spinner) and ignore a second press.
- Theme and density changes apply in under 100 ms, with no spinner and no reload.

| Action | Key |
|---|---|
| Undo / redo | Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z too) |
| Save project file | Ctrl+S |
| Find scene or element | Ctrl+F |
| Next / previous scene | J / K (breakdown) |
| Tag selection as category 1 to 9 | 1 to 9 (breakdown, with text selected) |
| Pick up / drop strip | Space; arrows move; Esc cancels |
| Zoom stripboard | Ctrl+= / Ctrl+- |
| Add day break after focused strip | D |
| Open shortcuts list | ? |

Shortcuts appear in menus and tooltips. Focus starts on the main heading of each screen. Dialogs return focus to their trigger.

### Accessibility
- Target WCAG 2.2 AA.
- Icon-only controls and names: nav collapse "Collapse navigation"; strip handle "Move strip, scene 12"; remove tag "Remove tag Red umbrella"; zoom "Zoom in" / "Zoom out".
- Stripboard is a listbox with `aria-roledescription="strip"`; keyboard move announces "Scene 12 moved to day 2, position 3".
- Live region announces: saved, save failed, import result counts, tag added, strip moved, export saved, theme changed, layout changed to compact or roomy, update available, you are on the latest version.
- Call sheet HTML and PDFs: real headings, table header rows, reading order top to bottom. pdf-lib and pdfmake do not write tagged PDF, so the phone HTML is the accessible version (flag F7).
- Pointer targets use `--density-target`: 44 px in roomy mode and on touch laptops; 24 px minimum in compact mode, 32 px for primary actions.

### Platform conventions
- Windows 11, Edge or Chrome: Ctrl shortcuts, native file dialogs through File System Access, compact layout at a normal window size with a mouse, follows the system theme when Theme is System, works at 100 to 200% scaling.
- Pixel 6 on GrapheneOS, Vanadium or Chrome: installable PWA, roomy layout, 44 px targets, bottom nav, file save through the Android picker (Chrome 132 added File System Access on Android; test on Vanadium, flag F6).
- No Mac assumptions anywhere.

### UI acceptance checks
- [ ] Each cell of the state matrix has a Playwright test with a fixture (empty IndexedDB, slow mock, failing mock) and a screenshot in dark and light.
- [ ] Primary flow from import to call sheet PDF completes with keyboard only.
- [ ] axe-core via `@axe-core/playwright`: 0 serious or critical on every screen, both themes, and in both compact and roomy density.
- [ ] Narrator on Windows reads the strip handle as "Move strip, scene 12, button".
- [ ] `npm run check:tokens` finds 0 hex, px or font-name literals outside `tokens.css` and `print-tokens.ts`.
- [ ] `npm run check:contrast` confirms every pair in the contrast tables above, in both themes, including strip ink on each paper and the light-theme accent text `#8a4b00` on `#ffffff`, `#f5f5f3` and `#ebebe8` (all >= 4.5:1). It fails if `#ffb454` is used as text on a light surface.
- [ ] Theme follows the device: with Theme set to System, flipping the OS or the Playwright `colorScheme` updates the `data-theme` attribute without a reload. Light and Dark options pin that theme even when the OS disagrees.
- [ ] Density switches correctly and live:
  - 1280 px wide, `pointer: fine`, `hover: hover`: compact, 32 px rows, 24 px minimum targets.
  - 360 px wide: roomy, 44 px targets, bottom nav.
  - Resizing the same session from 1280 px to 360 px and back switches both ways with no reload.
  - 1280 px wide, `pointer: coarse` (tablet landscape): roomy throughout.
  - 1280 px wide, `pointer: fine`, `hover: hover`, `any-pointer: coarse` (touch laptop): compact lists, 44 px strip rows and 44 px targets.
- [ ] UI strings match the copy table (`npm run check:copy` diffs `src/ui/copy.ts` against this table).
- [ ] At 360 px wide and at 200% zoom, no screen scrolls sideways except the stripboard.
- [ ] Swapping `tokens.css` for a test palette changes the app look with no other file edited, and PDF golden checks still pass unchanged.
- [ ] PDF output is black on white in both app themes, and the two theme screenshots of the same PDF are pixel-identical.
- [ ] "Check for updates" against a fixture `version.json` with a higher version shows "Update available: {version}." with "Get it from your purchase" linking to `buyerUrl` and "Get the source" linking to `sourceUrl`. No project file is read or written.
- [ ] The same check against a matching version shows "You're on the latest version, {version}."
- [ ] A manual check with the network blocked shows "You're offline. Try again when you're online." An automatic check in the same state is silent.
- [ ] With the automatic toggle on, a second check inside 24 hours does not fetch. After 24 hours (mocked clock) it fetches once.
- [ ] The app never requests `api.github.com` or any Polar URL (`check:network` or a Playwright route log).
- [ ] In any copy served with a service worker (launcher origin, `npm run preview`), a waiting worker shows "Update ready. Reload to update.", flushes autosave, and does not reload during an export.
- [ ] Supporters, 10,000 synthetic names: the list view renders at most 60 rows, the roll at most 60 rows, and a search keystroke returns in under 50 ms (Playwright performance marks).
- [ ] Roll length: 1,000 names at 1280 px lasts 180 seconds plus or minus 5%; 10,000 names at 1280 px still lasts at most 180 seconds and ends with "...and {n} more. Search for any name."; at 360 px the roll shows at most 250 names.
- [ ] `prefers-reduced-motion: reduce`: no animation runs, no "Play credits" button, the list is shown. Without it, "Pause credits" works with the keyboard, and focus inside the panel pauses the roll.
- [ ] The roll is `aria-hidden`, the list is keyboard-reachable, and axe reports 0 serious or critical on the Supporters panel in both themes and both densities.
- [ ] A fixture name such as `<img src=x onerror=alert(1)>` shows as inert text, and a name with a right-to-left override is rejected by the publish script.
- [ ] Supporters offline: with a cached list the panel shows it with "Showing the list from {date}. You're offline."; with no cache it shows the bundled snapshot.
- [ ] `supporters.json` is fetched only when `supporters.updated` is newer than the cache, never when the automatic toggle is off (a manual check may fetch it), and never more than once in 24 hours on the automatic path.
- [ ] Demo build: every save, import, open, export and update-check control is disabled with the tooltip; IndexedDB has no entries after a session; no service worker is registered; no manifest link is present.
- [ ] After a simulated app upgrade, opening a `formatVersion` 1 fixture still migrates only in memory and does not write the file until Save.

## 7. Acceptance checks (functional)

Global:
- [ ] **G1 (CO-03).** No code path has a user, seat, account or login concept. `rg -i "seat|login|signup|account" src` returns only copy about the device contacts library.
- [ ] **G2 (decision 15).** No licence key exists. `rg -i "license key|licence key|license-keys|activation_id"` returns no app source matches. There is no Settings field for a key, and templates plus the sample project are available without a purchase.
- [ ] **G3.** Offline: after the PWA is installed from the launcher origin, Wi-Fi off on Windows (and on Linux in CI), the full core flow passes. Also tested with the launcher closed. On the Pixel, the exported phone call sheet HTML opens in airplane mode and makes 0 network requests. There is no required test of a phone-installed app in the MVP.
- [ ] **G4.** `npm run check:licenses` passes: every production dependency is MIT, ISC, BSD-2/3-Clause, Apache-2.0, OFL-1.1, 0BSD or AGPL/GPL-3.0-compatible. Anything else fails the build.
- [ ] **G5.** Network test: with all outside hosts blocked, no request is attempted until the user presses a lookup, weather or "Check for updates" button, except a single GET of `version.json` (and, when the manifest says it changed, one GET of `supporters.json`) when the automatic daily check is due. Those GETs are skipped when the toggle is off or when a check ran in the last 24 hours. The launcher itself makes no outside request.
- [ ] **G6 (launcher).** Automated on Linux x64 and Linux arm64, and run by hand on Windows 11: it listens on `127.0.0.1:8742` only; `Host: localhost:8742` returns the app; `Host: 127.0.0.1:8742` redirects to `localhost:8742`; any other `Host` gets 421; a second copy opens the browser and exits 0; another program on the port gives the "Port 8742 is in use" message and exit 1; `.js` is served as `text/javascript`; `sw.js` is `no-cache`. Until there is revenue, no signature check. After signing is switched on, Windows builds also pass `signtool verify`. Mac builds have no CI run; they are cross-compiled only.
- [ ] **G7 (demo).** The demo build passes the demo UI check above and contains no code path that writes a project or a file.
- [ ] **G8 (supporters publish).** Unit tests for `scripts/supporters-publish`: filter rejections, blocklist look-alike matches go to pending, `hidden.txt` wins, output sorted and valid, duplicates removed by order id only, no email or order id in `supporters.json`.
- [ ] **G9 (release zips).** CI builds five platform zips plus `source-vX.Y.Z.zip` and a top-level `SHA256SUMS.txt`. Each platform zip contains exactly: the launcher for that platform (`Production Suite.exe` on Windows, `production-suite` on Linux and Mac), `README.txt` for that platform, an inner `SHA256SUMS.txt`, `static-site/`, `docs/self-host.md`, `LICENSE`, `THIRD_PARTY.md`. Until there is revenue the binaries are unsigned. A script checks the contents and the sums. GitHub Releases for the tag hold the source zip only, no launcher binaries.

Core pipeline (tests in `tests/e2e/core.spec.ts` with fixture scripts):
- [ ] Fountain fixture (a script Micah owns, or a public-domain script) imports with the expected scene count and speaking roles.
- [ ] FDX fixture with TagData imports every tag into elements.
- [ ] Text-layer PDF fixture imports with at most 2 report issues per 10 pages; a scanned PDF fixture shows the no-text message.
- [ ] Eighths: for the fixture, every scene's eighths matches a hand-counted table within 1/8, and page count matches the PDF the app renders.
- [ ] Locking the script and inserting a scene after 12 numbers it 12A.
- [ ] Editing a tagged line keeps the tag; deleting the tagged words marks the highlight lost and lists it.
- [ ] Drag and keyboard moves put a strip in the same place; day totals update in under 100 ms for 200 strips.
- [ ] Sort strips by set then undo restores the exact previous order.
- [ ] One-liner, shooting schedule and DOOD PDFs match golden images (pixel diff under 0.1%) and their CSVs match golden files.
- [ ] Sides for day 1 contain exactly the scenes on day 1; other scenes on those pages are struck through.
- [ ] Call sheet for day 1 auto-fills scenes, cast with cast IDs, locations, and the general call.
- [ ] A per-person cast export with "For cast" on contains no crew phone numbers (text search of the PDF).
- [ ] Phone call sheet HTML is under 300 KB, makes 0 network requests, and passes axe with 0 serious or critical.
- [ ] Save, close the browser, reopen: the project is on Home; Open the `.avps` in a fresh profile: identical `project.json`.
- [ ] Every format fixture in `tests/fixtures/` opens; a file with `formatVersion` one higher shows the newer-version message.

After the cut line: each stage ends with its own checks in the build prompt.

## 8. Out of scope for the MVP

From the roadmap: every row marked Later (68), Blocked (1: CS-14 SMS) and Won't do (7: PA-04 accounts, PA-08 enterprise, PA-09 plans and billing, PA-10 cloud hosting, CO-22 PDF annotation, CO-23 expenses, NW-13 Tauri installers). Specifically not built:
- in-app email or SMS, share links, confirmations, tracking;
- teammates, comments, sync, hosted anything;
- the bundled local model (NW-12) and any model download;
- revision colours, watermarked script PDFs (SW-04), mood boards, lookbooks, budgets, calendars, task boards;
- Movie Magic files, Universal Schedule Standard export;
- OCR of scanned PDFs;
- merging a revised script from a second file (in-app editing keeps tags; replacing the whole script is a fresh import with a warning);
- a free public hosted copy of the app (the site hosts a read-only demo only, decision 17), a supported phone app (decision 21), macOS notarization or Apple signing, a Microsoft Store listing, Windows arm64, a universal Mac binary, and in-app payment;
- bring-your-own AI key, Ollama or any OpenAI-compatible endpoint, AI cost estimates, and in-app AI data-policy notices (CO-01, CO-04, NW-03, NW-04). Cut from the MVP, decision 14. The rules estimator stays.

## 9. Borrowed from (prior art and reuse)

Stars and licences read on 3 Dec 2026 from the GitHub API and the repo's own LICENSE file. "Last commit" is the newest commit on the default branch, Eastern Time. Effort is an estimate.

### 9.1 Code we reuse

| Repo | Stars | Last commit | Licence (from file) | Borrow (exact files) | Into | Effort | AGPL-3.0 OK? |
|---|---|---|---|---|---|---|---|
| [piersdeseilligny/betterfountain](https://github.com/piersdeseilligny/betterfountain) | 457 | 11 Sep 2026 | MIT, (c) 2018 Piers Deseilligny | `src/afterwriting-parser.ts` (`parse`, `regex`, `lexer`), `src/token.ts`, `src/pdf/liner.ts` (`Liner`), `src/scenenumbering.ts` | `import/fountain.ts`, `paginate/liner.ts`, scene numbering | Medium: strip `vscode` imports and config loader | Yes |
| [ifrost/afterwriting-labs](https://github.com/ifrost/afterwriting-labs) | 280 | 24 Sep 2024 | **No LICENSE file.** MIT stated in README and `package.json`, (c) 2015-2020 Piotr Jamróz | `js/utils/print-profiles.js` (Letter and A4 layout numbers), `js/utils/converters/finaldraft.js` (paragraph mapping, reference) | `paginate/profiles.ts` | Quick | Yes, with the README MIT text copied into `THIRD_PARTY.md` (flag F3) |
| [wildwinter/screenplay-tools](https://github.com/wildwinter/screenplay-tools) | 29 | 18 Nov 2026 | MIT, (c) 2024 Ian Thomas | `javascript/src/fdx/parser.js` (`FDXParser`), `javascript/src/fdx/writer.js` | `import/fdx.ts`, `export/fdx.ts` | Medium: add TagData reading, which it lacks | Yes |
| [nachobust/FilmOrganizer](https://github.com/nachobust/FilmOrganizer) | 2 | 17 Nov 2026 | MIT, (c) 2026 nachobust | `src/rules-dictionary.ts` (`CATEGORY_TERMS`, `RISK_TERMS`, `CAPS_STOPWORDS`, `NAME_TITLES`), `src/pdf-import.ts` (`parsePDF`, `parasFromLayout`), `src/rules.ts` (`ruleSuggestions`, reference), `src/callsheet.ts` (`buildCallSheet`, `scheduleConflicts`, reference) | `estimate/dictionary.ts`, `import/pdf.ts` | Quick to medium | Yes. Its sample `public/samples/The Lighthouse Keeper.fdx` may be a test fixture if Micah confirms its terms (F3) |
| [sthielmann/Call-Sheet-Tool](https://github.com/sthielmann/Call-Sheet-Tool) | 2 | 24 Aug 2026 | MIT, (c) 2026 Spencer Thielmann | `export-layout.js` (call sheet column layout, reference); `sun-weather.js` Nominatim pacing (1.1 s interval) | `net/nominatim.ts` | Quick | Yes. **Do not copy its Open-Meteo use**: Open-Meteo is free only for non-commercial use (project.md 2.5) |
| [jonnygreenwald/fountain-js](https://github.com/jonnygreenwald/fountain-js) | 50 | 13 Nov 2023 | MIT, (c) 2020 Jonny Greenwald, Matt Daly | `src/rules.ts` regexes as a cross-check | tests only | Quick | Yes. Fallback parser if the betterfountain port stalls |

### 9.2 Libraries used as dependencies

| Library | Stars | Last commit | Licence (from file) | Used for | AGPL-3.0 OK? |
|---|---|---|---|---|---|
| [Hopding/pdf-lib](https://github.com/Hopding/pdf-lib) | 8,707 | 11 Nov 2021 | MIT | script PDF, sides, `copyPages` from an imported PDF | Yes. **Stale since 2021** (flag F4) |
| [bpampuch/pdfmake](https://github.com/bpampuch/pdfmake) | 12,373 | 2 Dec 2026 | MIT (GitHub shows NOASSERTION; the file is MIT) | reports and call sheet tables | Yes |
| [mozilla/pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`) | 54,236 | 3 Dec 2026 | Apache-2.0 | PDF import text with positions | Yes (Apache-2.0 is GPLv3-compatible); keep its notice |
| [jakearchibald/idb](https://github.com/jakearchibald/idb) | 7,448 | 6 Oct 2026 | ISC | IndexedDB autosave and backups | Yes |
| [GoogleChromeLabs/browser-fs-access](https://github.com/GoogleChromeLabs/browser-fs-access) | 1,596 | 17 Nov 2026 | Apache-2.0 | open and save with download fallback | Yes |
| [101arrowz/fflate](https://github.com/101arrowz/fflate) | 3,120 | 15 May 2026 | MIT | `.avps` zip, per-person export zip | Yes |
| [clauderic/dnd-kit](https://github.com/clauderic/dnd-kit) | 17,908 | 31 Oct 2026 | MIT | stripboard drag with `KeyboardSensor` | Yes |
| [vite-pwa/vite-plugin-pwa](https://github.com/vite-pwa/vite-plugin-pwa) | 4,319 | 1 Dec 2026 | MIT | manifest, service worker, update prompt | Yes |
| [GoogleChrome/workbox](https://github.com/GoogleChrome/workbox) | 13,073 | 2 Sep 2026 | MIT | used by vite-plugin-pwa | Yes |
| [quoteunquoteapps/CourierPrime](https://github.com/quoteunquoteapps/CourierPrime) | 191 | 5 Dec 2019 | OFL-1.1 | script font in views and PDFs | Yes; ship `OFL.txt` |

React, TypeScript, Vite, zod, Vitest, Playwright and `@axe-core/playwright` are also used. Their licences are checked by `check:licenses` in step 0.1, not asserted here.

Considered, not chosen: [parallax/jsPDF](https://github.com/parallax/jsPDF) (31,322 stars, MIT; pdf-lib copies pages and pdfmake does tables, which covers both needs), [dexie/Dexie.js](https://github.com/dexie/Dexie.js) (14,700, Apache-2.0; the one-document design needs no query layer), [automerge/automerge](https://github.com/automerge/automerge) (6,770, MIT; no multi-user in the MVP), [Guernsey-Creative/screenplay-js](https://github.com/Guernsey-Creative/screenplay-js) (2, MIT, last commit 26 Jan 2022), [mattdaly/Fountain.js](https://github.com/mattdaly/Fountain.js) (270, MIT, last commit 11 Apr 2015), [nyousefi/Fountain](https://github.com/nyousefi/Fountain) (691, MIT, 31 Mar 2015; the syntax reference).

### 9.3 Reference only, no code copied

| Repo | Stars | Last commit | Licence (from file) | Why look | Note |
|---|---|---|---|---|---|
| [story-apps/starc](https://github.com/story-apps/starc) | 439 | 2 Dec 2026 | GPL-3.0 | breakdown and stats ideas | GPL-3.0 can combine with AGPL-3.0, but copy nothing to keep notices simple |
| [trelby/trelby](https://github.com/trelby/trelby) | 355 | 21 Oct 2025 | **Conflicting:** LICENSE file is GPL-2.0; `setup.cfg` says GPL-3.0-or-later | pagination rules | Do not copy. GPL-2.0-only is incompatible with AGPL-3.0 |
| [Wraparound/wrap](https://github.com/Wraparound/wrap) | 67 | 3 Aug 2026 | GPL-3.0 | Fountain to PDF in Go | README says not maintained |
| [opengateapp/opengate](https://github.com/opengateapp/opengate) | 2 | 3 Nov 2026 | GPL-3.0 | closest feature set | competitor |
| [koosoli/OpenShotDesigner](https://github.com/koosoli/OpenShotDesigner) | 51 | 3 Dec 2026 | GPL-3.0-or-later (new since project.md said "no standard licence") | shot list ideas | update project.md 2.2 |
| [ChrisTempel/CineSched](https://github.com/ChrisTempel/CineSched) | 15 | 6 Oct 2026 | GPL-3.0 (new since project.md said "not detected") | FDX scheduling on macOS | update project.md 2.2 |
| [McGoose/OSFPM](https://github.com/McGoose/OSFPM) | 3 | 2 Dec 2026 | AGPL-3.0 | self-host ideas for later | compatible |
| [nanashi86/DraftLine](https://github.com/nanashi86/DraftLine) | 2 | 1 Dec 2026 | MIT | breakdown to budget | competitor |
| [ggvfx/film-breakdown-assistant](https://github.com/ggvfx/film-breakdown-assistant) | 10 | 5 Apr 2026 | MIT | Python parser and Ollama client, for the AI stage | |
| [UniversalScheduleStandard](https://github.com/UniversalScheduleStandard/UniversalScheduleStandard) | 19 | 13 Jun 2026 | CC BY 4.0 (LICENSE.md) | field names for strips and days | attribute if its terms are adopted; export is Later |

No repo above is no-licence or non-commercial, except the afterwriting LICENSE-file gap (F3). Open-Meteo's non-commercial terms rule out that API.

### 9.4 Attribution

`THIRD_PARTY.md` lists each copied file with its source URL, commit hash, licence and copyright line. Copied files keep their header comment: `// Adapted from <repo>/<path> at <commit>, MIT, (c) <holder>`. The About screen links to `THIRD_PARTY.md` and shows "Map data (c) OpenStreetMap contributors" when a lookup was used.

### 9.5 Packaging references (checked 3 Dec 2026, none bundled by default)

| Project | Stars | Last push | Licence (from file) | Note |
|---|---|---|---|---|
| [static-web-server/static-web-server](https://github.com/static-web-server/static-web-server) | 2,426 | 3 Dec 2026 | LICENSE-MIT and LICENSE-APACHE both present (GitHub shows Apache-2.0) | Fallback (a2). Windows x64 zip 3.11 MB at v2.44.3 |
| [svenstaro/miniserve](https://github.com/svenstaro/miniserve) | 8,199 | 1 Dec 2026 | MIT | Fallback (a2). Windows x64 exe 2.19 MB at v0.35.0 |
| [caddyserver/caddy](https://github.com/caddyserver/caddy) | 79,911 | 2 Dec 2026 | Apache-2.0 | 18.4 MB Windows zip, too large for this job |
| [tauri-apps/tauri](https://github.com/tauri-apps/tauri) | 113,498 | 3 Dec 2026 | LICENSE-MIT and LICENSE-APACHE-2.0 both present | Option (b). Reverses NW-13 |

The launcher is our own code (`launcher-prototype/main.go` in this packet). It links only the Go standard library, which is BSD-3-Clause; copy Go's `LICENSE` into `THIRD_PARTY.md` because the library is linked into the exe.

## 10. Stage plan and cut line

| Stage | What lands | Roadmap rows | Estimate (part-time) |
|---|---|---|---|
| 0 | Repo, licence checks, tokens, app shell, PWA offline and update prompt | CO-11, NW-07 | 2 to 3 days |
| 1 | Project model, commands, undo, autosave, `.avps` file, migrations, JSON bundle | PA-01, NW-05, NW-01 (part) | 3 to 4 days |
| 2 | Import Fountain, FDX with tags, TXT, PDF; report; numbering; pagination and eighths | SW-05, SW-07, SW-10, CO-02, CO-05, NW-06, SC-07, NW-11 (part) | 5 to 7 days |
| 3 | Breakdown, categories, cast IDs, tagging, elements manager, estimator, CSV | BD-01 to BD-12, NW-11 | 4 to 6 days |
| 4 | Stripboard, day breaks, banners, boneyard, auto-order, versions | SC-01 to SC-09, SC-14 | 4 to 6 days |
| 5 | PDF engine, script PDF, breakdown reports, one-liner, schedule, DOOD, sides | SW-08 (PDF), BD-14, SC-10, SC-12, NW-09 | 4 to 6 days |
| 6 | Contacts, locations, call sheet builder, weather, hospital, PDFs, phone HTML, privacy | CL-02, CL-05, CL-06, CS-01 to CS-12 | 4 to 6 days |
| **Cut line** | **Core done: run Micah's first shoot on stages 0 to 6.** 48 of 66 MVP rows | | **about 3 to 5 weeks** |
| 7 | StudioBinder CSV import, contacts CSV and library, Fountain and FDX export, full export | NW-08, CL-01, CL-03, SW-08, NW-01 | 4 to 5 days |
| 8 | Script editor with preview, helpers, title page, snapshots | SW-01, SW-02, SW-03, SW-06, SW-09 | 5 to 7 days |
| 9 | Shot lists, shot tagger, storyboards, their exports | SL-01 to SL-06, SV-01 to SV-05 | 5 to 7 days |
| 10 | Check for updates, About, licences, network page, templates and sample project, Supporters (roll, list, search, cached `supporters.json`), `scripts/supporters-publish`, release docs | operator layer | 4 to 6 days |
| 11 | Launcher for Windows, Linux (x64 and arm64) and Mac (arm64 and amd64, with disclaimer), unsigned Windows install copy, release zips and checksums, self-host guide, demo build. Signing job present but off until revenue | operator layer | 4 to 6 days |
| | **Full MVP** | 64 rows built + 2 n/a by design | **about 8 to 12 weeks** (the AI cut saved about a week; stage 11 and the supporters work add about a week; signing waits for revenue) |

If the core runs late, cut inside it in this order: PDF import (keep Fountain and FDX), weather lookup (keep manual), hospital lookup (keep manual), schedule versions (SC-09 moves after the cut line).

## 11. Spec defaults (not confirmed by Micah; he can change any)

1. Settings > Appearance offers System / Light / Dark, with System the default, so the device setting is followed unless the user pins a theme.
2. `.avps` zip containing `project.json` (not SQLite).
3. Contacts default to "Name and role" on call sheets.
4. Model A at v1.0.0 (decisions 17, 22, and 23): source stays free; the hosted app and preview binaries are free only during v0.x; official builds are the Indie Founder Build ($19.99 launch, then $29) and the Studio Backer Pack ($89), each with a 30-day refund. The public site is an interactive sandbox, not a full hosted copy. Studio Cloud Sync ($15/month per studio) waits until paying users ask.

5. US Letter default, A4 in settings.
6. Weather from the US National Weather Service only; manual elsewhere.
7. Working domain: `productionsuite.addvaluestudios.com`, for the landing page, docs, demo, `version.json` and `supporters.json`, pending confirmation that Micah owns addvaluestudios.com and can add DNS (see Q2).
8. Supporter credits: the roll, search, fetched list and Polar fields remain Idea Refiner's default design (3.4). Name approval and the checkout disclosure are decision 19.
9. Automatic update checks default to on, at most once a day.
10. Official paid builds are Windows x64, Linux x64 and Linux arm64. Mac arm64 and Mac amd64 ship with an "untested, unsupported" disclaimer (decision 20). Linux arm64 is included because cross-compilation and CI on `ubuntu-24.04-arm` cost almost nothing.
11. Fixed launcher port 8742, host `localhost`.
12. The credits roll is capped at 3 minutes; the list and search always show everyone.
13. Windows (and all other) binaries ship unsigned until there is revenue (decision 18). Azure Artifact Signing Basic starts then, not before the first sale.
14. No phone support in the MVP (decision 21). Cast and crew still get PDFs and the phone call sheet page. `static-site/` and `docs/self-host.md` stay as an unsupported documented option. Roomy density tokens stay.

## 12. Flags

- **F1 (resolved).** The Page marked CO-01, CO-04, NW-03 and NW-04 as MVP. Micah said: "Cut BYO AI key and Ollama from the MVP." They are post-MVP. The rules estimator stays.
- **F2 (removed).** There is no licence key and no Polar API call from the app. Polar seller approval remains a pre-launch checklist item.
- **F3. Licence gaps.** afterwriting has no LICENSE file (MIT only in README and `package.json`). The FilmOrganizer sample FDX is in an MIT repo but its script text's terms aren't stated.
- **F4. pdf-lib is stale** (last commit Nov 2021). It works, but step 5.1 wraps it behind `pdf/engine.ts` so a fork or pdfmake can replace it.
- **F5. StudioBinder CSV columns are undocumented.** Its help pages only say "Export CSV". Micah said: "I don't have a StudioBinder account for CSV exports." NW-08 is built from public help articles plus the guessed example fixtures in `fixtures/`. Each fixture file is labelled as guessed, not a verified export. A real export, if one arrives later, replaces the fixture as the source of truth.
- **F6. Pixel file saving.** There is no phone support in the MVP (decision 21). The exported phone HTML must still work on the Pixel. If a buyer uses the unsupported self-host path, Chrome 132 brought File System Access to Android; Vanadium on GrapheneOS is Chromium-based but untested here, and the download fallback covers it either way.
- **F7. Tagged PDF.** Neither PDF library writes tagged (screen-reader) PDF. The phone HTML call sheet is the accessible version.
- **F8. Trademark.** The name is locked, but project.md 5.4 rates "Add Value Production Suite" as caution in classes 9 and 42 (ADDVALUE, USPTO 79449935). Use TM; the lawyer review in decision 11 covers it.
- **F9. CS-06 "send a test to yourself"** contradicts decision 4 (no in-app sending). Built as preview only.
- **F10. CL-03 "account-wide contacts"** has no accounts to attach to. Built as a contacts library on the device.
- **F12 (resolved, decision 18).** Conflict with NW-13 and decision 10. Micah said: "Defer until revenue." Idea Refiner's reading, which they told him and he can correct: allow the small exe now, defer Azure signing until revenue, ship unsigned, and include SmartScreen "More info, then Run anyway" instructions. The launcher is allowed. It is not Tauri and not a wrapper. Option (b) stays out. Signing is a START-HERE item for when there is revenue.
- **F13. AGPL cannot stop redistribution.** Under AGPL, buyers may share the launcher or host the app. Model A is about convenience, a ready-to-run build, support and credit, not scarcity.
- **F14. Signing and SmartScreen.** Builds ship unsigned until there is revenue (decision 18). Microsoft describes an unsigned file as a "strong SmartScreen block", and enterprises may block it entirely. Some Windows 11 setups may offer no "Run anyway" path. The install copy covers the usual More info, then Run anyway steps, the SHA-256 check, and what to do if there is no bypass. After signing starts, even signed files can warn until reputation builds. Certum Open Source and SignPath Foundation are still not a safe fit for a paid build.
- **F15.** Removing a supporter name: names can linger in git history of `SUPPORTERS.md`, in offline caches, and in the snapshot bundled in older builds. Decision 19 confirms the checkout text says removed names can remain in older copies and GitHub history. Removal from the live list takes minutes plus up to one daily check.
- **F16. Installed PWA without the server is an assumption.** The service worker should serve the app offline without the launcher running. The step 11.1 spike proves it on Windows 11 before the README promises it.
- **F17. Launcher is untested on Windows and Mac.** The prototype's behaviour is tested on Linux and it cross-compiles to Windows x64 (6.8 MB) and to the other release targets, but it has not run on Windows or on a Mac. Linux arm64 will be CI-tested, not hands-on tested by Micah.
- **F18. SmartScreen copy is unverified on a real PC.** The Windows install copy uses Microsoft's published "More info" then "Run anyway" wording. The 11.1 spike on Micah's laptop must confirm it and correct the README if the screen differs.

- **F11. Project.md 2.2 is out of date** for OpenShotDesigner and CineSched, which now carry GPL-3.0 licences.

## 13. Open questions for Micah

Answered, 3 December 2026, and recorded as decisions 13 to 21 or as defaults below. Micah's words only, as relayed by Idea Refiner:

- Look: "Follow the device's light/dark setting, with both themes designed." And: "Compact on desktop, roomy on phone automatically." (decision 13)
- AI: "Cut BYO AI key and Ollama from the MVP." (decision 14)
- Source, the build, updates, keys, templates: "Source is on GitHub and they can build it for free or they can buy the build from me. Updates are free and can be received by any build. (Check for updates should be a feature) No licence key. Templates are in every build. Where would I put a supporter credit?" (decision 15). The credit placement in section 3.1 is a default, not a confirmation.
- Support: "Support: GitHub Discussions plus email, reply within 3 business days is OK." (decision 16)
- First shoot: "First test shoot: not picked yet." Still open (Q1).
- Test files: "I can share a script I own; I don't have a StudioBinder account for CSV exports." The script will come later. CSV work uses guessed fixtures (F5).
- Domain: "Would a .productionsuite subdomain of addvaluestudios work?" Working domain set; confirm ownership (Q2).
- Polar: "Polar: no account yet." Pre-launch item, not a product decision.
- Model: "A. What happens if 1,000 people opt in for the supporter credit? where and how would that be displayed? Are such credits used on other sites?" (decision 17). "A" is Micah's choice. The Aseprite-model reading is Idea Refiner's. His three questions about the credit are answered in 3.4.
- Windows program: "Defer until revenue." (decision 18). Idea Refiner's reading, which they told him and he can correct: allow the small exe now, defer Azure signing until revenue, ship unsigned, and include SmartScreen "More info, then Run anyway" instructions. F12 is resolved on that reading.
- Phones: "Why wouldn't a web app work on a phone?" Then: "OK, no phone support in the MVP." (decision 21).
- Supporter approval and disclosure: "Yes, I approve each name before it's published, and checkout says removed names can remain in older copies and GitHub history" (decision 19).
- Platforms: "Windows and Linux, Mac with disclaimer" (decision 20). Linux arm64 is included as an official build for the reasons in 3.1.

Still open:

1. **First test shoot, and the support email.** The shoot is not picked yet; its date sets the deadline for the core. Which email address should be published for support?
2. **Domain.** Working domain: `productionsuite.addvaluestudios.com`. Please confirm you own addvaluestudios.com and can add the DNS record.
3. **Test script.** Drop a script you own (Fountain, Final Draft or PDF) into the fixtures folder when you have it.
4. **Polar.** No account yet. Create it and get approval as a solo US seller before the first sale. Attach a File Downloads benefit only (no License Keys benefit), plus the two optional supporter checkout fields and the checkout disclosure in 3.4.

## Appendix A. Roadmap coverage

66 MVP rows, after decision 14: 48 land in the core (stages 0 to 6), 16 after the cut line (stages 7 to 11), 2 are n/a by design with a check (CO-03, NW-02). 5 of those rows still carry a flag. StudioBinder rows in the MVP stay 54 of 110. Four former MVP rows (CO-01, CO-04, NW-03, NW-04) moved to post-MVP and are listed at the end. Step numbers refer to `grok-build-prompt.md`.

| ID | Feature | Step | Note |
|---|---|---|---|
| SW-01 | Formatting helpers: dual dialogue, intercuts, montages, character rename, find | 8.1 |  |
| SW-02 | Title page designer | 8.2 |  |
| SW-03 | Text colour, keyboard shortcuts, autosave settings | 8.1 | Autosave is always on (1.2); the setting is the save-reminder interval. |
| SW-05 | Migration from WriterDuet | 2.2 | Covered by FDX and Fountain import; WriterDuet exports both. |
| SW-06 | Screenplay editor with auto-formatting (scene headings, action, character, dialogue, parentheticals, transitions) | 8.1 | Fountain text editor with live formatted preview. |
| SW-07 | Script import: PDF, Final Draft FDX, Fountain, TXT | 2.2, 2.3 | Flag: PDF import reads text-layer PDFs only. Scanned PDFs get an error, no OCR. |
| SW-08 | Script download and export (PDF, FDX, Fountain) | 5.1, 7.3 | PDF in the core; Fountain and FDX export after the cut line. |
| SW-09 | Revision history: save, restore, preview and compare drafts | 8.3 | Local snapshots inside the project file. |
| SW-10 | Lock script; automatic and manual scene numbering (A-scenes, omitted) | 2.5 |  |
| BD-01 | Custom element categories; tag one element in several categories | 3.1 |  |
| BD-02 | Automatic cast IDs for speaking characters; update cast ID numbers | 3.2 |  |
| BD-03 | Tag elements not written in the script; add elements manually | 3.3 |  |
| BD-05 | Scene notes in the breakdown | 3.4 |  |
| BD-06 | Assign shoot locations and sets to scenes | 3.4 |  |
| BD-07 | Add, omit and restore scenes; view omitted scenes | 3.4 |  |
| BD-08 | Prep and shoot time estimates; story days | 3.4 |  |
| BD-09 | Elements CSV export | 3.7 |  |
| BD-10 | Search and filter scenes and elements; breakdown keyboard shortcuts | 3.5 |  |
| BD-11 | Select-and-tag elements in industry breakdown colours | 3.1, 3.3 | Colour is never the only cue: each tag also shows its category letter. |
| BD-12 | Elements manager: profile per element, notes, scenes it appears in, merge, bulk rename | 3.5 |  |
| BD-14 | Breakdown sheets, summary, element list and character list reports (filtered PDFs) | 5.2 |  |
| SC-01 | Banners for meals and company moves | 4.2 |  |
| SC-02 | Boneyard for unscheduled or archived strips | 4.2 |  |
| SC-03 | Schedule without a screenplay (manual strips) | 4.1 |  |
| SC-05 | Edit scene details and tag cast from the stripboard; bulk-assign locations and cast | 4.3 |  |
| SC-06 | Stripboard zoom and keyboard shortcuts | 4.3 |  |
| SC-07 | Page counts in eighths and day totals | 2.6, 4.3 |  |
| SC-08 | Auto-order strips by set, INT/EXT, day/night and cast | 4.4 |  |
| SC-09 | Multiple schedule versions | 4.5 |  |
| SC-10 | Reports: one-liner, shooting schedule, Day Out of Days (PDF and CSV) | 5.3 |  |
| SC-12 | Script sides by scene, character, set or shoot day (print-ready PDF the user emails or prints) | 5.4 |  |
| SC-14 | Stripboard: drag scene strips into days with day breaks | 4.2 | Keyboard move as well as drag. |
| CS-01 | Individual and bulk call times | 6.3 |  |
| CS-02 | Weather on the call sheet | 6.4 | NWS, US only; manual entry elsewhere or offline. |
| CS-03 | Department notes, production notes, agenda, bulletin board, hyperlinks | 6.3 |  |
| CS-06 | Preview for desktop, mobile and email; send a test to yourself | 6.5 | Flag: preview only. "Send a test to yourself" is dropped because in-app sending is out (decision 4). |
| CS-07 | PDF download and print (user emails or prints it; no in-app sending) | 6.5 |  |
| CS-09 | Shoot locations with map, parking and nearest hospital | 6.2 | Manual entry first; optional one-click Nominatim lookup. |
| CS-11 | Mobile call sheet page that recipients open without an account | 6.6 |  |
| CS-12 | Call sheet builder, auto-filled from the schedule day | 6.3 |  |
| SL-01 | Shot list without a screenplay | 9.1 |  |
| SL-02 | Reorder, move, duplicate and colour-code shots; custom lists and groups | 9.1 |  |
| SL-03 | Shot images: upload, bulk upload, transfer from storyboard | 9.3 |  |
| SL-05 | Shot list PDF and CSV export | 9.5 |  |
| SL-06 | Shot list from script lines (shot tagger) with preset shot specs | 9.2 |  |
| SV-01 | Upload and bulk-upload frame images; transfer from mood board | 9.3 | Flag: "transfer from mood board" needs mood boards, which are Later. Upload and bulk upload only. |
| SV-03 | Storyboard PDF and CSV export | 9.5 |  |
| SV-05 | Storyboard frames per scene, tagged from script lines | 9.4 |  |
| CL-01 | Contacts CSV import and export; PDF crew list (watermark optional) | 7.2 | Watermark on the crew list PDF is optional text in the footer. |
| CL-02 | Custom company and project departments and crew roles | 6.1 |  |
| CL-03 | Account-wide contacts reused across projects | 7.2 | Flag: no accounts, so "account-wide" means a contacts library on this device, reused across projects. |
| CL-05 | Contacts database: roles, departments, photos, notes, international numbers | 6.1 |  |
| CL-06 | Location management: details, contacts, scouting notes, coordinates, groups | 6.2 |  |
| PA-01 | Projects: create, rename, archive, restore, groups, hide unused features | 1.2 |  |
| CO-01 | Local AI model option (Ollama or any OpenAI-compatible endpoint) for confidential scripts | post-MVP | Cut from the MVP, decision 14: "Cut BYO AI key and Ollama from the MVP." |
| CO-02 | Plain-text Fountain file as the script's source of truth | 2.1 |  |
| CO-03 | Unlimited collaborators with no per-seat charge | G1 | n/a by design: no accounts or seats exist. Checked by acceptance check G1. |
| CO-04 | AI script breakdown with your own API key (suggest tags; you accept or reject) | post-MVP | Cut from the MVP, decision 14. |
| CO-05 | Final Draft tagged-element import (keep tags made in Final Draft) | 2.2 | Own FDX TagData reader; neither borrowed FDX parser reads tags. |
| CO-11 | Offline mobile app for set (installable) | 0.3, 11.3 | No phone support in the MVP (decision 21). Cast and crew still get the phone call sheet page. `static-site/` is an unsupported self-host option |
| NW-01 | Export everything any time (JSON, Fountain, CSV, PDF) with no lock after you stop paying | 1.4, 7.3 | JSON bundle in the core; Fountain, FDX and every CSV after the cut line. |
| NW-02 | Every feature free, no tiers or limits | G2 | n/a by design: no tiers or limits. Checked by acceptance check G2. |
| NW-03 | AI cost estimate before running a breakdown | post-MVP | Cut from the MVP, decision 14. |
| NW-04 | Clear notice of where script text goes and each AI provider's data policy | post-MVP | Cut from the MVP, decision 14. The network page in stage 10 lists only version.json, supporters.json, NWS and Nominatim. |
| NW-05 | One project file you own (SQLite or JSON), easy to back up or put in git | 1.3 | JSON inside a zip (.avps), not SQLite. project.json is pretty-printed with stable key order so it diffs in git. |
| NW-06 | Import check report: scene count, missed headings, odd character cues, side by side with the source | 2.4 |  |
| NW-07 | Works offline on set | 0.3, 11.1 | Spike proves the installed app opens without the launcher (F16) |
| NW-08 | Import StudioBinder CSV exports (elements, stripboard, shot list, storyboard, contacts) | 7.1 | Flag F5: columns are undocumented and Micah has no StudioBinder account. Header detection plus a mapping screen, tested against the guessed fixtures in `fixtures/`. |
| NW-09 | Print-accurate PDFs checked against templates | 5.1 |  |
| NW-11 | Script-based estimator, no AI: eighths, scene counts, cast, locations, rough schedule length and budget from Fountain/FDX | 2.6, 3.6 |  |
