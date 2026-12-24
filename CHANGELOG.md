# Changelog

## Unreleased

- Home can export every project as one zip of `.avps` files, and import that backup (or any zip of `.avps` files) back onto this device.
- Studio now has Props and Costume inventories that work like the Gear Locker, including photos of each item. Gear items can also keep a photo.
- Studio Inventory is a master section with Gear, Props, Costumes, and Stop Motion subsections. Stop Motion tracks characters, mouth presets, replacement faces and hands, set pieces, and rigs, with photos.

## v0.2.0 (2026-12-17)

- **Home Studio Management (S1):** Added studio-level People directory, Gear & Equipment locker, Legal & Insurance vault, and Company Identity settings on the Home screen.
- **Episodic TV Series & Animation Pipelines:** Added multi-episode TV series support (episodes, cross-boarding blocks, cast tiers) and a dedicated Animation pipeline (shots, assets, discipline-specific stages).
- **Idea Capture & Mood Board Canvas:** Added borderless Idea Capture with inline voice memos and a document sidebar, plus a pan-zoom Mood Board whiteboard with sticky notes, color swatches, and frames.
- **Workspace Presets & UI Refresh:** Refreshed the app and landing site with the warm 5-phase cinematic theme, project workspace presets, in-app toolkit switcher, custom context menus, centered topbar search, shared UI controls, and guided empty states.
- **In-App Feedback & Combined Web Deploy:** Added an in-app feedback dialog backed by the Cloudflare Worker GitHub Issues relay (`feedback.addvaluestudios.com`) and combined GitHub Pages landing + `/app` deployment.

## v0.1.0 (2026-12-13)

- First downloadable desktop launcher release (`Production Suite.exe` for Windows x64, `production-suite` for Linux x64/arm64 and macOS arm64/amd64) embedding the offline-first PWA on `http://localhost:8742` with 192×192 and 512×512 PNG icons for Desktop/Taskbar PWA installation.
- Includes all v2 workflow modules (script editor, breakdown, stripboard, shot lists, storyboards, mood boards, casting, budget, calendar, set log / DPR, releases, StudioBinder CSV import, and local `avps-mcp` MCP server).

### step 6.6

- A call sheet can be saved as one HTML file the cast and crew open on a phone. The file is self-contained, under 300 KB, and makes no requests when opened. Shared phone numbers are tap-to-call, and a location with coordinates is tap-to-map. For cast still hides crew phone numbers.

### step 6.5

- A call sheet can be previewed for desktop, phone, and print, then saved as one PDF or a zip of one PDF per person. For cast hides crew phone numbers. Each person's file uses the shoot day and their initials, and only their copy includes their private note.

### step 6.4

- A call sheet can fetch the National Weather Service forecast for a shoot location in the United States. The weather fields can still be typed by hand when the location is outside that coverage, the device is offline, or the forecast does not come back.

### step 6.3

- The call sheet builder picks a shoot day and fills scenes, cast with ids, locations, and the general call. Call times, department and production notes, and links are edited on the project.

### step 6.2

- Shoot locations live on the project: address, coordinates, parking, a contact, scouting notes, a group, and the nearest hospital. Look up address and Find nearest hospital call OpenStreetMap Nominatim at one request a second. Every field can still be typed by hand, including while offline. The map link opens OpenStreetMap, and Locations shows "Map data (c) OpenStreetMap contributors" because About is not built yet. A browser may be unable to read a Nominatim success response until that service sends Access-Control-Allow-Origin; the screen then uses the no-match or no-hospital sentence and keeps what you typed.

### step 6.1

- Contacts live on this device, with a role, a department, a photo, notes, and an international phone or email. Show on call sheets defaults to name and role. A department can stay with the company or be used on this project. Remove from project drops that assignment. Remove from this device drops the person.

### step 5.4

- Sides export the script pages for a shoot day, a set of scenes, a set, or a character. Another scene on a shared page is struck through and marked NOT SHOOTING. A PDF import copies the original pages. A missing original page asks for a re-import.

### step 5.3

