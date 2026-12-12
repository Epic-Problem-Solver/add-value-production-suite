import { copyFile, readdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { packArchive, unpackArchive, type ArchiveMedia, type ArchiveOriginal } from '../files/archive'
import { openArchiveBytes } from '../files/open'
import { validate, type Project } from '../model'
import { shootDays } from '../schedule/days'

export interface McpStorageOptions {
  file?: string
  dir?: string
  readOnly?: boolean
}

export interface ProjectListEntry {
  file: string
  title?: string
  company?: string
  sceneCount?: number
  shootDays?: number
  modifiedAt: string
  error?: string
}

export interface LoadedArchive {
  file: string
  filePath: string
  project: Project
  media: ArchiveMedia[]
  originals: ArchiveOriginal[]
  migrated: boolean
}

export interface SaveArchiveResult {
  file: string
  filePath: string
  backupPath: string | null
  bytesWritten: number
}

export class McpStorageError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'McpStorageError'
  }
}

export class McpStorage {
  readonly mode: 'file' | 'dir'
  readonly rootPath: string
  readonly readOnly: boolean

  constructor(options: McpStorageOptions) {
    const hasFile = Boolean(options.file && options.file.trim())
    const hasDir = Boolean(options.dir && options.dir.trim())
    if (hasFile === hasDir) {
      throw new McpStorageError('Specify exactly one of --file <path.avps> or --dir <folder>.')
    }
    this.mode = hasFile ? 'file' : 'dir'
    this.rootPath = path.resolve(hasFile ? options.file! : options.dir!)
    this.readOnly = Boolean(options.readOnly)
  }

  async listProjects(): Promise<ProjectListEntry[]> {
    const files = this.mode === 'file' ? [this.rootPath] : await collectAvpsFiles(this.rootPath)
    const entries: ProjectListEntry[] = []
    for (const filePath of files) {
      const label = this.labelFor(filePath)
      let modifiedAt = ''
      try {
        const info = await stat(filePath)
        modifiedAt = info.mtime.toISOString()
      } catch {
        entries.push({ file: label, modifiedAt: '', error: 'File could not be read.' })
        continue
      }
      try {
        const loaded = await this.readArchivePath(filePath, label)
        entries.push({
          file: label,
          title: loaded.project.title,
          ...(loaded.project.company ? { company: loaded.project.company } : {}),
          sceneCount: loaded.project.scenes.filter((scene) => !scene.omitted).length,
          shootDays: shootDays(loaded.project).length,
          modifiedAt,
        })
      } catch (error) {
        entries.push({
          file: label,
          modifiedAt,
          error: error instanceof Error ? error.message : 'Failed to parse project archive.',
        })
      }
    }
    return entries.sort((a, b) => a.file.localeCompare(b.file))
  }

  async resolveProjectPath(projectRef?: string): Promise<{ file: string; filePath: string }> {
    const ref = projectRef?.trim()
    if (ref && ref.includes('\0')) {
      throw new McpStorageError('Project path contains invalid characters.')
    }

    if (this.mode === 'file') {
      const base = path.basename(this.rootPath)
      if (ref) {
        const candidate = path.resolve(path.dirname(this.rootPath), ref)
        const matchesBase = ref.toLowerCase() === base.toLowerCase()
        const matchesPath = normalizeForCompare(candidate) === normalizeForCompare(this.rootPath)
        if (!matchesBase && !matchesPath) {
          throw new McpStorageError(
            `Access denied: server is locked to "${base}". Cannot access "${ref}".`,
          )
        }
      }
      return { file: base, filePath: this.rootPath }
    }

    if (!ref) {
      const available = await collectAvpsFiles(this.rootPath)
      if (available.length === 1) {
        const only = available[0]!
        return { file: this.labelFor(only), filePath: only }
      }
      if (available.length === 0) {
        throw new McpStorageError('No .avps project files found in the configured directory.')
      }
      throw new McpStorageError(
        `Multiple .avps projects exist. Specify the "project" filename from list_projects (${available.map((item) => this.labelFor(item)).join(', ')}).`,
      )
    }

    if (path.isAbsolute(ref) || /^[a-zA-Z]:/.test(ref)) {
      throw new McpStorageError(`Path traversal denied: "${ref}" must be a relative path inside --dir.`)
    }

    const resolved = path.resolve(this.rootPath, ref)
    if (!isInsideDirectory(this.rootPath, resolved)) {
      throw new McpStorageError(`Path traversal denied: "${ref}" resolves outside the configured directory.`)
    }
    if (!resolved.toLowerCase().endsWith('.avps')) {
      throw new McpStorageError(`Only .avps archive files can be accessed (received "${ref}").`)
    }

    let realRoot: string
    let realTarget: string
    try {
      realRoot = await realpath(this.rootPath)
      realTarget = await realpath(resolved)
    } catch {
      throw new McpStorageError(`Project file not found: "${ref}".`)
    }
    if (!isInsideDirectory(realRoot, realTarget)) {
      throw new McpStorageError(`Path traversal denied: "${ref}" links outside the configured directory.`)
    }

    return { file: this.labelFor(resolved), filePath: resolved }
  }

