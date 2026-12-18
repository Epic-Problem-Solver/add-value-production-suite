# Add Value Production Suite — Workflow & v2 Roadmap

- **Owner:** Micah Beckley, Add Value Studios
- **Created:** 10 December 2026
- **Companion to:** [`docs/spec.md`](./spec.md) (MVP stages 0–11), [`docs/studio-roadmap.md`](./studio-roadmap.md) (Home Studio Management), and [`docs/ideas.md`](./ideas.md) (explicit non-goals)

## Purpose

Stages 0–9 of `docs/spec.md` cover the core script-to-call-sheet pipeline (Fountain editor, breakdown, stripboard, shot lists, storyboards, contacts, locations, reports, sides, call sheets, StudioBinder CSV import, and full export). Stages 10–11 cover the operator/release layer (About, licences, network disclosure, update checks, templates, supporters, and launcher builds).

This document maps out the **missing pro-filmmaking workflow pieces** inspired by **StudioBinder** (modular phase workflow & visual pre-production), **Cinapse** (modern 1st AD stripboard & scheduling), and dedicated storyboarding / pre-vis tools — all designed to stay **100% local-first, offline-capable, and free of accounts or cloud lock-in**.

---

## Architecture Guardrails (Apply to Every Stage Below)

1. **Local-first & offline:** Every feature works without internet, accounts, or servers. All media/audio stays inside IndexedDB (`media`) and packs cleanly into `.avps` project archives.
2. **Backwards-compatible `.avps` format:** Keep `formatVersion: 1` with optional/defaulted fields whenever possible so existing project files open cleanly without destructive migrations.
3. **AGPL-3.0 & dependency hygiene:** Every new library must pass `npm run check:licenses` (MIT, ISC, BSD-2/3-Clause, Apache-2.0, OFL-1.1, 0BSD, or AGPL/GPL-3.0-compatible). Prefer browser-native APIs (Canvas 2D, Web Audio, `MediaRecorder`) over heavy dependencies.
4. **Design system & accessibility:** Zero hardcoded `#hex`, `px`, or font names outside `tokens.css` / `print-tokens.ts` (`npm run check:tokens`). WCAG 2.2 AA (0 serious/critical axe-core violations), keyboard parity, and black-on-white print PDFs.

---

## Modular Phase Structure (Navigation Vision)

As v2 modules land, group the sidebar into collapsible StudioBinder-style phases that work seamlessly with the existing **Hide unused features** setting:

| Phase | Built (Stages 0–9 + v2 Shipped) | Planned Additions |
|---|---|---|
| **Write** | Script (Fountain editor, smart typing & autocomplete, Scene Navigator, Beat Cards, Focus & Page modes, inline `[[notes]]`, revision colors & non-destructive draft merge, PDF/Fountain/FDX export), Ideas & inline voice memos | — |
| **Visualize** | Shot Lists, Storyboards (in-app sketchpad, PDF/CSV, frame→shot transfer), Mood Boards pan-zoom whiteboard, Pre-Vis Animatic Sequencer, 2D Camera/Lighting Floor Plans, Location Scout, Animation Pipeline (shots, assets, discipline stages) | — |
| **Breakdown** | Breakdown tagger, tag-all occurrences, Elements manager, Rules estimator, Department Prep Checklists, Story-Day Wardrobe/HMU Continuity | — |
| **Plan** | Cinapse-style Stripboard (dual boards, conflict engine, availability, turnaround, inline cast pills, dim/highlight filters, multi-unit, hold/travel DOOD), Episodic TV (episodes, blocks, cast tiers), Casting, Production Calendar, Prep Tasks, Hold-Day Budget Link, Contacts, Locations | Dedicated Project-level Task Board (syncing with Studio Tasks) |
| **Shoot** | Call Sheets (PDF, per-person zip, phone HTML, shot list link), Sides, Set Progress & Daily Production Report (DPR), Script Supervisor Continuity Log, Gear Pack Lists, Printable Release Templates, Reports | — |
| **Project & Studio** | Home Studio Management Stage S1 (Studio sidebar, Presets, Gear Locker & Insurance PDF, Crew & Clients Vault, Live-Paper Legal Docs, Studio Identity), Project Workspace Presets, Settings, StudioBinder CSV import, Full Archive Export, Field-Pack Merge (`SYNC1.1`), Local `.avps` MCP Server (`M1`) | Studio Management Stages S2–S5 (see [`docs/studio-roadmap.md`](./studio-roadmap.md)), Periodic Local Sync (`SYNC1.2`), Live MCP Bridge (`M2`), Optional Hosted Sync (`SYNC2`), MVP Stage 10–11 signed launcher & templates |

