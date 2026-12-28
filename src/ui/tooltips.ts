import { copy } from './copy'

const STORAGE_KEY = 'avps.tooltips'

export function readTooltipsEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw === '0' || raw === 'false') return false
    return true
  } catch {
    return true
  }
}

export function writeTooltipsEnabled(enabled: boolean): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    // Storage may be unavailable in private browsing.
  }
  return enabled
}

const navTips: Record<string, string> = {
  '#/home': 'Return to Home to switch between projects or start a new one.',
  '#/script': 'Write, edit, import, lock, or export your screenplay (PDF, Fountain, Final Draft).',
  '#/ideas': 'Capture on-the-go story ideas and voice beats linked to your scenes.',
  '#/location-scout': 'Capture location scout photos, GPS coordinates, and parking/power notes that sync into Locations.',
  '#/previs': 'Edit multi-track nonlinear pre-vis timelines, capture test footage, export to Premiere/Resolve/FCP/Avid/OTIO, and render screening videos.',
  '#/mood-boards': 'Collect visual reference images, colour palettes, and lookbook notes grouped by scene, character, or location.',
  '#/breakdown': 'Read scenes and highlight text to tag cast, props, wardrobe, vehicles, and other elements.',
  '#/elements': 'Browse, edit notes on, rename, merge, or export every breakdown element across your script.',
  '#/casting': 'Build per-character face boards, review actor profiles, demos, and audition tapes, shortlist 1st/2nd/3rd choices, and book cast into your project.',
  '#/stripboard': 'Drag or keyboard-move scenes into shoot days, add day breaks and banners, and manage schedule versions.',
  '#/calendar': 'View shoot days, non-shoot days, custom prep milestones, and department prep checklists, and export .ics calendars.',
  '#/budget': 'Build a line-item production budget linked live to shoot days, cast work/hold days, and location days.',
  '#/shot-lists': 'Plan camera setups, lenses, and movements — with or without a screenplay — and export PDF or CSV.',
  '#/storyboards': 'Sketch or upload frames, play timed animatics with scratch audio, and export PDF, CSV, EDL, or WebM.',
  '#/floor-plans': 'Design overhead camera blocking, animated motion paths, lighting plots, 180° line of action, and synced shot lists, with PDF or SVG export.',
  '#/reports': 'Export print-ready breakdown sheets, element/character lists, one-liners, shooting schedules, and Day Out of Days.',
  '#/call-sheets': 'Build daily call sheets from your shoot days with call times, locations, weather, and PDF/mobile HTML exports.',
  '#/set-log': 'Check off completed scenes and shots on set, export Daily Production Reports (DPR), log takes to CSV, track gear pack sheets, and print release PDFs.',
  '#/sides': 'Generate print-ready script sides filtered by shoot day, scene, or character.',
  '#/contacts': 'Manage your on-device cast and crew directory, import/export CSVs, assign project roles, and print a crew list PDF.',
  '#/locations': 'Store shoot addresses, parking, scouting notes, map links, and nearest hospital details.',
  '#/settings': 'Adjust theme, editor preferences, project paper size, full backups, StudioBinder CSV import, and keyboard shortcuts.',
}