- Reports export a one-liner, a shooting schedule, and a Day Out of Days chart, each as a PDF and a CSV. The one-liner lists every scene still shooting. The shooting schedule and the Day Out of Days leave the boneyard out, and a character on two strips the same day counts once. Saving the one-liner says "One-liner saved".

### step 5.2

- Reports export breakdown sheets, a breakdown summary, an element list, and a character list. Each one can be limited to a category or a scene. Omitted scenes stay out unless that scene is chosen.

### step 5.1

- Export script PDF writes the paginated script. Page numbers start on the second page. The file names the production, not this device.

### step 4.5

- A schedule can be duplicated, renamed, or switched. Each change is its own undo step.

### step 4.4

- Sort strips by set, interior or exterior, day or night, or cast. Undo puts the order back.

### step 4.3

- A strip can edit its scene and cast. Selected strips can take a location or a cast member together. Zoom in and Zoom out scale the board. Each day shows its eighths, estimated time, and an empty day stays at zero.

### step 4.2

- Strips move by drag or by Space, arrows, and Esc. Day breaks and meal, move, and note banners split the board. A day break cannot be dropped in the boneyard. Deleting a strip parks it there, or removes it, and Undo puts it back.

### step 4.1

- Each scene that is still shooting has one strip, labelled by interior or exterior and day or night. A schedule with no script can add a strip by hand.

### step 3.7

- Export elements CSV writes each element's name, categories, cast ID, notes, source, status, and scene numbers.

### step 3.6

- The script reader suggests props, vehicles, animals, stunts, and effects. They stay suggestions until Accept or Reject. The breakdown shows an Estimate of pages, scenes, speaking roles, locations, and shoot days at an editable pages-per-day pace.

### step 3.5

- An element opens to its name, notes, categories, and the scenes it is on. Merge, rename, and remove apply everywhere. Ctrl+F finds scenes and elements. J and K move between scenes.

### step 3.4

- The selected scene has notes, a synopsis, a set, a shoot location, prep and shoot estimates, and a story day. Omit and restore stay on the scene row. A scene with no elements says it is not broken down.

### step 3.3

- Select script text and tag it with keys 1 to 9 or Tag as. The tag keeps its words. If those words are deleted, the breakdown says the tag text was not found. An element can be added to a scene without appearing in the text.

### step 3.2

- Speaking characters become cast elements, numbered from their first line. Renumber cast IDs puts those numbers back in appearance order.

### step 3.1

- A new project starts with the breakdown categories. Each chip has a colour and a letter. An element can belong to more than one category.

### step 2.6

- Each scene records its length in eighths from the Letter or A4 page layout. Page count follows that layout.

### step 2.5

- Scene numbers stay put when the script is locked. A scene inserted after 12 becomes 12A. An omitted scene stays in the list as OMITTED and can be restored.

### step 2.4

- The import check report shows the source beside the parsed scenes, lists cues and all-caps action lines, and opens the breakdown.

### step 2.3

- Text import finds scene headings, then reads them as Fountain. A text-layer PDF keeps its page numbers and the original file. A PDF with no text is refused. Scene eighths stay unset until pagination. The PDF page count is the import report page count until then.

### step 2.2

- Final Draft import reads the script and its tags. A file that is not valid XML is refused and creates nothing.

### step 2.1

- Fountain import reads a script into scenes, including speaking characters and dual dialogue.

### step 1.4

- Settings > Export writes the project as JSON. The file has no API key field.

### step 1.3

- A project file is a zip named .avps. Save writes it. An older file is upgraded in memory, and a newer file is refused.

### step 1.2

- Projects stay on this device. Home lists them, and undo brings back a deleted project.

### step 1.1

- Immutable project document, zod schema, and commands. Undo and redo keep up to 200 previous documents.

### step 0.3

- Installable PWA. An update shows "Update ready. Reload to update." and does not reload on its own. Reload flushes autosave and stays disabled during an export.

### step 0.2

- App shell, system theme with Light and Dark pins, and density that follows the window and pointer.

### step 0.1

- Repository, AGPL-3.0-or-later, licence and token checks, and an empty app that passes `npm run verify`.