---

## Prioritized v2 Stages

### Stage W1 — Screenwriting Experience Overhaul *(Completed)*
**Goal:** Elevate the Fountain editor from a functional textarea + preview into a responsive, writer-friendly screenwriting environment (Final Draft / Highland / WriterDuet feel).

- **W1.1 Smart screenplay typing & keyboard flow:**
  - `Tab` / `Enter` element cycling (e.g. `Tab` on blank line → Character cue, `Tab` inside dialogue → `(parenthetical)`, `Enter` after Character → Dialogue, `Enter` after Scene Heading → Action).
  - Smart autocomplete popup for existing character names, scene headings (`INT. ` / `EXT. ` + known sets + `- DAY` / `- NIGHT` / `- CONTINUOUS`), and extensions `(V.O.)`, `(O.S.)`, `(CONT'D)`.
  - `Ctrl+B` / `Ctrl+I` / `Ctrl+U` shortcuts wrapping selections in Fountain emphasis (`**`, `*`, `_`).
- **W1.2 Scene Navigator, Beat Cards & Inline Notes:**
  - Clickable **Scene Navigator** sidebar listing every scene (number, heading, page/eighth length) with instant scroll/cursor jump and drag/keyboard scene reordering that rewrites the Fountain script cleanly.
  - **Beat Board / Index Cards** view (`Cards` tab alongside `Write` / `Title page` / `Revisions`): scene cards showing heading, synopsis (`= ...`), eighths, and story beat notes, with drag-and-drop reordering synced to the Fountain source.
  - **Inline Fountain `[[notes]]` panel** listing every `[[note]]` in the script with click-to-jump and quick insert.
- **W1.3 Cleaner workspace, Layout Switcher & Page Markers:**
  - Collapse the **Import script** drop zone into a compact button/drawer once a script is open so the screenplay sits front and center.
  - Layout switcher: **Split** (Write + Preview), **Page / Write** (focused centered writing), **Preview**, and **Focus (distraction-free)** mode.
  - Synced scrolling between editor and live preview + visible **page break dividers** (`Page 2`, `Page 3`…) in the preview.
- **W1.4 Live writing feedback & Find/Replace polish:**
  - Current-line element indicator in toolbar (`Scene Heading`, `Action`, `Character`, `Parenthetical`, `Dialogue`, `Transition`) with one-click convert buttons.
  - `Ctrl+F` automatically expands and focuses Find & Replace with click-to-jump match navigation.
  - Live script stats bar (page count, estimated runtime, word count, scene count, speaking characters).

---

### Stage W2 — Revision Drafts & Non-Destructive Script Merge *(Completed)*
**Goal:** Support real rewrite cycles during prep without breaking tags or schedules.

- **W2.1 Revision colors & change bars:** Named revision colors (White, Blue, Pink, Yellow, Green, Goldenrod) comparing against a chosen snapshot, showing right-margin `*` change asterisks in preview and script PDF, plus an **"Export revised pages only"** PDF option.
- **W2.2 Non-destructive script revision merge:** Re-importing a newer `.fountain` or `.fdx` draft diffs against existing scenes (by scene number and heading similarity), preserves scene IDs, stripboard positions, notes, and re-anchors breakdown highlights (flagging only changed/deleted lines as lost tags).

---

### Stage P1 — Cinapse-Inspired 1st AD Stripboard & Scheduling Overhaul *(Completed)*
**Goal:** Upgrade the stripboard from a basic drag list into a real 1st AD scheduling workbench inspired by **Cinapse** and **Movie Magic Scheduling**.

- **P1.1 Split-pane multi-board workspace:** Side-by-side boards (e.g. Main Schedule + Boneyard, Main Unit + 2nd Unit, or Schedule Version A vs. Version B) with direct drag/keyboard strip transfer between panes.
- **P1.2 Conflict & Constraint Engine:**
  - Per-cast **availability / blackout dates** and per-location **operating windows / blackout dates**.
  - Automatic visual + accessible conflict badges on strips and shoot days:
    - Cast double-booked or scheduled on a blackout date,
    - Location unavailable on that shoot date,
    - **Turnaround warning** (< 12 hours between wrap of Day N and call of Day N+1, e.g. Night → Day),
    - Multiple company moves within a single shoot day.
