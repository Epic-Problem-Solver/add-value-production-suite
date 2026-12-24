#!/usr/bin/env node
/* global console */
import process from 'node:process'
import { createSyncRelayServer } from './server.mjs'

function parseArgs(argv) {
  let host = process.env.SYNC_HOST ?? '127.0.0.1'
  let port = Number(process.env.SYNC_PORT ?? 8787)
  let dataDir = process.env.SYNC_DATA_DIR ?? null

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--host' && argv[i + 1]) {
      host = argv[++i]
    } else if (arg === '--port' && argv[i + 1]) {
      port = Number(argv[++i])
    } else if (arg === '--data-dir' && argv[i + 1]) {
      dataDir = argv[++i]
    }
  }
  return { host, port, dataDir }
}

const args = parseArgs(process.argv.slice(2))
const relay = createSyncRelayServer(args)

relay
  .listen()
  .then(({ wsUrl, httpUrl }) => {
    console.log(`Add Value Production Suite E2EE Sync Relay listening on ${wsUrl} (health: ${httpUrl}/health)`)
    if (args.dataDir) {
      console.log(`Persisting encrypted room state in ${args.dataDir}`)
    } else {
      console.log('Running in memory-only mode (pass --data-dir ./sync-data to persist across restarts)')
    }
  })
  .catch((err) => {
    console.error('Failed to start sync relay:', err)
    process.exit(1)
  })

process.on('SIGINT', () => {
  void relay.close().then(() => process.exit(0))
})
process.on('SIGTERM', () => {
  void relay.close().then(() => process.exit(0))
})
