import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { packArchive, unpackArchive } from '../../src/files/archive'
import { importScriptBytes } from '../../src/import/script'
import { parseCliArgs } from '../../src/mcp/cli'
import { handleJsonRpcMessage, runStdioServer } from '../../src/mcp/server'
import { McpStorage } from '../../src/mcp/storage'
import { adoptImported, apply, newId, type AtomicCommand } from '../../src/model'
import { harvestMoon } from '../../src/sample/harvest-moon'

let tmpDir: string
let archivePath: string

const sampleMediaHash = 'deadbeef01'
const sampleMediaBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4])
const sampleOriginalBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])

const SAMPLE_FOUNTAIN = `Title: Harvest Moon
Credit: Written by
Author: Micah Beckley

INT. HARBOR DINER - DAY

MARA sits by the window holding a brass compass and an old notebook.

MARA
We leave before the storm hits.

JONAH slides into the booth.

JONAH
The truck is already loaded.

EXT. COASTAL ROAD - NIGHT

A rusty pickup truck speeds through heavy rain toward the pier.

MARA
Keep your eyes on the lighthouse.
`

async function writeSampleArchive(filePath: string) {
  const base = harvestMoon()
  const imported = await importScriptBytes('harvest-moon.fountain', new TextEncoder().encode(SAMPLE_FOUNTAIN))
  if (!imported.ok) throw new Error('Failed to import sample script')
  const adopted = adoptImported(base.categories, imported.categories, imported.elements)
  const commands: AtomicCommand[] = [
    { type: 'set-script', script: imported.script, scenes: imported.scenes },
    ...adopted.categories.map((category): AtomicCommand => ({ type: 'add-category', category })),
    ...adopted.elements.map((element): AtomicCommand => ({ type: 'add-element', element })),
    { type: 'renumber-cast' },
    {
      type: 'add-media',
      hash: sampleMediaHash,
      media: {
        mime: 'image/png',
        bytes: sampleMediaBytes.byteLength,
        name: 'scout-photo.png',
      },
    },
  ]
  let project = apply(base, { type: 'batch', commands })
  const mara = project.elements.find((e) => e.name.toUpperCase() === 'MARA')
  const jonah = project.elements.find((e) => e.name.toUpperCase() === 'JONAH')
  const sched = project.schedules[0]!
  const sceneStrips = sched.strips.filter((strip) => strip.kind === 'scene')
  const day1Id = 'day-1'
  const day2Id = 'day-2'
  project = apply(project, {
    type: 'batch',
    commands: [
      ...(project.scenes[0] && mara && jonah
        ? [
            {
              type: 'update-scene' as const,
              sceneId: project.scenes[0].id,
              patch: { elementIds: [mara.id, jonah.id] },
            },
          ]
        : []),
      ...(project.scenes[1] && mara
        ? [
            {
              type: 'update-scene' as const,
              sceneId: project.scenes[1].id,
              patch: { elementIds: [mara.id] },
            },
          ]
        : []),
      {
        type: 'update-schedule',
        scheduleId: sched.id,
        patch: { startDate: '2026-10-12' },
      },
      {
        type: 'set-strips',
        scheduleId: sched.id,
        strips: [
          { kind: 'day', id: day1Id, label: 'Day 1' },
          ...(sceneStrips[0] ? [{ ...sceneStrips[0], dayId: day1Id }] : []),
          { kind: 'day', id: day2Id, label: 'Day 2' },
          ...(sceneStrips[1] ? [{ ...sceneStrips[1], dayId: day2Id }] : []),
        ],
      },
      {
        type: 'add-location',
        location: {
          id: 'loc-diner',
          name: 'Harbor Diner',
          address: '12 Pier Rd',
          parking: 'North lot',
          scoutingNotes: 'Morning sun through east windows',
        },
      },
      {
        type: 'add-call-sheet',
        callSheet: {
          id: 'cs-day-1',
          dayId: day1Id,
          scheduleId: sched.id,
          generalCall: '07:00',
          calls: [],
          locationIds: ['loc-diner'],
          notes: [{ text: 'Park trucks in North lot.' }],
          links: [],
          forCast: false,
        },
      },
    ],
  })

  const bytes = packArchive({
    project,
    media: [{ hash: sampleMediaHash, name: 'scout-photo.png', bytes: sampleMediaBytes }],
    originals: [{ name: 'original-draft.pdf', bytes: sampleOriginalBytes }],
  })
  await writeFile(filePath, bytes)
  return project
}