- **P1.3 Pro strip layout, Highlight/Dim filters & Multi-level sort:**
  - Inline **Cast ID pills** directly on each strip + compact/detailed strip layout toggle.
  - Filter bar that **highlights or dims** strips by Cast ID, Location, Element, INT/EXT, Day/Night, or Story Day (without losing day context).
  - Multi-key sort builder (e.g. `Location → INT/EXT → Day/Night → Cast`).
- **P1.4 Multi-unit, Non-shoot Calendar Days & Hold/Travel DOOD:**
  - Support multiple shooting units (`Main Unit`, `2nd Unit`, `Splinter Unit`).
  - Calendar day types (`Shoot`, `Weekend / Off`, `Holiday`, `Prep / Scout`, `Travel`) that auto-recalculate shoot dates and upgrade DOOD codes to full industry notation (`W`, `SW`, `WF`, `SWF`, `H` Hold, `T` Travel).
- **P1.5 Sticky "What-If" Metrics Bar:** Live totals comparing shoot days, total cast hold days, location days, and average pages/day across schedule versions.

---

### Stage V1 — Concept & Visualize Suite (Mood Boards, Sketchpad, Pre-Vis Animatic, Floor Plans) *(Completed)*
**Goal:** Let directors and cinematographers develop visual look, rough boards, timed animatics, and camera blocking right next to the script.

- **V1.1 Mood Boards & Lookbooks:**
  - Multiple boards grouped by Scene, Character, Location, or Overall Look.
  - Masonry/grid image upload (stored in IndexedDB `media`), captions, notes, and automatic color-palette swatch extraction (Canvas pixel sampling, no external library).
  - Clean lookbook PDF export.
- **V1.2 In-App Storyboard Drawing & Markup Canvas:**
  - Built-in HTML5 Canvas sketchpad on any storyboard frame (pen, eraser, straight line, directional arrows for camera/actor movement, undo stack, onion-skin overlay of previous frame).
  - Annotate directly over uploaded location scout photos.
- **V1.3 Pre-Vis / Animatic Sequencer:**
  - Timeline strip built directly on top of Storyboard frames with per-frame duration (seconds/frames) and aspect-ratio mattes (`16:9`, `2.39:1`, `1.85:1`, `4:3`).
  - Scratch dialogue, temp music, and SFX audio tracks via Web Audio API (stored in `media`).
  - Real-time playback with live timecode and scene/shot overlay.
  - Offline export: timed WebM video (`MediaRecorder` + Canvas) and **CMX 3600 EDL** for DaVinci Resolve / Premiere.
- **V1.4 2D Overhead Camera & Lighting Floor Plans:**
  - Top-down blocking canvas per scene (walls/doors, actor icons, camera wedges with lens FOV, light icons, movement arrows) saved as vector JSON + rendered snapshot for PDFs and shot lists.

---

### Stage B1 — Breakdown Department Prep & Continuity *(Completed)*
**Goal:** Bridge raw script tagging into practical department prep.

- **B1.1 Tag-all occurrences:** One-click action to scan and tag every mention of an element across all scenes (with review preview and single-step undo).
- **B1.2 Department Prep Checklists:** Per-category/department checklist tracking status (`Needed`, `Sourced`, `Rented`, `Ready on Set`), vendor/contact link, notes, and reference photo per element, with printable department pull-list PDFs.
- **B1.3 Story-Day Wardrobe & HMU Continuity:** Matrix of Cast × Story Day tracking costume/look changes, reference photos, and continuity notes.

---

### Stage P2 — Production Calendar, Prep Tasks & Hold-Day Budget Link *(Completed)*
**Goal:** Unify pre-production deadlines and rough cost visibility.

- **P2.1 Production Calendar:** Month/week view combining prep milestones, casting, rehearsals, tech scouts, gear pickup/return, shoot days, and wrap (with `.ics` calendar export).
- **P2.2 Prep Task Checklists:** Department-assigned tasks with due dates and completion state.
- **P2.3 Indie Budget & Hold-Day Cost Calculator:** Lightweight line-item budget (Above-the-Line, Crew, Cast, Locations, Gear, Post) optionally linked to DOOD work/hold days and location days so schedule edits show immediate cost impact.

---

### Stage S1 — On-Set Execution & Daily Production Report (DPR) *(Completed)*
**Goal:** Close the loop from call sheet to daily wrap.

