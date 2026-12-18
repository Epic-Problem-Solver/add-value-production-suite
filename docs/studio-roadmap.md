# Add Value Production Suite — Studio Management Roadmap

- **Owner:** Micah Beckley, Add Value Studios
- **Created:** 17 December 2026
- **Companion to:** [`docs/spec.md`](./spec.md) (MVP stages 0–11) and [`docs/roadmap-v2.md`](./roadmap-v2.md) (Film pre-production v2)

## Purpose

`+VPS` currently organizes work inside individual `.avps` film projects (`Write → Visualize → Breakdown → Plan → Shoot`), while IndexedDB (`src/store/db.ts`) already holds early studio-wide stores (`contacts`, `companyDepartments`, `talent`).

This roadmap elevates **Home** into a full, local-first **Studio Management** workspace—giving solo filmmakers, indie crews, and boutique production houses everything they need to run their studio *apart from and across* individual film projects, with zero subscriptions, zero lock-in, and zero form-field fatigue.

---

## Locked Product Decisions

1. **Home IS the Studio Page:**
   - Opening `+VPS` lands on **Home (Your Studio)**.
   - **Projects stay front-and-center** and open into the existing film workspace (`Write / Visualize / Breakdown / Plan / Shoot`) exactly as before.
   - Home gains a clean **Studio-level sidebar** for studio tools (*Projects, Slate, Gear Locker, Crew & Clients, Legal & Contracts, Quotes & Invoices, Footage Drives, Studio Tasks, Studio Identity*), every section individually toggleable via *Hide unused features*.
2. **Core Day-One Studio Pillars:**
   - **Gear Inventory** (nested kits, insured value, 1-click Insurance Gear Schedule PDF, project gear-pack sync, offline pack-out).
   - **Master Crew, Client & Contacts Database** (living dossiers promoting existing `contacts`, `companyDepartments`, and `talent` stores).
   - **Legal & Contractual Documents** (Deal Memos, Talent & Location Releases, Client Agreements / SOWs, NDAs, Equipment Rental Agreements — live-editable on clean printable paper).
   - **Magnetic Studio Slate** (cross-project timeline pulling live shoot dates from `.avps` stripboards + gear/crew/space double-booking collision radar).
   - **Live Paper Quotes, Invoices & Overhead Runway** (Rate Card, private Profit X-Ray, 1-Click Greenlight into `.avps`).
   - **Footage & Drive Vault** (physical drives, NAS, LTO, 3-2-1 backup status, QR spine labels PDF).
3. **Two-Level Task Board Boundary (Clean Separation):**
   - **Project-level Task Board** is designed and implemented separately (owned inside each `.avps` project under `Plan → Tasks`). It is **not** built as part of the Studio stages below.
   - **Studio-level Tasks** owns non-project Studio Ops tasks (*renew insurance, clean sensor, update reel, follow up on quote*) and defines a clean read/write adapter so the Studio board can live-expose active Project tasks (with `All Active | Studio Only | By Project` filtering and per-person workload rollups) once the project-level Task Board lands.
4. **Architecture Guardrails (Same as `docs/roadmap-v2.md`):**
   - 100% local-first & offline (zero accounts or servers required).
   - Backwards-compatible `.avps` (`formatVersion: 1`) with purely optional link fields.
   - AGPL-3.0 license hygiene (`npm run check:licenses`).
   - Strict token-only CSS (`src/ui/tokens.css`, `npm run check:tokens`) + black-on-white print PDFs (`src/pdf/print-tokens.ts`).
   - WCAG 2.2 AA accessibility & 3 device postures (`desktop`, `tablet`, `phone`).

---

## UX & Craft Principles ("The Tool Disappears")

### 1. Progressive Disclosure (Studio Presets)
Mirroring `projectPresetIds`, Studio ships with three calm presets so beginners are never overwhelmed:

| Studio Preset | Default Visible Studio Sidebar Items | Best For |
|---|---|---|
| **Solo Filmmaker** *(default)* | Projects, Slate, Gear Locker, Crew & Clients, Legal & Contracts, Footage Drives, Studio Identity | Freelance directors, DPs, 1–2 person teams |
| **Production House** | Everything above + Clients & Leads, Quotes & Invoices, Studio Tasks, Overhead & Cashflow | Commercial & indie prodcos (2–15 crew) |
| **Stage & Rental** | Everything above + Physical Spaces / Edit Bays booking lane & Dry-Hire Check-Out | Studios with stages, cyc walls, edit bays, or rental fleets |

