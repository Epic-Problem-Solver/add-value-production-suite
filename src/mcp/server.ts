import type { Readable, Writable } from 'node:stream'
import { stableStringify } from '../files/json'
import { APP_VERSION } from '../model'
import type { McpStorage } from './storage'
import { buildProjectSummary, callTool, hasTool, listTools } from './tools'

export type JsonRpcId = string | number | null

export interface JsonRpcRequest {
  jsonrpc: '2.0'
  id?: JsonRpcId
  method: string
  params?: Record<string, unknown>
}

export interface JsonRpcResponse {
  jsonrpc: '2.0'
  id: JsonRpcId
  result?: unknown
  error?: {
    code: number
    message: string
    data?: unknown
  }
}

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'] as const
const DEFAULT_PROTOCOL_VERSION = '2024-11-05'

const ERR_PARSE = -32700
const ERR_INVALID_REQUEST = -32600
const ERR_METHOD_NOT_FOUND = -32601
const ERR_INVALID_PARAMS = -32602
const ERR_INTERNAL = -32603

export async function handleJsonRpcMessage(
  raw: unknown,
  storage: McpStorage,
): Promise<JsonRpcResponse | null> {
  if (!isObject(raw) || raw.jsonrpc !== '2.0' || typeof raw.method !== 'string') {
    const id = isObject(raw) && isValidId(raw.id) ? raw.id : null
    return errorResponse(id, ERR_INVALID_REQUEST, 'Invalid JSON-RPC 2.0 request.')
  }

  const hasId = Object.prototype.hasOwnProperty.call(raw, 'id') && raw.id !== undefined
  const id: JsonRpcId = hasId && isValidId(raw.id) ? raw.id : null
  const method = raw.method
  const params = isObject(raw.params) ? raw.params : {}

  // Notifications have no id and expect no response.
  if (!hasId || method.startsWith('notifications/')) {
    return null
  }

  try {
    switch (method) {
      case 'initialize': {
        const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : ''
        const protocolVersion = (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
          ? requested
          : DEFAULT_PROTOCOL_VERSION
        return okResponse(id, {
          protocolVersion,
          capabilities: {
            tools: {},
            resources: {},
          },
          serverInfo: {
            name: 'add-value-production-suite',
            version: APP_VERSION,
          },
          instructions:
            'Local Add Value Production Suite (.avps) MCP server. Call list_projects first when running in --dir mode. Writes are schema-validated and saved atomically with a rolling .avps.bak backup.',
        })
      }

      case 'ping':
        return okResponse(id, {})

      case 'tools/list':
        return okResponse(id, {
          tools: listTools(storage.readOnly),
        })

      case 'tools/call': {
        const name = typeof params.name === 'string' ? params.name : ''
        if (!name) {
          return errorResponse(id, ERR_INVALID_PARAMS, 'Missing required parameter "name".')
        }
        if (!hasTool(name)) {
          return errorResponse(id, ERR_INVALID_PARAMS, `Unknown tool "${name}".`)
        }
        try {
          const data = await callTool(storage, name, params.arguments)
          return okResponse(id, {
            content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          })
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          return okResponse(id, {
            content: [{ type: 'text', text: message }],
            isError: true,
          })
        }
      }

      case 'resources/list': {
        const projects = await storage.listProjects()
        const resources = projects
          .filter((entry) => !entry.error)
          .flatMap((entry) => {
            const encoded = encodeURIComponent(entry.file)
            const title = entry.title ?? entry.file
            return [
              {
                uri: `avps://${encoded}/summary`,
                name: `${title} — Summary`,
                description: `Project summary and shoot estimate for ${entry.file}.`,
                mimeType: 'application/json',
              },
              {
                uri: `avps://${encoded}/script.fountain`,
                name: `${title} — Screenplay (Fountain)`,
                description: `Fountain screenplay text for ${entry.file}.`,
                mimeType: 'text/plain',
              },
              {
                uri: `avps://${encoded}/project.json`,
                name: `${title} — Project JSON`,
                description: `Schema-validated project document for ${entry.file}.`,
                mimeType: 'application/json',
              },
            ]
          })
        return okResponse(id, { resources })
      }

      case 'resources/read': {
        const uri = typeof params.uri === 'string' ? params.uri : ''
        const parsed = parseResourceUri(uri)
        if (!parsed) {
          return errorResponse(id, ERR_INVALID_PARAMS, `Invalid resource URI "${uri}".`)
        }
        try {
          const loaded = await storage.loadProject(parsed.file)
          if (parsed.kind === 'summary') {
            const summary = buildProjectSummary(loaded.file, loaded.project)
            return okResponse(id, {
              contents: [
                {
                  uri,
                  mimeType: 'application/json',
                  text: JSON.stringify(summary, null, 2),
                },
              ],
            })
          }
          if (parsed.kind === 'script.fountain') {
            return okResponse(id, {
              contents: [
                {
                  uri,
                  mimeType: 'text/plain',
                  text: loaded.project.script?.fountain ?? '',
                },
              ],
            })
          }
          return okResponse(id, {
            contents: [
              {
                uri,
                mimeType: 'application/json',
                text: stableStringify(loaded.project),
              },
            ],
          })
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          return errorResponse(id, ERR_INVALID_PARAMS, message)
        }
      }

      default:
        return errorResponse(id, ERR_METHOD_NOT_FOUND, `Method not found: ${method}`)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return errorResponse(id, ERR_INTERNAL, message)
  }
}

export function runStdioServer(
  storage: McpStorage,
  input: Readable = process.stdin,
  output: Writable = process.stdout,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let buffer = ''
    let queue = Promise.resolve()

    const writeResponse = (response: JsonRpcResponse) => {
      output.write(`${JSON.stringify(response)}\n`)
    }

    const processLine = (line: string) => {
      const trimmed = line.trim()
      if (!trimmed) return
      queue = queue.then(async () => {
        let parsed: unknown
        try {
          parsed = JSON.parse(trimmed) as unknown
        } catch {
          writeResponse(errorResponse(null, ERR_PARSE, 'Parse error: invalid JSON.'))
          return
        }
        const response = await handleJsonRpcMessage(parsed, storage)
        if (response) writeResponse(response)
      })
    }

    input.setEncoding('utf8')
    input.on('data', (chunk: string) => {
      buffer += chunk
      let newlineIndex = buffer.indexOf('\n')
      while (newlineIndex >= 0) {
        const line = buffer.slice(0, newlineIndex).replace(/\r$/, '')
        buffer = buffer.slice(newlineIndex + 1)
        processLine(line)
        newlineIndex = buffer.indexOf('\n')
      }
    })

    input.on('end', () => {
      if (buffer.trim()) {
        processLine(buffer)
        buffer = ''
      }
      queue.then(() => resolve(), reject)
    })

    input.on('error', reject)
  })
}

function parseResourceUri(
  uri: string,
): { file: string; kind: 'summary' | 'script.fountain' | 'project.json' } | null {
  if (!uri.startsWith('avps://')) return null
  const rest = uri.slice('avps://'.length)
  const slash = rest.indexOf('/')
  if (slash <= 0) return null
  const encodedFile = rest.slice(0, slash)
  const kind = rest.slice(slash + 1)
  if (kind !== 'summary' && kind !== 'script.fountain' && kind !== 'project.json') {
    return null
  }
  try {
    const file = decodeURIComponent(encodedFile)
    if (!file) return null
    return { file, kind }
  } catch {
    return null
  }
}

function okResponse(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, result }
}

function errorResponse(id: JsonRpcId, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message } }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidId(value: unknown): value is JsonRpcId {
  return typeof value === 'string' || typeof value === 'number' || value === null
}
