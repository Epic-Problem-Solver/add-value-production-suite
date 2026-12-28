const forbidden = '<>:"/\\|?*'

/** Drops characters Windows refuses in a file name, including control characters. */
export function stripWindowsName(value: string): string {
  let out = ''
  for (const char of value) {
    if (char.charCodeAt(0) < 32 || forbidden.includes(char)) continue
    out += char
  }
  return out
}

/** A download name. Windows-forbidden characters are removed. */
export function projectFileName(title: string): string {
  const cleaned = stripWindowsName(title).replace(/[. ]+$/g, '').trim()
  const base = cleaned.length > 0 ? cleaned : 'project'
  return base.toLowerCase().endsWith('.avps') ? base : `${base}.avps`
}

/** A script PDF download name. Windows-forbidden characters are removed. */
export function scriptFileName(title: string): string {
  const cleaned = stripWindowsName(title).replace(/[. ]+$/g, '').trim()
  const base = cleaned.length > 0 ? cleaned : 'script'
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`
}

/** First letter of each word. File names use these instead of the full name. */
export function personInitials(name: string): string {
  const letters: string[] = []
  for (const word of name.split(/[^A-Za-z]+/)) {
    if (word.length === 0) continue
    letters.push(word.charAt(0).toUpperCase())
  }
  return letters.join('')
}

/** `2026-12-12_Day03_CallSheet_JD.pdf`. The date is omitted when the shoot day has none. */
export function callSheetFileName(date: string | undefined, dayNumber: number, initials = ''): string {
  const day = `Day${String(dayNumber).padStart(2, '0')}`
  const when = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}_` : ''
  const who = initials.length > 0 ? `_${initials}` : ''
  return `${when}${day}_CallSheet${who}.pdf`
}

/** Zip of the per-person call sheets. Same day stamp, no initials. */
export function callSheetZipName(date: string | undefined, dayNumber: number): string {
  return callSheetFileName(date, dayNumber).replace(/\.pdf$/, '.zip')
}

/** Shared phone call sheet. Same day stamp as the PDF, with no initials. */
export function callSheetHtmlName(date: string | undefined, dayNumber: number): string {
  return callSheetFileName(date, dayNumber).replace(/\.pdf$/, '.html')
}

/** A report download name. Windows-forbidden characters are removed. */
export function reportFileName(
  title: string,
  label: string,
  extension: 'pdf' | 'csv' | 'edl' | 'webm' | 'mp4' | 'svg' | 'png' | 'ics' | 'fcpxml' | 'xml' | 'otio' | 'zip' = 'pdf',
): string {
  const cleaned = stripWindowsName(title).replace(/[. ]+$/g, '').trim()
  const base = cleaned.length > 0 ? cleaned : 'project'
  const suffix = stripWindowsName(label).replace(/[. ]+$/g, '').trim() || 'report'
  return `${base} ${suffix}.${extension}`
}
