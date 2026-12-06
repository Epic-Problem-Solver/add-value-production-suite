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

/** A report download name. Windows-forbidden characters are removed. */
export function reportFileName(title: string, label: string, extension: 'pdf' | 'csv' = 'pdf'): string {
  const cleaned = stripWindowsName(title).replace(/[. ]+$/g, '').trim()
  const base = cleaned.length > 0 ? cleaned : 'project'
  const suffix = stripWindowsName(label).replace(/[. ]+$/g, '').trim() || 'report'
  return `${base} ${suffix}.${extension}`
}
