# Local `.avps` MCP Server

Add Value Production Suite includes a local, offline-first **Model Context Protocol (MCP)** server (`avps-mcp`) that lets external AI agents — such as **Claude Desktop**, **Cursor**, **T3 Code**, or any local MCP host — inspect and edit your `.avps` project archives directly on disk.

- **100% local:** No API keys, cloud sync, or telemetry inside Production Suite.
- **Schema-safe writes:** Every mutation runs through the same `commandSchema`, `apply()`, and `validate()` pipeline used by the app.
- **Crash-safe disk persistence:** Every write preserves all embedded `media/` and `original/` files, creates a rolling `<project>.avps.bak` backup, and writes atomically via a temp file + rename.
- **Read-only option:** Pass `--read-only` to disable all write tools while keeping every Q&A and analysis tool available.

---

## 1. Build the Server

Requires **Node.js >= 22.13**. From the repository root:

```bash
npm run build:mcp
```

This bundles `src/mcp/cli.ts` into a standalone Node ESM executable at `dist-mcp/avps-mcp.mjs` (also exposed as the `avps-mcp` bin entry).

Test the CLI help text:

```bash
node dist-mcp/avps-mcp.mjs --help
```

---

## 2. CLI Options

Serve a single project archive:

```bash
node /absolute/path/to/add-value-production-suite/dist-mcp/avps-mcp.mjs --file /path/to/MyFilm.avps
```

Or serve a folder of `.avps` projects (path traversal outside `--dir` is blocked):

```bash
node /absolute/path/to/add-value-production-suite/dist-mcp/avps-mcp.mjs --dir /path/to/Projects
```

Add `--read-only` for Q&A-only access:

```bash
node /absolute/path/to/add-value-production-suite/dist-mcp/avps-mcp.mjs --dir /path/to/Projects --read-only
```

---

## 3. Client Configuration Snippets

Replace `/ABSOLUTE/PATH/TO/...` with the real paths on your machine.

### Claude Desktop

Add to your `claude_desktop_config.json` (macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`, Windows: `%APPDATA%\Claude\claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "avps": {
      "command": "node",
      "args": [
        "/ABSOLUTE/PATH/TO/add-value-production-suite/dist-mcp/avps-mcp.mjs",
        "--dir",
        "/ABSOLUTE/PATH/TO/YOUR/AVPS/PROJECTS"
      ]
    }
  }
}
```

### Cursor

Add to `.cursor/mcp.json` (project or global `~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "avps": {
      "command": "node",
      "args": [
        "/ABSOLUTE/PATH/TO/add-value-production-suite/dist-mcp/avps-mcp.mjs",
        "--file",
        "/ABSOLUTE/PATH/TO/MyFilm.avps"
      ]
    }
  }
}
```

### T3 Code

Register a stdio MCP server in T3 Code's MCP server settings:

```json
{
  "name": "avps",
  "transport": "stdio",
  "command": "node",
  "args": [
    "/ABSOLUTE/PATH/TO/add-value-production-suite/dist-mcp/avps-mcp.mjs",
    "--dir",
    "/ABSOLUTE/PATH/TO/YOUR/AVPS/PROJECTS"
  ]
}
```

*(Append `"--read-only"` to `args` in any snippet above if you only want the agent to read and answer questions.)*

---

## 4. Available Tools & Resources

### Read / Q&A Tools (always enabled)

| Tool | Description |
|---|---|
| `list_projects` | List accessible `.avps` archives with title, company, active scene count, shoot days, and modified time. |
| `get_project_summary` | Return project metadata, paper size, script stats & active revision metadata, module counts, and rules-based shoot day estimate. |
| `read_script` | Read Fountain text (full, by `sceneNumber`, or by 1-based `startLine`/`endLine`), title page, and revision metadata. |
| `list_scenes` | List scenes (filterable by `includeOmitted`, `search`, `locationId`, `storyDay`) with headings, pages/eighths, synopsis, notes, location, and tagged elements. |
| `list_elements` | List breakdown elements (filterable by `category` or `search`) with cast IDs, blackout dates, notes, status, source, and scene numbers. |
| `get_schedule` | Read active or named schedule days, strips, resolved dates, non-shoot days, boneyard, what-if metrics, and active conflicts. |
| `get_dood` | Return the Day Out of Days matrix (`SW`, `W`, `WF`, `SWF`, `H`, `T`) and work/hold/travel day totals. |
| `list_visuals` | List shot lists (with shots), storyboards (with frames/durations), mood boards, and 2D floor plans. |
| `list_locations_and_call_sheets` | List shoot locations (address, parking, hospital, blackout dates) and daily call sheets. |
| `run_script_reader` | Run the local rules-based breakdown suggester (`estimate`) and shoot-day estimator (`shootSummary`). |

### Validated Write / Action Tools (disabled when `--read-only` is set)

| Tool | Description |
|---|---|
| `apply_commands` | Validate an array of `AtomicCommand` objects with `commandSchema`, apply them via `apply()` + `validate()`, and save atomically. |
| `add_or_tag_element` | Create or find an element (matching or creating its category by name) and link or tag it on specified scene numbers. |
| `update_scene_details` | Update a scene's `synopsis`, `notes`, `locationId`/`locationName`, `storyDay`, `estPrepMin`, or `estShootMin`. |
| `add_shot_list_shots` | Create a shot list or append shots (linked to scene numbers) to an existing shot list. |
| `add_storyboard_frames` | Create a storyboard or append frames (linked to scene numbers) to an existing storyboard. |
| `propose_schedule_version` | Duplicate the active (or specified) schedule into a new named schedule version (preserving the primary schedule by default) and optionally auto-sort by multi-level sort keys (`location`, `set`, `int-ext`, `day-night`, `cast`, `story-day`). |

### MCP Resources

Each accessible `.avps` file also exposes read-only MCP resources:

- `avps://<encoded-file>/summary` (`application/json`) — project summary & shoot estimate
- `avps://<encoded-file>/script.fountain` (`text/plain`) — Fountain screenplay text
- `avps://<encoded-file>/project.json` (`application/json`) — validated project JSON

---

## 5. Typical Workflow with the App

1. **Save from the app (`Ctrl+S`):** Open your project in Production Suite and click **Save project file** (or press `Ctrl+S`) to link it to a `.avps` file on disk.
2. **Run your MCP agent:** Ask Claude Desktop, Cursor, or T3 Code to inspect scenes, flag schedule conflicts, tag breakdown props, draft a shot list, or propose a new sorted schedule version. Every write automatically updates `<project>.avps.bak` before replacing `<project>.avps`.
3. **Pull changes back into the browser:** In Production Suite, open **Settings → Export** and click **Reload from disk**. Production Suite saves a backup of your current in-browser state in IndexedDB first, loads the updated `.avps` archive (including any media/originals), and refreshes the open project — undoable with `Ctrl+Z`.