async function rpcCallTool(
  storage: McpStorage,
  name: string,
  args: Record<string, unknown> = {},
): Promise<{ isError: boolean; text: string; json: unknown }> {
  const res = await handleJsonRpcMessage(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    },
    storage,
  )
  expect(res).not.toBeNull()
  expect(res?.error).toBeUndefined()
  const result = res!.result as { content: { type: string; text: string }[]; isError?: boolean }
  const text = result.content[0]?.text ?? ''
  let json: unknown = null
  try {
    json = JSON.parse(text)
  } catch {
    // Error messages are plain text
  }
  return { isError: Boolean(result.isError), text, json }
}

beforeEach(async () => {
  tmpDir = await mkdtemp(path.join(os.tmpdir(), 'avps-mcp-test-'))
  archivePath = path.join(tmpDir, 'harvest-moon.avps')
  await writeSampleArchive(archivePath)
})

afterEach(async () => {
  await rm(tmpDir, { recursive: true, force: true })
})

describe('MCP lifecycle, resources, and protocol handling', () => {
  it('handles initialize, notifications/initialized, ping, tools/list, and resources', async () => {
    const storage = new McpStorage({ dir: tmpDir })

    const init = await handleJsonRpcMessage(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } },
      },
      storage,
    )
    expect(init?.error).toBeUndefined()
    expect((init?.result as { protocolVersion: string; serverInfo: { name: string } }).protocolVersion).toBe(
      '2024-11-05',
    )
    expect((init?.result as { serverInfo: { name: string } }).serverInfo.name).toBe('add-value-production-suite')

    const notif = await handleJsonRpcMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, storage)
    expect(notif).toBeNull()

    const ping = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 2, method: 'ping' }, storage)
    expect(ping?.result).toEqual({})

    const tools = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, storage)
    const toolList = (tools?.result as { tools: { name: string }[] }).tools
    expect(toolList.length).toBe(16)
    expect(toolList.map((t) => t.name)).toContain('list_projects')
    expect(toolList.map((t) => t.name)).toContain('propose_schedule_version')

    const resList = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 4, method: 'resources/list' }, storage)
    const resources = (resList?.result as { resources: { uri: string; mimeType: string }[] }).resources
    expect(resources.map((r) => r.uri)).toEqual([
      'avps://harvest-moon.avps/summary',
      'avps://harvest-moon.avps/script.fountain',
      'avps://harvest-moon.avps/project.json',
    ])

    const readSummary = await handleJsonRpcMessage(
      { jsonrpc: '2.0', id: 5, method: 'resources/read', params: { uri: 'avps://harvest-moon.avps/summary' } },
      storage,
    )
    const summaryText = (readSummary?.result as { contents: { text: string }[] }).contents[0]!.text
    expect(JSON.parse(summaryText).title).toBe('Harvest Moon')

    const readScript = await handleJsonRpcMessage(
      { jsonrpc: '2.0', id: 6, method: 'resources/read', params: { uri: 'avps://harvest-moon.avps/script.fountain' } },
      storage,
    )
    expect((readScript?.result as { contents: { text: string }[] }).contents[0]!.text).toContain('INT.')

    const readJson = await handleJsonRpcMessage(
      { jsonrpc: '2.0', id: 7, method: 'resources/read', params: { uri: 'avps://harvest-moon.avps/project.json' } },
      storage,
    )
    expect(JSON.parse((readJson?.result as { contents: { text: string }[] }).contents[0]!.text).formatVersion).toBe(1)

    const unknownMethod = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 8, method: 'unknown/method' }, storage)
    expect(unknownMethod?.error?.code).toBe(-32601)

    const unknownTool = await handleJsonRpcMessage(
      { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'no_such_tool', arguments: {} } },
      storage,
    )
    expect(unknownTool?.error?.code).toBe(-32602)
  })

  it('handles chunked newline-delimited JSON-RPC over stdio', async () => {
    const storage = new McpStorage({ file: archivePath })
    const input = new PassThrough()
    const output = new PassThrough()
    let written = ''
    output.setEncoding('utf8')
    output.on('data', (chunk: string) => {
      written += chunk
    })

    const done = runStdioServer(storage, input, output)
    const msg1 = JSON.stringify({ jsonrpc: '2.0', id: 'a', method: 'ping' })
    const notif = JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })
    const bad = '{broken json'
    const msg2 = JSON.stringify({
      jsonrpc: '2.0',
      id: 'b',
      method: 'tools/call',
      params: { name: 'list_projects', arguments: {} },
    })

    // Split across irregular chunk boundaries to verify framing.
    input.write(msg1.slice(0, 12))
    input.write(`${msg1.slice(12)}\r\n${notif}\n`)
    input.write(`${bad}\n${msg2}\n`)
    input.end()

    await done
    const lines = written
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { id: string | null; result?: unknown; error?: { code: number } })
    expect(lines).toHaveLength(3)
    expect(lines[0]).toEqual({ jsonrpc: '2.0', id: 'a', result: {} })
    expect(lines[1]?.error?.code).toBe(-32700)
    expect(lines[2]?.id).toBe('b')
    expect((lines[2]?.result as { content: { text: string }[] }).content[0]?.text).toContain('Harvest Moon')
  })

  it('parses CLI flags cleanly', () => {
    expect(parseCliArgs(['--file', 'a.avps', '--read-only'])).toEqual({
      file: 'a.avps',
      readOnly: true,
      help: false,
    })
    expect(parseCliArgs(['--dir=projects'])).toEqual({
      dir: 'projects',
      readOnly: false,
      help: false,
    })
    expect(parseCliArgs(['--help']).help).toBe(true)
    expect(() => parseCliArgs(['--unknown'])).toThrow()
  })
})

