/** Exact UI copy. Strings match docs/spec.md section 6. Placeholders stay in {braces}. */

export const copy = {
  appName: 'Production Suite',
  fullName: 'Add Value Production Suite',
  importScript: 'Import script',
  saveProjectFile: 'Save project file',
  downloadProjectFile: 'Download project file',
  projectFileSaved: 'Project file saved',
  tagAs: 'Tag as',
  suggestionsHeaderExample: 'Suggested by the script reader (12)',
  accept: 'Accept',
  reject: 'Reject',
  acceptAllInScene: 'Accept all in this scene',
  estimatorSummaryExample:
    'Estimate: 98 pages, 54 scenes, 14 speaking roles, 9 locations, about 12 to 15 shoot days at 6 to 8 pages a day.',
  estimateWord: 'Estimate',
  addDayBreak: 'Add day break',
  addBanner: 'Add banner',
  addStrip: 'Add strip',
  sortStrips: 'Sort strips',
  sortBySet: 'By set',
  sortIntExt: 'INT/EXT',
  sortDayNight: 'Day/Night',
  sortCast: 'Cast',
  stripsSortedUndo: 'Strips sorted. Undo',
  stripToBoneyardUndo: 'Strip moved to the boneyard. Undo',
  stripDeletedUndo: 'Strip deleted. Undo',
  deleteProjectExample:
    "Delete 'Harvest Moon' from this device? Your project file on disk is not touched.",
  deleteProject: 'Delete project',
  keep: 'Keep',
  exportCallSheetPdf: 'Export call sheet PDF',
  exportPdfEachPerson: 'Export a PDF for each person',
  exportPhoneCallSheet: 'Export phone call sheet',
  forCast: 'For cast (hide crew phone numbers)',
  exportSidesPdf: 'Export sides PDF',
  appearance: 'Appearance',
  theme: 'Theme',
  themeSystem: 'System',
  themeLight: 'Light',
  themeDark: 'Dark',
  themeHelp: "System follows this device's light or dark setting.",
  densityCompact: 'Layout: Compact. This window is wide and a mouse or trackpad is in use.',
  densityRoomy:
    'Layout: Roomy, with larger taps. This is a phone-sized window, or the main pointer is a touch screen.',
  densityCompactTouch:
    'Layout: Compact, with 44 px targets on the stripboard and buttons, because a touch screen is also available.',
  networkIntro:
    'Production Suite only goes online when you ask it to. Here is every service it can contact.',
  about: 'Add Value Production Suite {version}. Open source under AGPL-3.0. Source for this version: {link}.',
  supporters: 'Supporters',
  supportersEmpty: 'No supporters listed yet.',
  supportersCount: '{n} supporters',
  oneSupporter: '1 supporter',
  searchSupporters: 'Search supporters',
  searchSupportersPlaceholder: 'Example: Ada',
  playCredits: 'Play credits',
  pauseCredits: 'Pause credits',
  resumeCredits: 'Resume credits',
  showList: 'Show list',
  rollEnd: 'Thank you to everyone who supports Production Suite.',
  rollCapped: '...and {n} more. Search for any name.',
  supportersNoMatch: 'No supporters match “{query}”.',
  clearSearch: 'Clear search',
  supportersResultCount: '{shown} of {total} supporters',
  supportersUpdated: 'List updated {date}.',
  supportersStaleOffline: "Showing the list from {date}. You're offline.",
  supportersRefreshFailed: "Couldn't refresh the supporters list. Showing the list from {date}.",
  demoBanner: 'Demo: sample project, read-only. Nothing is saved.',
  getFullBuild: 'Get the full build',
  demoDisabled: 'Not in the demo. Get the full build.',
  portBusy: 'Port 8742 is in use by another program. Close that program and run this again.',
  supportersPrivacy:
    'Names appear only when a buyer asks to be listed. To remove a name, email {address}.',
  checkForUpdates: 'Check for updates',
  autoCheck: 'Check for updates automatically (at most once a day)',
  upToDate: "You're on the latest version, {version}.",
  updateAvailable: 'Update available: {version}. {notes}',
  getFromPurchase: 'Get it from your purchase',
  getTheSource: 'Get the source',
  whatsNew: "What's new",
  updateReady: 'Update ready. Reload to update.',
  reload: 'Reload',
  checking: 'Checking for updates…',
  updateOffline: "You're offline. Try again when you're online.",
  updateFailed: "Couldn't check for updates. Try again, or open the releases page.",
  support: 'Support: GitHub Discussions, or email {address}. We reply within 3 business days.',
  homeHeading: 'Home',
  homeEmpty: 'No projects yet. Import a script or open the sample project.',
  newProject: 'New project',
  openSample: 'Open sample project',
  openProjectFile: 'Open project file',
  showArchived: 'Show archived ({n})',
  projectsUnreadable:
    "Couldn't read saved projects on this device. Open your project file instead.",
  renameProject: 'Rename project',
  archiveProject: 'Archive project',
  restoreProject: 'Restore project',
  hideUnused: 'Hide unused features',
  group: 'Group',
  projectTitle: 'Project title',
  saving: 'Saving…',
  saved: 'Saved',
  storageMayClear: 'This browser may clear saved data. Save your project file often.',
  exportHeading: 'Export',
  exportEverything: 'Export everything',
  fdxUnreadable:
    "This Final Draft file couldn't be read. Re-save it from Final Draft and try again.",
  pdfNoText:
    'This PDF has no text to read. Export the script from your writing app as PDF, FDX or Fountain.',
  importDrop: 'Drop a script here, or choose a file. Fountain, Final Draft (.fdx), text or PDF.',
  importReading: 'Reading script…',
  importProgress: 'Reading script… {n}%',
  imported: 'Imported {scenes} scenes, {pages} pages.',
  openBreakdown: 'Open breakdown',
  noProblems: 'No problems found.',
  importReportHeading: 'Import check report',
  breakdownEmpty: 'No script yet. Import one, or add scenes by hand.',
  newerFile:
    'This project was saved by a newer version of Production Suite. Check for updates, then open it again.',
  upgradedFile:
    "This project was upgraded from an older format. Saving will update the file. Older versions of the app can't open it after that.",
} as const

export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole)
}

export function deleteProjectConfirm(title: string): string {
  return `Delete '${title}' from this device? Your project file on disk is not touched.`
}

export function replaceScriptConfirm(title: string): string {
  return `Replace the script in '${title}'?`
}