- **S1.1 Shot List ↔ Call Sheet & Set Checklist:** Attach planned shots for each shoot day to the Call Sheet / AD view and check off completed shots/scenes on set.
- **S1.2 Daily Production Report (DPR):** End-of-day wrap summary (scenes/pages scheduled vs. shot, first shot, meal breaks, camera wrap, delays/notes) exported as a clean black-on-white PDF.
- **S1.3 Script Supervisor / Continuity Log (Lite):** Per-scene take log (Scene, Shot, Take, Circle Take, Lens, Continuity notes, reference still) exported to CSV for editorial.
- **S1.4 Gear Pack Sheets & Printable Release Templates:** Per-day equipment check-out/return checklists plus pre-filled printable Talent Release, Location Release, and Deal Memo PDFs.

---

### Stage UX1 — Modular Phase Navigation *(Completed)*
**Goal:** Keep the sidebar scannable as v2 modules grow.

- Group sidebar items under collapsible headers (**Write**, **Visualize**, **Breakdown**, **Plan**, **Shoot**, **Project**) while preserving direct `#/<module>` URLs, keyboard Tab flow, and the per-project **Hide unused features** toggles.

---

### Stage M1 — Local `.avps` MCP Server & Reload from Disk *(Completed)*
**Goal:** Let users connect any external MCP-compatible AI agent (Claude Desktop, Cursor, T3 Code, local Ollama MCP host) to answer questions about their project or perform validated pre-production work directly on local `.avps` files — with zero AI keys, accounts, or cloud services inside the app.

- **M1.1 Local stdio MCP Server (`src/mcp/` + `npm run build:mcp`):**
  - Zero-extra-dependency (or MIT-only) Node stdio MCP server accepting `--file <path.avps>` or `--dir <folder>` (plus optional `--read-only`).
  - Reuses the app's pure TypeScript domain layer (`src/model`, `src/files/archive.ts`, `src/schedule`, `src/estimate`, `src/export`, `src/import`).
  - **Read tools:** `list_projects`, `get_project_summary`, `read_script`, `list_scenes`, `list_elements`, `get_schedule` (with conflicts & metrics), `get_dood`, `list_visuals`, `list_call_sheets_and_locations`, `run_script_reader`.
  - **Validated write tools:** `apply_commands` (strict `commandSchema` validation + `apply()` + `validate()`), `add_or_tag_element`, `add_shot_list_shots`, `add_storyboard_frames`, `update_scene_details`, `propose_schedule_version`.
  - Safe disk persistence: creates a rolling backup before writing and writes atomically via temp file + rename so a `.avps` archive is never half-written.
- **M1.2 In-App "Reload from disk" & MCP Docs:**
  - Add a **Reload from disk** action in the app when the open project has a stored `.avps` file handle so changes made by an external MCP agent pull straight into the browser in one click (creating a backup first).
  - Add `docs/mcp.md` with copy-paste setup snippets for Claude Desktop, Cursor, and T3 Code.

---

### Stage M2 — Live Browser-Tab MCP Bridge *(Later — Roadmap)*
**Goal:** Enable real-time, undoable live editing from external MCP agents directly inside the open browser tab without saving/reloading `.avps` files.

- **M2.1 Localhost Launcher Bridge (`127.0.0.1:8742`):** Extend the Stage 11 local launcher (or companion bridge) with a local WebSocket/SSE channel between the open PWA tab and the MCP endpoint.
- **M2.2 Live Undoable Command Execution:** Forward validated MCP tool calls straight into the browser tab's `apply()` + `Ctrl+Z` undo stack so the user sees stripboard, breakdown, and shot-list edits happen live on screen.
- **M2.3 Security Guardrails:** Bound strictly to `127.0.0.1`, off by default behind an explicit Settings toggle, protected by strict `Host`/`Origin` checks and a per-session local token.

---

### Stage UX2 — Device-Adaptive Workspace & Full-Project Search *(Completed)*
**Goal:** Cut button clutter while honoring a consistent **Navigation/Outline (Left) → Input Canvas (Center) → Tools & Details (Right)** spatial model tailored to each device's strengths and physical limits (using clear filmmaker labels and icons rather than "macro/micro" copy).

- **UX2.1 Three Device Postures (`data-posture="desktop" | "tablet" | "phone"`):**
  - **Desktop (full view & heavy editing):** Sees every module and all contributions from Phone and Tablet in their home sections (omits physical-only field capture like live GPS scouting). Uses a slim Phase Icon Rail + active-phase section list on the left, a de-cluttered canvas in the center, and a 3-tab inspector on the right.
  - **Tablet (drawing, shot design, sides & on-set management):** Built for stylus/touch with a slim collapsible left rail, 44px+ touch targets, dedicated readable/highlightable **Sides** on-set reader, **Storyboards** / **Floor Plans** / **Shot Lists**, and on-set **Set Log & DPR** / **Call Sheets**.
  - **Phone (on-the-go idea capture, location scouting & pre-vis test footage):** Single-column capture-first canvas utilizing **off-screen edge-swipe drawers** (swipe right from left edge for Sections, swipe left from right edge for Tools & details, with visible WCAG-accessible bottom-bar fallbacks).
