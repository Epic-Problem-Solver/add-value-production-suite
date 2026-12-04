export function expiredBackupIds(backups: { id: string; savedAt: string }[], keep = 5): string[] {
  if (backups.length <= keep) return []
  const ordered = [...backups].sort(
    (a, b) => a.savedAt.localeCompare(b.savedAt) || a.id.localeCompare(b.id),
  )
  return ordered.slice(0, ordered.length - keep).map((item) => item.id)
}