### 2. Zero-Wall, Non-Technical Onboarding
- **One Warm Doorway (No Setup Wizard):** Never block first-time users with a multi-step configuration form. Offer one skippable, plain-English choice: **Start a Film Project** · **Set Up My Studio** · **Explore Sample Studio**.
- **Living Sample Studio:** Like *Harvest Moon* for film projects, ship a realistic pre-populated **Sample Studio** (2 active shoots, 1 penciled commercial hold, a packed A-Cam kit, 4 crew dossiers, 1 live Quote, 1 Deal Memo, 2 footage drives) so users learn by clicking real things and can clear/reset in one click.
- **Plain-English Empty States & 10-Second Migration:** Zero software jargon ("entities", "schema", "records"). Empty views offer one calm sentence + 1-click starters (*Load Starter Indie Camera Kit*) and forgiving drag-and-drop CSV import for existing crew/gear spreadsheets.

### 3. The "Zero Awful Form Fields" Manifesto
- **Inline Typographic Editing:** Cards, dossiers, and lists use borderless `InlineInput` / `InlineTextarea` (`src/ui/controls.tsx`). Click `$650/day`, type `750`, press `Enter` — auto-saved with `Ctrl+Z` undo. No edit modals, no "Save" buttons.
- **1-Line Smart Quick-Capture Bar (Every View):**
  - Gear: `Sony FX6 #042 $6000 @A-Cam` → item + serial + insured value + nested in *A-Cam Kit*.
  - Crew: `Maya Lin - Gaffer $750/d +3ton` → dossier with role, rate, and gear tag.
  - Leads: `Nike Fall Spec $28k @Sarah` → Inquiry card linked to client.
  *(Friendly click-pills right beneath for anyone who prefers clicking over shorthand.)*
- **Direct Spatial Manipulation:** Drag Slate bars to slide holds; drag gear items into kits; drag leads across lanes.
- **Live WYSIWYG Paper Documents:** Quotes, Invoices, Contracts, Deal Memos, Releases, and Gear Schedules render directly as the actual clean paper sheet—click any block on the page to edit inline, toggle pills (`50% Deposit / Net 30`, `Work-for-Hire / Licensing`), and hit **Export PDF**.
- **Tactile Pills & Steppers:** `SegmentedControl` and `StepperInput` over dropdown soup, paired with right-click `ContextMenu` and global `Ctrl+K` search.

### 4. Elegant, Subtle Input Feedback ("Quiet Confidence")
All feedback uses `tokens.css` variables and respects `prefers-reduced-motion`:
- **Buttons & Pills:** Crisp `1px` physical press settle (`var(--press-offset)`, 90ms ease-out), soft border warmth on hover, and quiet in-place **check-morph** (`Export PDF` → `✓ Saved` for 1.4s) instead of noisy modal alerts.
- **Inline Save-Glow:** Committing an inline edit fades a gentle `~600ms` success hairline/tint (`color-mix` with `--color-success`) confirming auto-save without toast spam.
- **Undo Over Nag Modals:** Safe actions execute instantly with a quiet auto-dismissing bottom pill (`Archived · Undo`) rather than *"Are you sure?"* dialogs.
- **Drag & Drop Magnetism:** Subtle shadow lift (`--shadow-card`), calm dashed amber drop slot, crisp settle on drop.
- **Zero-Latency Flow:** `<16ms` optimistic UI updates; `Enter` commits, `Esc` reverts, `Ctrl+Z` undoes any studio action.

### 5. Theme Alignment (`src/ui/tokens.css`)
Add a dedicated Studio cinema phase color matching the WCAG AA/AAA contrast rules with `--phase-ink: #faf6ee`:
- `--phase-studio: #165763` (deep cinema teal)
- `--phase-studio-active: #1d6f7e`
- Complements Write ochre (`#7c530e`), Visualize blue (`#1b498a`), Breakdown rust (`#963e12`), Plan forest (`#195c3a`), Shoot crimson (`#8f1f22`), and Project charcoal (`#3c342c`).