  async loadProject(projectRef?: string): Promise<LoadedArchive> {
    const { file, filePath } = await this.resolveProjectPath(projectRef)
    return this.readArchivePath(filePath, file)
  }

  async saveProject(loaded: LoadedArchive, nextProject: Project): Promise<SaveArchiveResult> {
    if (this.readOnly) {
      throw new McpStorageError('Write operations are disabled because the server is running with --read-only.')
    }
    const validated = validate(nextProject)
    const bytes = packArchive({
      project: validated,
      media: loaded.media,
      originals: loaded.originals,
    })

    const backupPath = `${loaded.filePath}.bak`
    let createdBackup = false
    try {
      await stat(loaded.filePath)
      await copyFile(loaded.filePath, backupPath)
      createdBackup = true
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code
      if (code !== 'ENOENT') throw error
    }

    const nonce = `${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`
    const tmpPath = `${loaded.filePath}.${nonce}.tmp`
    try {
      await writeFile(tmpPath, bytes)
      await rename(tmpPath, loaded.filePath)
    } catch (error) {
      await unlink(tmpPath).catch(() => undefined)
      throw error
    }

    return {
      file: loaded.file,
      filePath: loaded.filePath,
      backupPath: createdBackup ? backupPath : null,
      bytesWritten: bytes.byteLength,
    }
  }

  private labelFor(filePath: string): string {
    if (this.mode === 'file') return path.basename(filePath)
    return path.relative(this.rootPath, filePath).split(path.sep).join('/')
  }

  private async readArchivePath(filePath: string, label: string): Promise<LoadedArchive> {
    let raw: Buffer
    try {
      raw = await readFile(filePath)
    } catch {
      throw new McpStorageError(`Could not read project file "${label}".`)
    }
    const bytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
    const unpacked = unpackArchive(bytes)
    if (!unpacked) {
      throw new McpStorageError(`"${label}" is not a valid .avps archive.`)
    }
    const opened = openArchiveBytes(bytes)
    if (opened.kind === 'newer') {
      throw new McpStorageError(
        `"${label}" uses a newer formatVersion than this server supports. Update Production Suite before opening it.`,
      )
    }
    if (opened.kind === 'rejected') {
      throw new McpStorageError(`"${label}" failed project schema validation.`)
    }

    const mediaByHash = new Map<string, ArchiveMedia>()
    for (const item of unpacked.media) {
      const ref = opened.project.media[item.hash]
      mediaByHash.set(item.hash, {
        hash: item.hash,
        name: ref?.name ?? (item.ext ? `${item.hash}.${item.ext}` : item.hash),
        bytes: item.bytes,
      })
    }

    const originals: ArchiveOriginal[] = unpacked.originals.map((item) => ({
      name: item.name,
      bytes: item.bytes,
    }))

    return {
      file: label,
      filePath,
      project: opened.project,
      media: [...mediaByHash.values()],
      originals,
      migrated: opened.migrated,
    }
  }
}

async function collectAvpsFiles(rootDir: string): Promise<string[]> {
  const results: string[] = []
  let realRoot: string
  try {
    realRoot = await realpath(rootDir)
  } catch {
    throw new McpStorageError(`Directory not found: "${rootDir}".`)
  }
  await walkDir(rootDir, realRoot, results)
  return results
}

async function walkDir(dir: string, realRoot: string, out: string[]): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      const realChild = await realpath(full).catch(() => null)
      if (realChild && isInsideDirectory(realRoot, realChild)) {
        await walkDir(full, realRoot, out)
      }
      continue
    }
    if (!entry.isFile() && !entry.isSymbolicLink()) continue
    if (!entry.name.toLowerCase().endsWith('.avps')) continue
    const realFile = await realpath(full).catch(() => null)
    if (realFile && isInsideDirectory(realRoot, realFile)) {
      out.push(full)
    }
  }
}

function isInsideDirectory(rootDir: string, candidate: string): boolean {
  const rel = path.relative(rootDir, candidate)
  if (!rel || rel === '') return false
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || rel.startsWith('../')) return false
  if (path.isAbsolute(rel)) return false
  return true
}

function normalizeForCompare(filePath: string): string {
  const resolved = path.resolve(filePath)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}
