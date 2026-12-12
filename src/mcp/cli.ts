import { realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { APP_VERSION } from '../version'
import { runStdioServer } from './server'
import { McpStorage, McpStorageError } from './storage'

export interface ParsedCliArgs {
  file?: string
  dir?: string
  readOnly: boolean
  help: boolean
}

export function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  const result: ParsedCliArgs = { readOnly: false, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!
    if (arg === '--help' || arg === '-h') {
      result.help = true
      continue
    }
    if (arg === '--read-only') {
      result.readOnly = true
      continue
    }
    if (arg === '--file') {
      const value = argv[i + 1]
      if (!value || value.startsWith('-')) {
        throw new McpStorageError('Missing value after --file.')
      }
      result.file = value
      i += 1
      continue
    }
    if (arg.startsWith('--file=')) {
      result.file = arg.slice('--file='.length)
      continue
    }
    if (arg === '--dir') {
      const value = argv[i + 1]
      if (!value || value.startsWith('-')) {
        throw new McpStorageError('Missing value after --dir.')
      }
      result.dir = value
      i += 1
      continue
    }
    if (arg.startsWith('--dir=')) {
      result.dir = arg.slice('--dir='.length)
      continue
    }
    throw new McpStorageError(`Unknown argument "${arg}". Run with --help for usage.`)
  }
  return result
}

export function usageText(): string {
  return [
    `Add Value Production Suite — Local .avps MCP Server (${APP_VERSION})`,
    '',
    'Usage:',
    '  avps-mcp --file <path/to/project.avps> [--read-only]',
    '  avps-mcp --dir <path/to/projects-folder> [--read-only]',
    '',
    'Options:',
    '  --file <path>   Serve a single .avps project archive',
    '  --dir <folder>  Serve all .avps archives inside a folder (path traversal blocked)',
    '  --read-only     Allow only read/Q&A tools and reject write operations',
    '  -h, --help      Show this help message',
    '',
    'Communicates over stdio using newline-delimited JSON-RPC 2.0 (MCP).',
  ].join('\n')
}

export async function runCli(argv: readonly string[]): Promise<number> {
  let parsed: ParsedCliArgs
  try {
    parsed = parseCliArgs(argv)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    process.stderr.write(`${message}\n\n${usageText()}\n`)
    return 2
  }

  if (parsed.help) {
    process.stderr.write(`${usageText()}\n`)
    return 0
  }

  let storage: McpStorage
  try {
    storage = new McpStorage({
      ...(parsed.file ? { file: parsed.file } : {}),
      ...(parsed.dir ? { dir: parsed.dir } : {}),
      readOnly: parsed.readOnly,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    process.stderr.write(`${message}\n\n${usageText()}\n`)
    return 2
  }

  await runStdioServer(storage)
  return 0
}

function isDirectEntry(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return path.resolve(entry) === path.resolve(fileURLToPath(import.meta.url))
  }
}

if (isDirectEntry()) {
  runCli(process.argv.slice(2)).then(
    (code) => {
      if (code !== 0) process.exit(code)
    },
    (error) => {
      const message = error instanceof Error ? error.stack ?? error.message : String(error)
      process.stderr.write(`${message}\n`)
      process.exit(1)
    },
  )
}