- **UX2.2 Full-Project Search Bar (`Ctrl+K` / `⌘K` + persistent topbar search):**
  - Indexes scenes, script lines, breakdown elements, locations & scout notes, contacts, shots, storyboard frames, floor plans, mood boards, stripboard days, calendar events, prep tasks, set log takes, and captured field ideas.
  - Shows live suggested results badged with their exact section location (e.g., `Write · Script`, `Plan · Locations`, `Visualize · Floor plans`, `Shoot · Sides`) and jumps straight to the matching item.

---

### Stage SYNC1 — Local-First Multi-Device Sync & Field Send/Merge *(In Progress — SYNC1.1 Completed)*
**Goal:** Let Phone, Tablet, and Desktop contribute to the same project offline without requiring a hosted account, ensuring every contribution lands in its proper project section.

- **SYNC1.1 Non-Destructive Project & Field-Pack Merge *(Completed)*:**
  - Share/send `.avps` updates via OS Share Sheet / AirDrop / Nearby Share or file download, and merge incoming files non-destructively by ID + timestamp + content-hashed media with one-step undo.
- **SYNC1.2 Periodic Local Sync *(Planned)*:**
  - Optional periodic poll/sync against a linked shared project file/folder or local LAN peer so devices pick up each other's updates automatically while staying 100% local-first.

---

### Stage SYNC2 — Optional Hosted Real-Time Sync *(Future Roadmap)*
**Goal:** Provide instant multi-device and multi-crew real-time collaboration for productions that want live sync between Phone, Tablet, and Desktop without manual send/merge steps.

- **SYNC2.1 Real-Time Sync Relay (Opt-In):**
  - Optional hosted sync service replicating validated domain commands and media attachments over WebSockets with offline write queuing and automatic reconnect flush (essential for spotty on-set cell reception).
  - End-to-end encrypted project rooms and role-aware crew views (e.g. live set-log progress, call sheet updates, and scouting uploads appearing immediately on Desktop and Tablet).
  - Core local-first `.avps` workflow remains 100% functional with zero account or cloud dependency when hosted sync is off.

---

## Recommended Execution Order

1. **Stage W1 (Screenwriting Overhaul)** — *Completed*.
2. **Stage P1 (Cinapse-Inspired Stripboard & Scheduling)** — *Completed*.
3. **Stage V1 + UX1 (Visualize Suite & Modular Phase Sidebar)** — *Completed*.
4. **Stage W2 (Revision Drafts & Non-Destructive Script Merge)** — *Completed*.
5. **Stage M1 (Local `.avps` MCP Server & Reload from Disk)** — *Completed*.
6. **Stage B1 (Breakdown Department Prep & Continuity)** — *Completed*.
7. **Stage P2 (Production Calendar, Prep Tasks & Hold-Day Budget Link)** — *Completed*.
8. **Stage S1 (On-Set Execution & Daily Production Report)** — *Completed*.
9. **Stage UX2 (Device-Adaptive Workspace & Full-Project Search)** — *Completed*.
10. **Format & UX Expansion (Mood Board Whiteboard, Idea Capture + Voice Memos, Workspace Presets, Episodic TV Series, Animation Pipeline)** — *Completed (15–16 Dec 2026)*.
11. **Studio Management Stage S1 (Home Studio Sidebar, Gear Locker, Crew & Clients Vault, Legal Docs, Studio Identity)** — *Completed (17 Dec 2026); see [`docs/studio-roadmap.md`](./studio-roadmap.md)*.
12. **Studio Management Stage S2 (Magnetic Studio Slate, Collision Radar & `.avps-studio`)** — *Next up*.
13. **Stage SYNC1 (Local-First Multi-Device Sync & Field Send/Merge)** — *SYNC1.1 Completed; SYNC1.2 periodic sync in progress*.
14. **Stage M2 (Live Browser-Tab MCP Bridge)** — pair with MVP Stages 10–11 launcher work.
15. **Stage SYNC2 (Optional Hosted Real-Time Sync)** — *Future roadmap*.
16. **MVP Stages 10–11** (from `docs/spec.md`) — whenever ready to ship public/paid launcher builds.