---

## Technical & Data Architecture

### IndexedDB (`src/store/db.ts` → Version 5)
- Preserve all existing object stores (`projects`, `contacts`, `companyDepartments`, `talent`, `media`, `backups`, `handles`) untouched.
- Add `studio` (versioned `StudioWorkspace` document) and `studioBackups` (rolling snapshots).
- Pure domain layer in `src/studio/`:
  - `types.ts`, `schema.ts` (Zod validation), `defaults.ts`, `apply.ts` (immutable command reducer), `history.ts` (200-step undo/redo), `sample-studio.ts`, `slate.ts` (cross-project schedule & collision engine), `quick-parse.ts` (1-line quick-capture parser).

### Core Entities (`src/studio/types.ts`)
- **`StudioProfile`:** Name, tagline, logo (`mediaId`), address, phone, email, website, tax/EIN label, currency, default payment terms, legal boilerplate, active `StudioPresetId`, hidden studio sidebar items.
- **`GearItem` & `GearKit`:** Name, category, serial number, photo (`mediaId`), replacement value, internal day rate, status (`ready | out | service | retired`), parent `kitId`, maintenance log entries.
- **`StudioClient` & `StudioLead`:** Company/client records + lead pipeline stage (`lead | discovery | bid-sent | hold-1 | hold-2 | won | lost`), estimated value, target dates, linked quote/project IDs.
- **`LegalDocument`:** Kind (`deal-memo | talent-release | location-release | client-agreement | nda | gear-rental`), title, status (`draft | sent | signed`), linked client/contact/project/gear IDs, live editable clause blocks + signature metadata, PDF export.
- **`StudioSpace`:** Optional stages, cyc walls, or edit bays with internal/external day rates.
- **`StudioReservation`:** Links a `GearKit`/`GearItem`, `Contact`, or `StudioSpace` to a date range + `holdStatus` (`hold-1 | hold-2 | confirmed`) + optional `projectId` or external `clientId`.
- **`RateCardItem`, `StudioQuote`, `StudioInvoice`, `OverheadItem`:** Line-item quotes/invoices with private hard-cost vs. billable rates (Margin X-Ray) and recurring monthly overhead for the Runway strip.
- **`StorageDrive`:** Drive code (`AVS-014`), media kind (`ssd | hdd | nas | lto`), capacity/used TB, physical shelf location, 3-2-1 mirror drive ID, linked `projectIds`.
- **`StudioOpsTask`:** Studio-level ops tasks (non-project), plus a clean `StudioTaskSource` adapter interface for projecting per-project tasks onto the Studio Task Board once the project Task Board ships.

### Non-Breaking `.avps` Link & Portable `.avps-studio`
- Optional field on `Project` (`formatVersion: 1`):
  ```ts
  studio?: {
    clientId?: Id
    stage?: 'lead' | 'hold-1' | 'hold-2' | 'prep' | 'shooting' | 'post' | 'wrapped'
    accentColor?: string
    quoteId?: Id
    linkedKitIds?: Id[]
    linkedDriveIds?: Id[]
  }
  ```
- Collaborators opening a `.avps` file without the Studio DB still get a 100% self-contained project.
- **`.avps-studio` Archive:** Portable ZIP containing `studio.json` + studio media (logos, gear photos), with an optional **"Full Studio Snapshot"** mode bundling all `.avps` projects.

---

## Phased Build Roadmap

### Stage S1 — Home Studio Sidebar, Tactile Feel, Onboarding & Core Vaults *(Completed — 17 Dec 2026)*
- **S1.1 Home Studio Shell & Tactile Feedback Primitives *(Completed)*:**
  - Upgrade Home into the Studio page (Projects front-and-center + collapsible Studio sidebar).
  - Add `--phase-studio` tokens, Studio Presets (`Solo`, `Production House`, `Stage & Rental`), `db.ts` v5 + `src/studio/` immutable command & undo engine.
  - Ship shared subtle-feedback primitives (1px press settle, button check-morph, 600ms inline save-glow, quiet undo pill, `prefers-reduced-motion` guard).
- **S1.2 Zero-Wall Onboarding & Living Sample Studio *(Completed)*:**
  - One-choice first-run doorway, pre-populated **Sample Studio**, plain-English empty states with 1-click starters, and forgiving drag-and-drop CSV import for crew & gear lists.
