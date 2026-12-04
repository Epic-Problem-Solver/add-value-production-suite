import type { Project } from '../model'
import { getMedia, getProjectHandle, listOriginals, saveProjectHandle } from '../store/db'
import { packArchive } from './archive'
import { saveProjectFile } from './save'

export async function writeOpenProject(project: Project): Promise<'saved' | 'aborted'> {
  const media = []
  for (const [hash, ref] of Object.entries(project.media)) {
    const stored = await getMedia(hash)
    if (!stored) continue
    media.push({ hash, name: ref.name, bytes: new Uint8Array(stored.data) })
  }
  const originals = (await listOriginals(project.id)).map((item) => ({
    name: item.name,
    bytes: new Uint8Array(item.data),
  }))
  const bytes = packArchive({ project, media, originals })
  const handle = await getProjectHandle(project.id)
  const next = await saveProjectFile(bytes, project.title, handle)
  if (next === undefined) return 'aborted'
  if (next) {
    try {
      await saveProjectHandle(project.id, next)
    } catch {
      // The file is already written. The next save can ask for a location again.
    }
  }
  return 'saved'
}
