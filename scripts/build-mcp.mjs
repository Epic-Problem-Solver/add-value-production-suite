import { chmodSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { build } from 'esbuild'

const outFile = path.resolve('dist-mcp/avps-mcp.mjs')
mkdirSync(path.dirname(outFile), { recursive: true })

await build({
  entryPoints: [path.resolve('src/mcp/cli.ts')],
  outfile: outFile,
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  banner: {
    js: '#!/usr/bin/env node',
  },
  logLevel: 'info',
})

try {
  chmodSync(outFile, 0o755)
} catch {
  // chmod is a no-op on some filesystems
}
