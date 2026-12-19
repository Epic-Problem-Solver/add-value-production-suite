<p>
  <img src="assets/icon.svg" alt="Add Value Production Suite (+VPS)" width="64" height="64" />
</p>

# Add Value Production Suite

**Open-source, local-first pre-production for indie film & video shoots.**
Write or import a script, break it down, schedule your shoot, and export call sheets, sides, and reports — with no account, subscription, or cloud server required.

- **Local-first & offline:** Runs in your browser or as an installed desktop app; your work stays on your machine.
- **Portable project files:** Save and share everything — script, breakdown, schedule, and media — in a single `.avps` archive.
- **Privacy by default:** Zero telemetry. Network calls happen only when you trigger a location/hospital lookup or US weather fetch.
- **Open source:** Licensed under `AGPL-3.0-or-later`.

---

## Try It (Web & Download)

Open beta (v0.x, current v0.2.0): the hosted app and these preview launchers are free. At v1.0.0, GitHub Releases publish source only, official builds become a one-time purchase, and the hosted site becomes an interactive sandbox. The AGPL-3.0 source stays free to build forever.

- **Try in your browser:** [productionsuite.addvaluestudios.com](https://productionsuite.addvaluestudios.com/) ([launch `/app/`](https://productionsuite.addvaluestudios.com/app/))
- **Desktop builds:** Grab the latest preview build from [GitHub Releases](https://github.com/Epic-Problem-Solver/add-value-production-suite/releases):
  - **Windows (x64):** Download `production-suite-*-windows-x64.zip`, unzip it, and double-click **`Production Suite.exe`**. *(Unsigned preview builds trigger SmartScreen — click **More info → Run anyway**.)*
  - **Linux (x64 / arm64):** Unzip and run `chmod +x production-suite && ./production-suite`.
  - **macOS (arm64 / amd64 — untested/unsupported):** See `README.txt` inside the zip for Gatekeeper steps.

The launcher starts locally at `http://localhost:8742` and opens your browser. In **Edge** or **Chrome**, click the **Install app** icon in the address bar to pin it to your Desktop or Taskbar for offline use.

Want to host your own copy for phone/tablet access? Every release zip includes `static-site/` — see [docs/self-host.md](docs/self-host.md).

---

## What's Inside

Organized around the five phases of an indie production:

| Phase | Modules & Features |
|---|---|
| **Write** | Ideas, formatted screenplay editor (Fountain), revision tracking, and import from `.fountain`, Final Draft (`.fdx`), text-layer PDF, and plain text |
| **Visualize** | Mood boards, storyboards, shot lists, floor plans, location scouting, and pre-vis timelines with NLE interchange exports |
| **Breakdown** | Scene-by-scene element tagging, customizable categories, automated rule suggestions, and page/shoot-day estimates |
| **Plan** | Casting, drag-and-drop stripboard, Day Out of Days (DOOD), calendar (`.ics`), budget, contacts, and locations (with optional OpenStreetMap lookup) |
| **Shoot** | Call sheets (PDF, per-person zip, and offline phone HTML with optional NWS weather), sides, set log & DPR, gear packs, printable release forms, and reports |

- **Switching from StudioBinder?** Import StudioBinder CSV exports (elements, stripboard, shot list, storyboard, contacts) directly from **Settings**.
- **Works with local AI agents (MCP):** Includes an optional, offline [Model Context Protocol server (`avps-mcp`)](docs/mcp.md) so Claude Desktop, Cursor, or T3 Code can inspect and edit `.avps` files safely on disk.

---

## Run from Source

Requires **Node.js 22.13+** (and **Go 1.24+** only if building the desktop launcher in `launcher/`).

```bash
npm install
npm run dev        # Start local dev server
npm run build      # Production build (dist/)
npm run verify     # Typecheck, lint, spec checks, unit, E2E, and PDF golden tests
```

Optional MCP server build:

```bash
npm run build:mcp
node dist-mcp/avps-mcp.mjs --help
```

All npm scripts work in both PowerShell and Git Bash / POSIX shells.

---

## Documentation & Contributing

- **Product Spec:** [docs/spec.md](docs/spec.md)
- **Local MCP Server:** [docs/mcp.md](docs/mcp.md)
- **Self-Hosting Guide:** [docs/self-host.md](docs/self-host.md)
- **Changelog:** [CHANGELOG.md](CHANGELOG.md)
- **Contributing:** [CONTRIBUTING.md](CONTRIBUTING.md) *(commits require a DCO `Signed-off-by` line via `git commit -s`)*
- **License:** [LICENSE](LICENSE) (`AGPL-3.0-or-later`) and [THIRD_PARTY.md](THIRD_PARTY.md)