describe('MCP read tools', () => {
  it('runs every read tool against a real .avps archive', async () => {
    const storage = new McpStorage({ dir: tmpDir })

    const listed = await rpcCallTool(storage, 'list_projects')
    expect(listed.isError).toBe(false)
    const listData = listed.json as { projects: { file: string; title: string; sceneCount: number }[] }
    expect(listData.projects).toHaveLength(1)
    expect(listData.projects[0]?.file).toBe('harvest-moon.avps')
    expect(listData.projects[0]?.title).toBe('Harvest Moon')

    const summary = await rpcCallTool(storage, 'get_project_summary', { project: 'harvest-moon.avps' })
    expect(summary.isError).toBe(false)
    const summaryData = summary.json as { title: string; counts: { scenes: number }; shootEstimate: { sentence: string } }
    expect(summaryData.title).toBe('Harvest Moon')
    expect(summaryData.counts.scenes).toBeGreaterThan(0)
    expect(summaryData.shootEstimate.sentence).toMatch(/^Estimate:/)

    const fullScript = await rpcCallTool(storage, 'read_script', { project: 'harvest-moon.avps' })
    expect(fullScript.isError).toBe(false)
    expect((fullScript.json as { totalLines: number; text: string }).totalLines).toBeGreaterThan(10)

    const sceneOneScript = await rpcCallTool(storage, 'read_script', {
      project: 'harvest-moon.avps',
      sceneNumber: '1',
    })
    expect(sceneOneScript.isError).toBe(false)
    expect((sceneOneScript.json as { scene: { number: string }; text: string }).scene.number).toBe('1')

    const rangeScript = await rpcCallTool(storage, 'read_script', {
      project: 'harvest-moon.avps',
      startLine: 1,
      endLine: 5,
    })
    expect(rangeScript.isError).toBe(false)
    expect((rangeScript.json as { returnedRange: { startLine: number; endLine: number } }).returnedRange).toEqual({
      startLine: 1,
      endLine: 5,
    })

    const scenes = await rpcCallTool(storage, 'list_scenes', { project: 'harvest-moon.avps' })
    expect(scenes.isError).toBe(false)
    const scenesData = scenes.json as { scenes: { number: string; heading: string }[] }
    expect(scenesData.scenes.length).toBeGreaterThan(0)

    const elements = await rpcCallTool(storage, 'list_elements', {
      project: 'harvest-moon.avps',
      category: 'Cast',
    })
    expect(elements.isError).toBe(false)
    expect((elements.json as { returnedCount: number }).returnedCount).toBeGreaterThan(0)

    const schedule = await rpcCallTool(storage, 'get_schedule', { project: 'harvest-moon.avps' })
    expect(schedule.isError).toBe(false)
    const schedData = schedule.json as { metrics: { shootDays: number }; days: unknown[]; conflicts: unknown[] }
    expect(schedData.metrics.shootDays).toBeGreaterThan(0)
    expect(Array.isArray(schedData.conflicts)).toBe(true)

    const dood = await rpcCallTool(storage, 'get_dood', { project: 'harvest-moon.avps' })
    expect(dood.isError).toBe(false)
    expect((dood.json as { totals: { workDays: number } }).totals.workDays).toBeGreaterThan(0)

    const visuals = await rpcCallTool(storage, 'list_visuals', { project: 'harvest-moon.avps' })
    expect(visuals.isError).toBe(false)
    expect(visuals.json).toHaveProperty('shotLists')
    expect(visuals.json).toHaveProperty('storyboards')
    expect(visuals.json).toHaveProperty('moodBoards')
    expect(visuals.json).toHaveProperty('floorPlans')

    const locAndCall = await rpcCallTool(storage, 'list_locations_and_call_sheets', {
      project: 'harvest-moon.avps',
    })
    expect(locAndCall.isError).toBe(false)
    expect(locAndCall.json).toHaveProperty('locations')
    expect(locAndCall.json).toHaveProperty('callSheets')

    const reader = await rpcCallTool(storage, 'run_script_reader', { project: 'harvest-moon.avps' })
    expect(reader.isError).toBe(false)
    expect((reader.json as { shootEstimate: { sentence: string } }).shootEstimate.sentence).toMatch(/^Estimate:/)
  })
})