- **S1.3 Studio Identity & Branding *(Completed)*:**
  - Live paper letterhead editor (logo, studio details, default payment & legal terms) automatically shared across Call Sheets, Quotes, Invoices, and Contracts.
- **S1.4 Master Crew, Client & Contacts Vault *(Completed)*:**
  - Promote existing `contacts`, `companyDepartments`, and `talent` stores into living inline-editable Dossiers (day rates, gear owned, W-9/COI/NDA chips, private notes, worked-on project badges, Client cards) + 1-click *Import into Project*.
- **S1.5 Visual Gear Locker *(Completed)*:**
  - Photo-first nested Kits, 1-line quick-add bar, live Total Insured Value header, **1-Click Insurance Equipment Schedule PDF**, and 1-click import into Project Gear Packs.
- **S1.6 Legal & Contractual Documents (Live Paper Canvas) *(Completed)*:**
  - Built-in editable templates: Crew Deal Memo, Talent Release, Location Release, Client Services Agreement / SOW, Mutual NDA, Equipment Rental Agreement.
  - Auto-populates Studio branding + chosen Crew/Client/Project/Gear details; edit clauses directly on the paper sheet; track status pills (`Draft | Sent | Signed`); export crisp black-on-white PDFs.

### Stage S2 — Magnetic Studio Slate, Collision Radar & `.avps-studio` *(Next Up — First Paid Launch Milestone)*
- **S2.1 Magnetic Studio Slate:**
  - Cross-project visual timeline reading live shoot dates from every `.avps` stripboard alongside `Inquiry`, `1st Hold`, `2nd Hold`, and non-project blocks.
  - Drag bars to pencil/reschedule holds in real time.
- **S2.2 Collision Radar:**
  - Instant amber conflict arcs & one-click resolution (`Slide Hold`, `Swap Kit`, `Mark Sub-Rental`) when owned gear kits, crew, or studio spaces double-book across projects.
- **S2.3 Global `Ctrl+K` Studio Command Palette & Studio Pulse Strip:**
  - Search across *every* project (scenes, shots, locations) + *every* studio asset (gear serials, crew, clients, contracts, drives).
  - Calm "On Deck (Next 14 Days)" strip on the Home/Projects desk.
- **S2.4 Portable `.avps-studio` Archive:**
  - Export/import `.avps-studio` backups (and optional Full Studio Snapshot with all `.avps` files).

### Stage S3 — Client Pipeline, Live Quote/Invoice Canvas & 1-Click Greenlight *(Commercial Prodco Unlock)*
- **S3.1 Clients & Lead Pipeline:**
  - Visual Kanban (`Lead → Discovery → Bid Sent → 1st Hold → Won`) with 1-line quick-capture bar and linked Client Dossiers.
- **S3.2 Studio Rate Card & Live WYSIWYG Quote/Invoice Canvas:**
  - Click-to-edit paper canvas pulling crew, gear kit, and space rates; hidden **Profit Margin X-Ray** in the right inspector; clean PDF export & payment status pills.
- **S3.3 1-Click Greenlight:**
  - Converts a won Quote into a pre-filled `.avps` project (client, budget, dates, crew) + Slate gear reservations + 50% Deposit Invoice PDF.
- **S3.4 Studio Overhead & Cashflow Runway:**
  - Monthly fixed-cost tracker, single-strip Runway bar (*Overhead covered %*), and clean CSV export for QuickBooks/Xero.

### Stage S4 — Footage Drive Vault, Offline Pack-Out, Spaces & Studio Tasks Bridge
- **S4.1 Footage & Drive Vault:**
  - Physical drive/NAS/LTO shelf, capacity & 3-2-1 backup badges, project links, and printable **QR Spine Labels PDF**.
- **S4.2 Phone/Tablet Offline Gear Pack-Out & Wrap Mode:**
  - Touch-first 44px check-out/check-in checklists with 1-tap `Missing` / `Needs Service` flags that lock damaged gear off the Slate.
- **S4.3 Physical Spaces / Edit Bays Lane:**
  - Optional rooms/stages row on the Slate + dry-hire quoting & rental agreements.