const labelTips: Record<string, string> = {
  [copy.newProject]: 'Name and open a new blank project saved on this device.',
  [copy.importScript]: 'Import a Fountain, Final Draft (.fdx), plain text, or text-layer PDF screenplay into a new project.',
  [copy.openSample]: 'Open the built-in Harvest Moon sample project to explore the suite.',
  [copy.openProjectFile]: 'Open a .avps project archive file from disk.',
  [copy.exportAllProjects]: 'Save every project on this device, including archived ones, as one zip of .avps files.',
  [copy.importAllProjects]: 'Import every project from an Export all projects backup, or from a zip of .avps files.',
  [copy.saveProjectFile]: 'Save the active project to a portable .avps file on disk (Ctrl+S).',
  [copy.downloadProjectFile]: 'Download the active project as a portable .avps file (Ctrl+S).',
  [copy.feedbackLabel]: 'Report a bug, suggest a feature, or send feedback directly to the team.',
  [copy.helpTipsLabel]: 'Toggle hover and focus help tooltips on or off across the app.',
  [copy.renameProject]: 'Change this project’s title.',
  [copy.archiveProject]: 'Hide this project from the main list without deleting it.',
  [copy.restoreProject]: 'Move this archived project back to your active list.',
  [copy.deleteProject]: 'Remove this project from this device. Saved .avps files on disk are never touched.',
  [copy.hideUnused]: 'Hide tabs you do not need for this project. Settings always stays visible.',
  [copy.group]: 'Optional label (such as Features or Shorts) to organize projects on Home.',
  [copy.startWriting]: 'Start a new Fountain screenplay right inside this project.',
  [copy.scriptEditorTab]: 'Edit your Fountain screenplay with live formatted preview and formatting helpers.',
  [copy.beatCardsTab]: 'View and reorder scenes as index cards with editable beat synopses synced to Fountain.',
  [copy.titlePageTab]: 'Edit Title, Credit, Author, Draft date, and Contact fields for the cover page.',
  [copy.snapshotsTab]: 'Save named revision drafts, compare line diffs, or restore an earlier draft.',
  [copy.layoutSplit]: 'Show the Fountain editor and formatted preview side by side with synced scrolling.',
  [copy.layoutPage]: 'Write in a centered single-column screenplay page view.',
  [copy.layoutPreview]: 'Read the full formatted screenplay with page break dividers.',
  [copy.layoutFocus]: 'Hide chrome for distraction-free screenwriting (press Esc or Exit focus to return).',
  [copy.sceneNavigatorToggle]: 'Toggle the clickable Scene Navigator outline to jump or reorder scenes.',
  [copy.inlineNotesToggle]: 'Toggle the inline [[notes]] panel to view or jump to script notes.',
  [copy.insertInlineNote]: 'Insert an inline [[note]] at the cursor (excluded from print PDFs).',
  [copy.importReplaceScript]: 'Expand the script importer to bring in a Fountain, FDX, TXT, or PDF file.',
  [copy.emphasisBold]: 'Wrap or unwrap selection in **bold** (Ctrl+B).',
  [copy.emphasisItalic]: 'Wrap or unwrap selection in *italic* (Ctrl+I).',
  [copy.emphasisUnderline]: 'Wrap or unwrap selection in _underline_ (Ctrl+U).',
  [copy.undo]: 'Undo the last edit (Ctrl+Z).',
  [copy.redo]: 'Redo the last undone edit (Ctrl+Y / Ctrl+Shift+Z).',
  [copy.insertSceneHeading]: 'Insert a formatted INT./EXT. scene heading at the cursor.',
  [copy.insertDualDialogue]: 'Insert a side-by-side dual dialogue template using Fountain’s ^ marker.',
  [copy.insertIntercut]: 'Insert an INTERCUT WITH heading for parallel scenes.',
  [copy.insertMontage]: 'Insert a BEGIN MONTAGE / END MONTAGE block.',
  [copy.insertTransition]: 'Insert a right-aligned transition (such as CUT TO:).',
  [copy.lockScript]: 'Lock scene numbers so newly inserted scenes become A-scenes (like 12A).',
  [copy.unlockScript]: 'Unlock the script so you can edit text and renumber scenes freely.',
  [copy.exportScriptPdf]: 'Generate a print-ready black-on-white screenplay PDF.',
  [copy.exportFountain]: 'Export the plain-text .fountain screenplay file.',
  [copy.exportFdx]: 'Export a Final Draft (.fdx) XML file including title page, scene numbers, and breakdown tags.',
  [copy.readScript]: 'Scan the script locally (no AI or internet) to suggest cast, props, vehicles, and other elements.',
  [copy.renumberCast]: 'Assign sequential cast ID numbers to speaking characters in order of appearance.',
  [copy.exportElementsCsv]: 'Download all breakdown elements and their scenes as a CSV spreadsheet.',
  [copy.addDayBreak]: 'Insert a shoot day divider on the stripboard (shortcut: D).',
  [copy.stripViewGeo]: 'Switch to the Geographical Stripboard to visualize scouted locations, scenes, and travel times around Home base.',
  [copy.geoPullFromScout]: 'Pull locations from Location Scout onto the geographical map with scene numbers and travel-time links.',
  [copy.geoAutoLayoutGps]: 'Arrange GPS-tagged locations geographically around Home base (north up, west left).',
  [copy.geoColorByDay]: 'Color-code location bubbles automatically by their scheduled shoot day.',
  [copy.geoOutlineByTime]: 'Outline bubbles automatically by scene time of day: yellow = Day, black = Night, red = Sunset.',
  [copy.geoConnectMode]: 'Click two bubbles on the map to draw a travel-time connector between them.',
  [copy.geoExportSvg]: 'Export the geographical stripboard as a crisp SVG diagram for production meetings.',
  [copy.geoSyncTeamsFromScout]: 'Automatically create a separate regional geo map (each with its own Home base) for every team/region tagged in Location Scout.',
  [copy.geoViewAllTeams]: 'View every production team’s regional geo map side by side on one screen.',
  [copy.addBanner]: 'Insert a meal break, company move, or schedule note banner.',
  [copy.addStrip]: 'Add a manual strip directly to the stripboard without needing a script scene.',
  [copy.sortStrips]: 'Auto-order unscheduled or scheduled strips using up to three sort levels (undoable with Ctrl+Z).',
  [copy.sortThenBy]: 'Optional second sort key used to break ties within each shoot day.',
  [copy.sortAndBy]: 'Optional third sort key used to break remaining ties.',
  [copy.duplicateSchedule]: 'Clone the current stripboard into a new schedule version to compare plans.',
  [copy.zoomIn]: 'Increase stripboard detail density (Ctrl+=).',
  [copy.zoomOut]: 'Zoom out to see more shoot days at once (Ctrl+-).',
  [copy.splitView]: 'Open a side-by-side second pane for Boneyard, another schedule version, or another shoot unit.',
  [copy.rightPaneLabel]: 'Choose whether the right pane shows the Boneyard, another schedule version, or another unit.',
  [copy.stripCompact]: 'Show single-line strips with Cast ID pills and badges.',
  [copy.stripDetailed]: 'Expand strips to show location, story day, synopsis, and cast names.',
  [copy.filterHighlight]: 'Dim non-matching strips while keeping shoot days visible for context.',
  [copy.filterIsolate]: 'Hide non-matching strips to focus only on matching scenes.',
  [copy.clearFilters]: 'Reset all stripboard filters.',
  [copy.scheduleStartDate]: 'First calendar date of this schedule; shoot day dates auto-calculate and skip non-shoot days.',
  [copy.shootUnit]: 'Assign a unit name such as Main Unit, 2nd Unit, or Splinter Unit.',
  [copy.addUnit]: 'Create a new schedule board for an additional shooting unit.',
  [copy.calendarAndConstraints]: 'Manage non-shoot days (off, holiday, prep, travel) and cast or location blackout dates.',
  [copy.addNonShootDay]: 'Add a weekend/off, holiday, prep, or travel day to automatically skip when computing shoot dates.',
  [copy.addBlackoutDate]: 'Mark a date as unavailable so the stripboard flags scheduling conflicts.',
  [copy.transferToRight]: 'Transfer this strip to the right pane (Alt+Right).',
  [copy.transferToLeft]: 'Transfer this strip to the left pane (Alt+Left).',
  [copy.addShotList]: 'Create a new shot list (for example Main Unit or Day 1).',
  [copy.addShot]: 'Add a new camera shot row to the current shot list.',
  [copy.addShotFromLine]: 'Turn the highlighted script line into a pre-filled shot row.',
  [copy.transferFromStoryboard]: 'Copy frames from a storyboard straight into this shot list.',
  [copy.exportShotListPdf]: 'Export this shot list as a print-ready black-on-white PDF.',
  [copy.exportShotListCsv]: 'Export this shot list as a CSV spreadsheet.',
  [copy.addStoryboard]: 'Create a new visual storyboard for frames and sketches.',
  [copy.addFrame]: 'Add a new blank storyboard frame card.',
  [copy.addFrameFromLine]: 'Attach a new storyboard frame linked to the selected script line.',
  [copy.exportStoryboardPdf]: 'Export a 2x3 visual storyboard sheet PDF with embedded frame images.',
  [copy.exportStoryboardCsv]: 'Export storyboard frame numbers, scenes, and notes as CSV.',
  [copy.exportBreakdownSheets]: 'Export per-scene breakdown sheets as a print-ready PDF.',
  [copy.exportBreakdownSummary]: 'Export a high-level breakdown summary PDF.',
  [copy.exportElementList]: 'Export a grouped list of all breakdown elements as PDF.',
  [copy.exportCharacterList]: 'Export speaking characters, cast IDs, and scene counts as PDF.',
  [copy.exportOneLinerPdf]: 'Export a compact one-line-per-scene schedule PDF.',
  [copy.exportOneLinerCsv]: 'Export the one-liner schedule as CSV.',
  [copy.exportShootingSchedulePdf]: 'Export the detailed day-by-day shooting schedule PDF.',
  [copy.exportShootingScheduleCsv]: 'Export the shooting schedule as CSV.',
  [copy.exportDoodPdf]: 'Export the Day Out of Days (W/S/H/F) cast chart as PDF.',
  [copy.exportDoodCsv]: 'Export the Day Out of Days cast chart as CSV.',
  [copy.exportSidesPdf]: 'Export print-ready script sides with non-matching scenes struck through.',
  [copy.exportCallSheetPdf]: 'Export the daily call sheet as a print-ready black-on-white PDF.',
  [copy.exportPdfEachPerson]: 'Export a zip containing personalized call sheet PDFs for each cast/crew member.',
  [copy.exportPhoneCallSheet]: 'Export a standalone, offline-ready mobile HTML call sheet that opens without an account.',
  [copy.forCast]: 'Hide crew phone numbers on exported call sheets while keeping emergency info.',
  [copy.getForecast]: 'Fetch a US National Weather Service forecast for the shoot location (requires internet).',
  [copy.lookUpAddress]: 'Look up GPS coordinates via OpenStreetMap Nominatim (requires internet).',
  [copy.findHospital]: 'Find the nearest hospital near this location’s coordinates (requires internet).',
  [copy.addContact]: 'Save a person to your device-wide contacts library so they can be reused across projects.',
  [copy.importContactsCsv]: 'Import cast or crew contacts from a CSV file into your device library.',
  [copy.exportContactsCsv]: 'Export visible contacts (with project roles) to a CSV spreadsheet.',
  [copy.crewListWatermark]: 'Optional text printed in the footer of every page of the Crew List PDF.',
  [copy.exportCrewListPdf]: 'Export a print-ready crew contact sheet PDF grouped by department.',
  [copy.exportEverything]: 'Export the active project document as pretty-printed, schema-valid JSON.',
  [copy.exportFullArchive]: 'Export a .zip bundle containing project JSON, Fountain, Final Draft (.fdx), and every CSV.',
  [copy.reloadFromDisk]: 'Re-read the linked .avps file from disk into this open project (creates a backup first).',
  [copy.studioBinderChooseFile]: 'Pick a StudioBinder CSV export to auto-detect its type and map columns before importing.',
  [copy.studioBinderImportAction]: 'Import the mapped CSV rows into your project in a single undoable step.',
  [copy.openShortcuts]: 'View all keyboard shortcuts across the app (shortcut: ?).',
  [copy.addMoodBoard]: 'Create a new visual mood board scoped to the overall look, a scene, a character, or a location.',
  [copy.uploadMoodImages]: 'Upload one or more reference images and automatically extract their dominant colour palette.',
  [copy.exportLookbookPdf]: 'Export a clean print-ready lookbook PDF with embedded reference images, palettes, and captions.',
  [copy.sketchFrame]: 'Open the in-app drawing & markup canvas to sketch or annotate over this storyboard frame.',
  [copy.sketchToolPen]: 'Freehand pen tool for rough storyboard drawings and callouts.',
  [copy.sketchToolLine]: 'Drag to draw a straight perspective or horizon line.',
  [copy.sketchToolArrow]: 'Drag to draw a directional camera or actor movement arrow.',
  [copy.sketchToolEraser]: 'Erase drawn strokes without removing the underlying frame photo.',
  [copy.sketchUndo]: 'Undo the last drawn stroke (Ctrl+Z).',
  [copy.sketchRedo]: 'Redo the last undone stroke (Ctrl+Y / Ctrl+Shift+Z).',
  [copy.sketchClear]: 'Clear all strokes on the drawing layer.',
  [copy.sketchOnionSkin]: 'Show a faint translucent overlay of the previous frame for continuity.',
  [copy.sketchDrawOver]: 'Use the frame’s existing image as the background so you can mark up scout photos.',
  [copy.sketchSave]: 'Save the finished sketch as a PNG image on this storyboard frame.',
  [copy.storyboardModeFrames]: 'Edit, upload, sketch, and reorder individual storyboard frame cards.',
  [copy.storyboardModeAnimatic]: 'Play storyboard frames as a timed pre-vis animatic with aspect mattes, scratch audio, and EDL/WebM export.',
  [copy.animaticPlay]: 'Start real-time animatic playback with synced scratch audio.',
  [copy.animaticPause]: 'Pause animatic playback at the current timecode.',
  [copy.animaticExportEdl]: 'Export a CMX 3600 EDL file for DaVinci Resolve or Premiere Pro.',
  [copy.animaticExportWebm]: 'Record and download a timed WebM video of this animatic using browser canvas capture.',
  [copy.addFloorPlan]: 'Create a new 2D top-down camera and lighting floor plan.',
  [copy.floorPlanAddCenter]: 'Place a new item of the chosen kind onto the floor plan canvas.',
  [copy.exportFloorPlanPdf]: 'Export a black-on-white vector floor plan PDF with item legend.',
  [copy.exportFloorPlanSvg]: 'Export the 2D floor plan diagram as a scalable SVG vector file.',
  [copy.revisionColorLabel]: 'Choose the industry revision draft colour (White, Blue, Pink, Yellow, Green, or Goldenrod) for headers and badges.',
  [copy.revisionDateLabel]: 'Optional revision draft date printed in the script PDF header.',
  [copy.revisionBaselineLabel]: 'Compare the current screenplay against this snapshot to display right-margin * change bars.',
  [copy.useAsBaseline]: 'Compare the current script against this snapshot to show right-margin * change bars.',
  [copy.exportRevisedPagesPdf]: 'Export a screenplay PDF containing only pages changed since the baseline snapshot, keeping original page numbers.',
  [copy.mergeScriptRevision]: 'Merge the new draft into this project while preserving scene IDs, stripboard positions, notes, and matching breakdown tags.',
  [copy.replaceScriptAction]: 'Replace the current script and scenes from scratch (existing tags and strip positions will be reset).',
  [copy.elementsTabManage]: 'Manage breakdown categories, elements, profiles, merges, and CSV exports.',
  [copy.elementsTabPrep]: 'Track department prep status, vendor or source, reference photos, and export printable pull lists.',
  [copy.elementsTabContinuity]: 'Track Cast x Story Day wardrobe, hair & makeup looks, continuity notes, and reference photos.',
  [copy.tagAllOccurrences]: 'Scan every non-omitted scene for untagged mentions of this element and tag selected matches in one undoable step.',
  [copy.tagAllWholeWord]: 'Match whole words only so partial words are not tagged by mistake.',
  [copy.prepStatusLabel]: 'Track whether this element is Needed, Sourced, Rented, or Ready on Set.',
  [copy.prepVendorLabel]: 'Record the rental house, prop shop, or device contact supplying this element.',
  [copy.prepUploadPhoto]: 'Attach a reference photo stored locally in this project archive.',
  [copy.exportPullListPdf]: 'Export a print-ready black-on-white department pull list PDF grouped by category.',
  [copy.continuityAddStoryDayAction]: 'Add a custom story day column to the wardrobe and hair & makeup continuity matrix.',
  [copy.continuitySaveLook]: 'Save this character’s wardrobe, hair & makeup, and continuity notes for the selected story day.',
  [copy.exportContinuityPdf]: 'Export a print-ready black-on-white Cast x Story Day wardrobe and hair & makeup continuity sheet PDF.',
  [copy.calendarTabSchedule]: 'View shoot days, non-shoot days, milestones, and dated prep tasks in Month or Agenda view.',
  [copy.calendarTabTasks]: 'Track pre-production checklists by department with due dates and completion checkboxes.',
  [copy.calendarViewMonth]: 'Display calendar entries in a monthly grid.',
  [copy.calendarViewAgenda]: 'Display calendar entries in a chronological agenda list.',
  [copy.calendarPrevMonth]: 'Go to the previous calendar month.',
  [copy.calendarNextMonth]: 'Go to the next calendar month.',
  [copy.calendarExportIcs]: 'Download an RFC 5545 .ics calendar file for Apple Calendar, Google Calendar, or Outlook.',
  [copy.calendarAddEventAction]: 'Add a prep, casting, rehearsal, scout, gear, wrap, or milestone event to the calendar.',
  [copy.prepTaskAddAction]: 'Add a department prep task with an optional due date.',
  [copy.budgetCurrencyLabel]: 'Choose the display and export currency for this project budget.',
  [copy.budgetExportCsv]: 'Export all budget lines, resolved schedule quantities, and totals as a CSV spreadsheet.',
  [copy.budgetExportPdf]: 'Export a print-ready black-on-white budget summary and line-item PDF.',
  [copy.budgetAddLineAction]: 'Add a manual or schedule-linked line item to the production budget.',
  [copy.budgetLinkModeLabel]: 'Link quantity to active schedule shoot days, cast work/hold days, or location days so stripboard edits update cost live.',
  [copy.openSetLogCheckoff]: 'Jump to Set log & DPR to check off completed scenes and planned shots on set.',
  [copy.setLogTabDpr]: 'Check off completed scenes and shots on set, record daily timestamps and delays, and export the Daily Production Report PDF.',
  [copy.setLogTabTakes]: 'Log camera takes, circle takes, lenses, camera/sound rolls, continuity notes, and reference stills, then export CSV for editorial.',
  [copy.setLogTabGear]: 'Track owned, rented, and borrowed equipment across departments with packed and returned checkboxes and PDF export.',
  [copy.setLogTabReleases]: 'Generate pre-filled black-on-white Talent Release, Location Release, and Crew Deal Memo PDFs completely offline.',
  [copy.dprExportPdf]: 'Export a print-ready black-on-white Daily Production Report PDF for the selected shoot day.',
  [copy.dprSaveLog]: 'Save daily timestamps, delays, and wrap notes to this shoot day’s Daily Production Report.',
  [copy.takeLogAddAction]: 'Record this take in the script supervisor continuity log and advance the suggested take number.',
  [copy.takeLogExportCsv]: 'Export the take log as an editorial-ready CSV for DaVinci Resolve, Premiere Pro, or Avid.',
  [copy.gearAddAction]: 'Add this equipment item to the project gear pack sheet.',
  [copy.gearExportPdf]: 'Export a print-ready black-on-white Gear Pack Sheet PDF grouped by department.',
  [copy.releaseExportTalentPdf]: 'Export a pre-filled black-on-white Talent / Appearance Release PDF.',
  [copy.releaseExportLocationPdf]: 'Export a pre-filled black-on-white Location Release PDF.',
  [copy.releaseExportDealMemoPdf]: 'Export a pre-filled black-on-white Crew Deal Memo PDF.',
  [copy.projectSearchLabel]: 'Search scenes, cast, locations, shots, floor plans, and notes across the whole project (Ctrl+K).',
  [copy.syncSendFile]: 'Share a project update file to another device via Share Sheet or download.',
  [copy.syncMergeFile]: 'Merge incoming scout photos, ideas, sketches, or set logs from another device without overwriting unrelated work.',
  [copy.previsExportBundleZip]: 'Download a complete .zip bundle containing FCPXML, Premiere/FCP7 XML, OpenTimelineIO, CMX 3600 EDL, conform instructions, and all source media.',
  [copy.previsExportFcpxml]: 'Export Apple Final Cut Pro XML (FCPXML 1.10) for Final Cut Pro and DaVinci Resolve.',
  [copy.previsExportPremiereXml]: 'Export Premiere Pro / FCP7 XML (XMEML v5) for Premiere Pro, DaVinci Resolve, Kdenlive, Shotcut, and Lightworks.',
  [copy.previsExportOtio]: 'Export OpenTimelineIO (.otio) for DaVinci Resolve, Avid Media Composer, Premiere Pro, Blender VSE, and Nuke Studio.',
  [copy.previsExportEdl]: 'Export a CMX 3600 EDL with reel names, dissolves, source filenames, and markers for Avid, Resolve, or Premiere.',
  [copy.previsVideoExportAction]: 'Render and download a playable MP4 or WebM screening video with composited tracks, transitions, mattes, and mixed audio.',
  [copy.previsSplitAtPlayhead]: 'Razor-split the selected clip (or all unlocked clips under the playhead) non-destructively (shortcut: S).',
  [copy.previsAddMarker]: 'Place an editorial marker at the current playhead timecode (shortcut: M).',
  [copy.previsImportTestFootage]: 'Import camera tests, lens tests, and rehearsal takes into the pre-vis bin without placing them on the timeline yet.',
  [copy.previsReplaceSelectedClip]: 'Keep the selected clip’s timing and shot identity, and swap in this test footage.',
  [copy.castingBookActorAction]: 'Lock this actor for the role, link them into Contacts & Call Sheets, sync blackout dates to Stripboard/DOOD, and optionally add a cast budget line.',
  [copy.castingExportFaceBoardPdf]: 'Export a print-ready black-on-white Face Board PDF for this character with headshots, shortlist ranks, and notes.',
  [copy.castingExportEnsemblePdf]: 'Export a print-ready Ensemble Lookbook PDF showing shortlisted and booked actors across roles.',
  [copy.castingExportBreakdownPdf]: 'Export a print-ready Character Casting Breakdown Sheet PDF.',
  [copy.castingCopyBreakdown]: 'Copy formatted casting breakdown text ready to paste into Actors Access, Backstage, or Casting Networks.',
  [copy.castingScheduleAudition]: 'Add an audition or callback session to your Production Calendar.',
  [copy.castingSaveToPoolAction]: 'Save this actor profile to your device-wide Talent Pool for reuse on future projects.',
}

