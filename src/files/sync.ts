import { validate, type AtomicCommand, type Project } from '../model'
import { getMedia, saveMedia } from '../store/db'
import { packArchive, unpackArchive, type ArchiveMedia } from './archive'
import { projectFileName } from './name'

export interface SyncMergeSummary {
  ideasAdded: number
  locationsMerged: number
  visualsAdded: number
  onSetAdded: number
  mediaAdded: number
  totalChanges: number
}

export interface SyncMergePlan {
  commands: AtomicCommand[]
  summary: SyncMergeSummary
}

function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values)]
}

/**
 * Compute deterministic, non-destructive commands to merge contributions from another device's
 * project snapshot (phone scout/ideas/pre-vis, tablet sketches/floor plans/set log) into `local`.
 */
export function buildProjectMerge(local: Project, incoming: Project): SyncMergePlan {
  const commands: AtomicCommand[] = []
  let ideasAdded = 0
  let locationsMerged = 0
  let visualsAdded = 0
  let onSetAdded = 0
  let mediaAdded = 0

  // 1. Media refs first (content-addressed by hash)
  for (const [hash, ref] of Object.entries(incoming.media)) {
    if (!local.media[hash]) {
      commands.push({ type: 'add-media', hash, media: ref })
      mediaAdded += 1
    }
  }

  // 2. Locations (new scouted locations + merge scout photos, GPS, notes onto existing)
  const localLocs = new Map(local.locations.map((loc) => [loc.id, loc]))
  for (const loc of incoming.locations) {
    const existing = localLocs.get(loc.id)
    if (!existing) {
      commands.push({ type: 'add-location', location: loc })
      locationsMerged += 1
      continue
    }
    const patch: Partial<{
      lat: number
      lon: number
      parking: string
      scoutingNotes: string
      photos: string[]
      address: string
    }> = {}
    if (existing.lat === undefined && loc.lat !== undefined) patch.lat = loc.lat
    if (existing.lon === undefined && loc.lon !== undefined) patch.lon = loc.lon
    if (!existing.address.trim() && loc.address.trim()) patch.address = loc.address
    if (!existing.parking.trim() && loc.parking.trim()) patch.parking = loc.parking
    if (loc.scoutingNotes.trim() && !existing.scoutingNotes.includes(loc.scoutingNotes.trim())) {
      patch.scoutingNotes = existing.scoutingNotes.trim()
        ? `${existing.scoutingNotes.trim()}\n${loc.scoutingNotes.trim()}`
        : loc.scoutingNotes.trim()
    }
    const mergedPhotos = uniqueStrings([...(existing.photos ?? []), ...(loc.photos ?? [])])
    if (mergedPhotos.length > (existing.photos?.length ?? 0)) {
      patch.photos = mergedPhotos
    }
    if (Object.keys(patch).length > 0) {
      commands.push({ type: 'update-location', locationId: loc.id, patch })
      locationsMerged += 1
    }
  }

  // 3. Field ideas (notes, voice beats, scout snaps, pre-vis clips)
  const localIdeas = new Map((local.ideas ?? []).map((idea) => [idea.id, idea]))
  for (const idea of incoming.ideas ?? []) {
    const existing = localIdeas.get(idea.id)
    if (!existing) {
      commands.push({ type: 'add-idea', idea })
      ideasAdded += 1
    } else if ((idea.updatedAt ?? idea.createdAt) > (existing.updatedAt ?? existing.createdAt)) {
      commands.push({
        type: 'update-idea',
        ideaId: idea.id,
        patch: {
          title: idea.title,
          text: idea.text,
          tags: idea.tags,
          sceneId: idea.sceneId ?? null,
          locationId: idea.locationId ?? null,
          mediaHash: idea.mediaHash ?? null,
          voiceMemos: idea.voiceMemos ?? null,
          ...(idea.updatedAt ? { updatedAt: idea.updatedAt } : {}),
        },
      })
      ideasAdded += 1
    }
  }

  // 4. Storyboards (new boards or new frames)
  const localBoards = new Map(local.storyboards.map((board) => [board.id, board]))
  for (const board of incoming.storyboards) {
    const existing = localBoards.get(board.id)
    if (!existing) {
      commands.push({ type: 'add-storyboard', storyboard: board })
      visualsAdded += 1
    } else {
      const knownFrames = new Set(existing.frames.map((frame) => frame.id))
      const extraFrames = board.frames.filter((frame) => !knownFrames.has(frame.id))
      if (extraFrames.length > 0) {
        commands.push({
          type: 'update-storyboard',
          storyboardId: board.id,
          patch: { frames: [...existing.frames, ...extraFrames] },
        })
        visualsAdded += extraFrames.length
      }
    }
  }

  // 5. Floor plans (new plans or new blocking items)
  const localPlans = new Map((local.floorPlans ?? []).map((plan) => [plan.id, plan]))
  for (const plan of incoming.floorPlans ?? []) {
    const existing = localPlans.get(plan.id)
    if (!existing) {
      commands.push({ type: 'add-floor-plan', floorPlan: plan })
      visualsAdded += 1
    } else {
      const knownItems = new Set(existing.items.map((item) => item.id))
      const extraItems = plan.items.filter((item) => !knownItems.has(item.id))
      if (extraItems.length > 0) {
        commands.push({
          type: 'update-floor-plan',
          floorPlanId: plan.id,
          patch: { items: [...existing.items, ...extraItems] },
        })
        visualsAdded += extraItems.length
      }
    }
  }

  // 6. Shot lists (new lists or new shots)
  const localShots = new Map(local.shotLists.map((list) => [list.id, list]))
  for (const list of incoming.shotLists) {
    const existing = localShots.get(list.id)
    if (!existing) {
      commands.push({ type: 'add-shot-list', shotList: list })
      visualsAdded += 1
    } else {
      const known = new Set(existing.shots.map((shot) => shot.id))
      const extra = list.shots.filter((shot) => !known.has(shot.id))
      if (extra.length > 0) {
        commands.push({
          type: 'update-shot-list',
          shotListId: list.id,
          patch: { shots: [...existing.shots, ...extra] },
        })
        visualsAdded += extra.length
      }
    }
  }

  // 7. Mood boards
  const localMoods = new Map((local.moodBoards ?? []).map((mb) => [mb.id, mb]))
  for (const mb of incoming.moodBoards ?? []) {
    const existing = localMoods.get(mb.id)
    if (!existing) {
      commands.push({ type: 'add-mood-board', moodBoard: mb })
      visualsAdded += 1
    } else {
      const known = new Set(existing.items.map((item) => item.id))
      const extra = mb.items.filter((item) => !known.has(item.id))
      if (extra.length > 0) {
        commands.push({
          type: 'update-mood-board',
          moodBoardId: mb.id,
          patch: { items: [...existing.items, ...extra] },
        })
        visualsAdded += extra.length
      }
    }
  }

  // 7b. Pre-vis sequences (new sequences, tracks, clips, markers)
  const localSequences = new Map((local.previsSequences ?? []).map((seq) => [seq.id, seq]))
  for (const seq of incoming.previsSequences ?? []) {
    const existing = localSequences.get(seq.id)
    if (!existing) {
      commands.push({ type: 'add-previs-sequence', sequence: seq })
      visualsAdded += 1
    } else {
      const knownTracks = new Set(existing.tracks.map((track) => track.id))
      const extraTracks = seq.tracks.filter((track) => !knownTracks.has(track.id))
      const mergedTracks = [...existing.tracks, ...extraTracks]
      const mergedTrackIds = new Set(mergedTracks.map((track) => track.id))
      const knownClips = new Set(existing.clips.map((clip) => clip.id))
      const extraClips = seq.clips.filter((clip) => !knownClips.has(clip.id) && mergedTrackIds.has(clip.trackId))
      const knownMarkers = new Set(existing.markers.map((marker) => marker.id))
      const extraMarkers = seq.markers.filter((marker) => !knownMarkers.has(marker.id))
      if (extraTracks.length > 0 || extraClips.length > 0 || extraMarkers.length > 0) {
        commands.push({
          type: 'update-previs-sequence',
          sequenceId: seq.id,
          patch: {
            ...(extraTracks.length > 0 ? { tracks: mergedTracks } : {}),
            ...(extraClips.length > 0 ? { clips: [...existing.clips, ...extraClips] } : {}),
            ...(extraMarkers.length > 0 ? { markers: [...existing.markers, ...extraMarkers] } : {}),
          },
        })
        visualsAdded += extraTracks.length + extraClips.length + extraMarkers.length
      }
    }
  }

  // 8. Casting (candidates, role briefs, considerations)
  const localCandidates = new Map((local.castingCandidates ?? []).map((cand) => [cand.id, cand]))
  for (const cand of incoming.castingCandidates ?? []) {
    if (!localCandidates.has(cand.id)) {
      commands.push({ type: 'add-casting-candidate', candidate: cand })
      visualsAdded += 1
    }
  }
  const localElementIds = new Set(local.elements.map((el) => el.id))
  const localRoles = new Set((local.castingRoles ?? []).map((role) => role.elementId))
  for (const role of incoming.castingRoles ?? []) {
    if (localElementIds.has(role.elementId) && !localRoles.has(role.elementId)) {
      commands.push({ type: 'upsert-casting-role', role })
      visualsAdded += 1
    }
  }
  const knownCandidateIds = new Set([
    ...(local.castingCandidates ?? []).map((cand) => cand.id),
    ...(incoming.castingCandidates ?? []).map((cand) => cand.id),
  ])
  const localConsPairs = new Set(
    (local.castingConsiderations ?? []).map((item) => `${item.elementId}\0${item.candidateId}`),
  )
  const localConsIds = new Set((local.castingConsiderations ?? []).map((item) => item.id))
  for (const cons of incoming.castingConsiderations ?? []) {
    const pairKey = `${cons.elementId}\0${cons.candidateId}`
    if (
      localElementIds.has(cons.elementId) &&
      knownCandidateIds.has(cons.candidateId) &&
      !localConsIds.has(cons.id) &&
      !localConsPairs.has(pairKey)
    ) {
      commands.push({ type: 'add-casting-consideration', consideration: cons })
      visualsAdded += 1
    }
  }

  // 9. On-set logs (take logs, DPRs, gear)
  const localTakes = new Set((local.takeLogs ?? []).map((t) => t.id))
  for (const take of incoming.takeLogs ?? []) {
    if (!localTakes.has(take.id)) {
      commands.push({ type: 'add-take-log', take })
      onSetAdded += 1
    }
  }
  const localDprs = new Set((local.productionReports ?? []).map((r) => r.id))
  for (const report of incoming.productionReports ?? []) {
    if (!localDprs.has(report.id)) {
      commands.push({ type: 'add-dpr', report })
      onSetAdded += 1
    }
  }
  const localGear = new Set((local.gearItems ?? []).map((g) => g.id))
  for (const item of incoming.gearItems ?? []) {
    if (!localGear.has(item.id)) {
      commands.push({ type: 'add-gear-item', item })
      onSetAdded += 1
    }
  }

  // 10. Animation pipeline shots & assets
  if (incoming.pipeline) {
    if (!local.pipeline) {
      commands.push({
        type: 'set-pipeline-config',
        patch: {
          discipline: incoming.pipeline.discipline,
          fps: incoming.pipeline.fps,
          weeklyQuotaSecPerArtist: incoming.pipeline.weeklyQuotaSecPerArtist,
          artistCount: incoming.pipeline.artistCount,
          ...(incoming.pipeline.startDate ? { startDate: incoming.pipeline.startDate } : {}),
          assetStages: incoming.pipeline.assetStages,
          shotStages: incoming.pipeline.shotStages,
        },
      })
    }
    const localPipelineAssetIds = new Set((local.pipeline?.assets ?? []).map((entry) => entry.elementId))
    for (const asset of incoming.pipeline.assets) {
      if (localElementIds.has(asset.elementId) && !localPipelineAssetIds.has(asset.elementId)) {
        commands.push({ type: 'upsert-pipeline-asset', asset })
        visualsAdded += 1
      }
    }
    const localPipelineShotIds = new Set((local.pipeline?.shots ?? []).map((shot) => shot.id))
    for (const shot of incoming.pipeline.shots) {
      if (!localPipelineShotIds.has(shot.id)) {
        commands.push({
          type: 'add-pipeline-shot',
          shot: {
            ...shot,
            assetElementIds: shot.assetElementIds.filter((id) => localElementIds.has(id)),
          },
        })
        visualsAdded += 1
      }
    }
  }

  const totalChanges = ideasAdded + locationsMerged + visualsAdded + onSetAdded + mediaAdded
  return {
    commands,
    summary: { ideasAdded, locationsMerged, visualsAdded, onSetAdded, mediaAdded, totalChanges },
  }
}