- **S4.4 Studio Ops Tasks & Project Task Board Adapter:**
  - Studio Ops task board + live read/write rollup hook connecting into the per-project Task Board built in its dedicated track.
- **S4.5 Studio MCP Tools (`avps-mcp`):**
  - Expose studio-level read/write tools (`get_studio_slate`, `check_availability`, `find_footage_drive`, `draft_quote`) for local AI agents.

### Stage S5 — Open beta, v1.0.0 storefront, then optional cloud sync

**Decision 22 (open beta through v1.0.0).** The AGPL-3.0 source is free to self-build forever. The hosted web app and preview desktop binaries are free only during the v0.x open beta (current: v0.2.0). At v1.0.0, official ready-to-run builds move to Polar and the hosted site becomes an interactive sandbox demo.

- **S5.0 Open beta (now, v0.x):**
  - Keep `/app/` and preview desktop launcher binaries on GitHub Releases free.
  - Landing page and comparison copy must not promise free hosted access or free official binaries forever.
  - Non-blocking notice in the hosted app: beta users can download `.avps` projects cleanly before the hosted app becomes a demo.
- **S5.0b Pre-1.0.0 gate (before Polar and before cutting v1.0.0):**
  - Run the core pipeline on one real test shoot and fix on-set issues.
  - Finish Studio Stage S2 (Magnetic Studio Slate, Collision Radar, `.avps-studio`).
  - Move the site from `github.io` to `productionsuite.addvaluestudios.com`.
  - Complete Polar solo US seller approval and set up File Downloads plus the supporter checkout disclosure.
- **S5.1 v1.0.0 launch (Model A):**
  - GitHub Releases from v1.0.0 onward publish source archives only. Zero feature gating and no licence keys.
  - `productionsuite.addvaluestudios.com` hosts the landing page, docs, and the Decision 23 sandbox demo (sample project and sample studio).
  - Polar sells official ready-to-run builds (Windows x64, Linux x64/arm64; Mac arm64/amd64 with an untested, unsupported disclaimer). Both products include a plain **30-day no-questions-asked refund**:
    - **Indie Founder Build:** `$19.99 launch → $29 one-time` (official build, free updates, community support, opt-in supporter credit).
    - **Studio Backer Pack:** `$89 one-time` (same software, priority email support, Featured Studio Backers credit and link, accounting invoice).
  - The first ~6 sales fund Azure Artifact Signing so Windows builds stop showing SmartScreen warnings.
  - **Decision 23 — interactive sandbox demo.** Visitors can click through phases, edit scenes, drag stripboard cards, and tag breakdown elements in memory. Saving `.avps` files and exporting deliverables (PDFs, CSVs, call sheets, sides, NLE timelines) opens a modal that points to the Polar build, with a secondary link to build from source on GitHub. No timed trials, no accounts, no licence-key checks.
  - **Decision 23 — free standalone lead-in tools.** A Free Tools section on the landing site hosts single-purpose, zero-login browser utilities built from existing `+VPS` modules. Start with one or two high-utility picks (Offline Phone Call Sheet Generator, Script Eighths and Page-Count Calculator). Each tool works on its own and links quietly to the full suite.
- **S5.2 Post-1.0.0 — opt-in Studio Cloud Sync (`$15/mo` flat per studio):**
  - Build this only after paying users ask for it.
  - Cloudflare Workers: end-to-end encrypted multi-device sync, hosted quote-approval links, live call sheets with read receipts, and lookbooks. Unlimited crew. The local `.avps` workflow stays ungated.

---

## Execution Status

1. **Stage S1 (Home Studio Sidebar, Tactile Feel, Onboarding & Core Vaults)** — *Completed (17 Dec 2026)*.
2. **Stage S2 (Magnetic Studio Slate, Collision Radar & `.avps-studio`)** — *Next up*.
3. **Stage S3 (Client Pipeline, Live Quote/Invoice Canvas & 1-Click Greenlight)** — *Planned*.
4. **Stage S4 (Footage Drive Vault, Offline Pack-Out, Spaces & Studio Tasks Bridge)** — *Planned*.
5. **Stage S5 (Open beta now; v1.0.0 Polar storefront after the pre-1.0 gate; Cloud Sync after paying users ask)** — *Planned*.