describe('MCP write tools, backups, media preservation, and guardrails', () => {
  it('runs all write tools, writes .avps.bak backups, and preserves media/ and original/ bytes', async () => {
    const storage = new McpStorage({ file: archivePath })
    const originalBytes = new Uint8Array(await readFile(archivePath))

    // 1. apply_commands
    const applied = await rpcCallTool(storage, 'apply_commands', {
      commands: [{ type: 'rename-project', title: 'Harvest Moon — Director Cut' }],
    })
    expect(applied.isError).toBe(false)
    expect((applied.json as { title: string }).title).toBe('Harvest Moon — Director Cut')

    // Verify rolling .avps.bak was created with the prior archive bytes
    const bakPath = `${archivePath}.bak`
    expect((await stat(bakPath)).isFile()).toBe(true)
    const bakBytes = new Uint8Array(await readFile(bakPath))
    expect(Buffer.compare(Buffer.from(bakBytes), Buffer.from(originalBytes))).toBe(0)

    // Invalid command is rejected cleanly
    const badCmd = await rpcCallTool(storage, 'apply_commands', {
      commands: [{ type: 'rename-project', title: '   ' }],
    })
    expect(badCmd.isError).toBe(true)

    // 2. add_or_tag_element (creates custom category + tags on scene 1)
    const tagged = await rpcCallTool(storage, 'add_or_tag_element', {
      name: 'Brass Lantern',
      category: 'Hero Lighting',
      sceneNumbers: ['1'],
      notes: 'Warm flicker bulb',
    })
    expect(tagged.isError).toBe(false)
    expect((tagged.json as { createdCategory: boolean; createdElement: boolean; taggedScenes: string[] })).toMatchObject({
      createdCategory: true,
      createdElement: true,
      taggedScenes: ['1'],
    })

    // 3. update_scene_details (creates new location + updates synopsis/notes/storyDay/estimates)
    const updatedScene = await rpcCallTool(storage, 'update_scene_details', {
      sceneNumber: '1',
      synopsis: 'Opening beat at the weathered dock.',
      notes: 'Shoot at blue hour.',
      locationName: 'Old Harbor Pier',
      storyDay: '1',
      estPrepMin: 30,
      estShootMin: 90,
    })
    expect(updatedScene.isError).toBe(false)
    expect(
      (updatedScene.json as { createdLocation: boolean; scene: { locationName: string; storyDay: string } }),
    ).toMatchObject({
      createdLocation: true,
      scene: { locationName: 'Old Harbor Pier', storyDay: '1' },
    })

    // 4. add_shot_list_shots (create then append)
    const shots1 = await rpcCallTool(storage, 'add_shot_list_shots', {
      shotListName: 'Day 1 Coverage',
      shots: [
        { sceneNumber: '1', description: 'Wide establishing of the harbor', size: 'Wide', lens: '24mm' },
      ],
    })
    expect(shots1.isError).toBe(false)
    expect((shots1.json as { createdShotList: boolean; totalShots: number })).toMatchObject({
      createdShotList: true,
      totalShots: 1,
    })

    const shots2 = await rpcCallTool(storage, 'add_shot_list_shots', {
      shotListName: 'Day 1 Coverage',
      shots: [{ sceneNumber: '1', description: 'Close-up on lantern', size: 'Close-up', lens: '85mm' }],
    })
    expect(shots2.isError).toBe(false)
    expect((shots2.json as { createdShotList: boolean; totalShots: number })).toMatchObject({
      createdShotList: false,
      totalShots: 2,
    })

    // 5. add_storyboard_frames
    const frames = await rpcCallTool(storage, 'add_storyboard_frames', {
      storyboardName: 'Opening Sequence',
      aspectRatio: '2.39:1',
      frames: [
        { sceneNumber: '1', title: 'Dock silhouette', notes: 'Mist rolling in', durationSec: 4.5 },
        { sceneNumber: '1', title: 'Lantern ignition', durationSec: 2.0 },
      ],
    })
    expect(frames.isError).toBe(false)
    expect((frames.json as { createdStoryboard: boolean; totalFrames: number })).toMatchObject({
      createdStoryboard: true,
      totalFrames: 2,
    })

    // 6. propose_schedule_version (preserves primary active schedule + sorts copy)
    const beforeSchedule = (await rpcCallTool(storage, 'get_schedule')).json as {
      schedule: { id: string }
    }
    const proposed = await rpcCallTool(storage, 'propose_schedule_version', {
      name: 'Location-Grouped Proposal',
      sortBy: ['location', 'int-ext', 'day-night'],
    })
    expect(proposed.isError).toBe(false)
    const proposedData = proposed.json as {
      scheduleId: string
      activeScheduleId: string
      name: string
    }
    expect(proposedData.name).toBe('Location-Grouped Proposal')
    expect(proposedData.scheduleId).not.toBe(beforeSchedule.schedule.id)
    expect(proposedData.activeScheduleId).toBe(beforeSchedule.schedule.id)

    // Verify media/ and original/ binary entries survived every rewrite intact!
    const finalBytes = new Uint8Array(await readFile(archivePath))
    const unpacked = unpackArchive(finalBytes)
    expect(unpacked).not.toBeNull()
    const preservedMedia = unpacked!.media.find((item) => item.hash === sampleMediaHash)
    expect(preservedMedia).toBeDefined()
    expect(Buffer.compare(Buffer.from(preservedMedia!.bytes), Buffer.from(sampleMediaBytes))).toBe(0)
    const preservedOriginal = unpacked!.originals.find((item) => item.name === 'original-draft.pdf')
    expect(preservedOriginal).toBeDefined()
    expect(Buffer.compare(Buffer.from(preservedOriginal!.bytes), Buffer.from(sampleOriginalBytes))).toBe(0)
  })

  it('blocks all write tools cleanly when --read-only is enabled', async () => {
    const storage = new McpStorage({ file: archivePath, readOnly: true })
    const beforeBytes = new Uint8Array(await readFile(archivePath))

    const writeAttempts = [
      rpcCallTool(storage, 'apply_commands', { commands: [{ type: 'rename-project', title: 'Blocked' }] }),
      rpcCallTool(storage, 'add_or_tag_element', { name: 'Knife', category: 'Props', sceneNumbers: ['1'] }),
      rpcCallTool(storage, 'update_scene_details', { sceneNumber: '1', notes: 'Nope' }),
      rpcCallTool(storage, 'add_shot_list_shots', { shots: [{ description: 'Nope' }] }),
      rpcCallTool(storage, 'add_storyboard_frames', { frames: [{ title: 'Nope' }] }),
      rpcCallTool(storage, 'propose_schedule_version', { name: 'Nope' }),
    ]

    const results = await Promise.all(writeAttempts)
    for (const res of results) {
      expect(res.isError).toBe(true)
      expect(res.text).toContain('--read-only')
    }

    const afterBytes = new Uint8Array(await readFile(archivePath))
    expect(Buffer.compare(Buffer.from(afterBytes), Buffer.from(beforeBytes))).toBe(0)
  })

  it('prevents path traversal outside --dir and access to other files in --file mode', async () => {
    const outsideDir = await mkdtemp(path.join(os.tmpdir(), 'avps-mcp-outside-'))
    const outsideFile = path.join(outsideDir, 'secret.avps')
    await writeSampleArchive(outsideFile)

    try {
      const dirStorage = new McpStorage({ dir: tmpDir })
      const relEscape = path.relative(tmpDir, outsideFile)

      const traversal1 = await rpcCallTool(dirStorage, 'get_project_summary', { project: relEscape })
      expect(traversal1.isError).toBe(true)
      expect(traversal1.text.toLowerCase()).toContain('traversal')

      const traversal2 = await rpcCallTool(dirStorage, 'get_project_summary', { project: outsideFile })
      expect(traversal2.isError).toBe(true)
      expect(traversal2.text.toLowerCase()).toContain('traversal')

      const nonAvps = await rpcCallTool(dirStorage, 'get_project_summary', { project: 'notes.txt' })
      expect(nonAvps.isError).toBe(true)

      const resEscape = await handleJsonRpcMessage(
        {
          jsonrpc: '2.0',
          id: 99,
          method: 'resources/read',
          params: { uri: `avps://${encodeURIComponent(relEscape)}/summary` },
        },
        dirStorage,
      )
      expect(resEscape?.error?.code).toBe(-32602)

      const fileStorage = new McpStorage({ file: archivePath })
      const otherFile = await rpcCallTool(fileStorage, 'get_project_summary', { project: 'other.avps' })
      expect(otherFile.isError).toBe(true)
      expect(otherFile.text.toLowerCase()).toContain('access denied')

      // Sanity check newId import is exercised for unique ids
      expect(newId().length).toBeGreaterThan(0)
    } finally {
      await rm(outsideDir, { recursive: true, force: true })
    }
  })
})