async function gatherProjectMedia(project: Project): Promise<ArchiveMedia[]> {
  const out: ArchiveMedia[] = []
  for (const [hash, ref] of Object.entries(project.media)) {
    const stored = await getMedia(hash).catch(() => undefined)
    if (!stored) continue
    out.push({ hash, name: ref.name, bytes: new Uint8Array(stored.data) })
  }
  return out
}

/** Share a project `.avps` update via native Share Sheet (phone/tablet) or download fallback. */
export async function shareProjectUpdate(project: Project): Promise<'shared' | 'downloaded'> {
  const media = await gatherProjectMedia(project)
  const bytes = packArchive({ project, media })
  const copyBytes = new Uint8Array(bytes.byteLength)
  copyBytes.set(bytes)
  const name = projectFileName(project.title)
  const file = new File([copyBytes], name, { type: 'application/octet-stream' })
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const canShare = typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false
    if (canShare) {
      await navigator.share({ title: project.title, files: [file] })
      return 'shared'
    }
  }
  const url = URL.createObjectURL(file)
  try {
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = name
    anchor.click()
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return 'downloaded'
}

/** Unpack an incoming `.avps` file, store its media blobs locally, and plan a merge into `local`. */
export async function unpackIncomingMerge(
  local: Project,
  file: File,
): Promise<{ ok: true; plan: SyncMergePlan } | { ok: false; reason: 'invalid' | 'mismatch' }> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const unpacked = unpackArchive(bytes)
  if (!unpacked) return { ok: false, reason: 'invalid' }
  let incoming: Project
  try {
    incoming = validate(unpacked.project)
  } catch {
    return { ok: false, reason: 'invalid' }
  }
  if (incoming.id !== local.id) {
    return { ok: false, reason: 'mismatch' }
  }
  for (const blob of unpacked.media) {
    const ref = incoming.media[blob.hash]
    if (!ref) continue
    const copyBytes = new Uint8Array(blob.bytes.byteLength)
    copyBytes.set(blob.bytes)
    await saveMedia(blob.hash, { mime: ref.mime, name: ref.name, data: copyBytes.buffer })
  }
  return { ok: true, plan: buildProjectMerge(local, incoming) }
}