/** Resolve contextual help text for any hovered or focused interactive element. */
export function resolveHelpTip(target: HTMLElement): string | null {
  const explicit = target.dataset.tip?.trim()
  if (explicit) return explicit

  if (target instanceof HTMLAnchorElement) {
    const hash = target.getAttribute('href') ?? ''
    if (navTips[hash]) return navTips[hash]!
  }

  const aria = target.getAttribute('aria-label')?.trim()
  if (aria) {
    if (labelTips[aria]) return labelTips[aria]!
    if (aria.startsWith('Project actions for ')) {
      return 'Open menu to rename, group, archive, hide unused tabs, or delete this project.'
    }
    if (aria.startsWith('Move strip,')) {
      return 'Drag or press Space then Arrow keys to move this strip to another day or position.'
    }
  }

  const text = target.textContent?.replace(/\s+/g, ' ').trim() ?? ''
  if (text && labelTips[text]) return labelTips[text]!
  if (text.startsWith('Show archived')) {
    return 'Show or hide archived projects on Home.'
  }

  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement
  ) {
    const wrappingLabel = target.closest('label')
    if (wrappingLabel) {
      const labelText = labelOnlyText(wrappingLabel)
      if (labelText && labelTips[labelText]) return labelTips[labelText]!
    }
  }

  return null
}

function labelOnlyText(label: HTMLLabelElement): string {
  let out = ''
  for (const node of label.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) out += node.textContent ?? ''
  }
  return out.replace(/\s+/g, ' ').trim()
}
