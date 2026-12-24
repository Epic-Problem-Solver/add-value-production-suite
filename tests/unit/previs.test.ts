import { unzipSync, strFromU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { exportFullBundleZip } from '../../src/export/full-bundle'
import { buildProjectMerge } from '../../src/files/sync'
import {
  apply,
  commit,
  createHistory,
  createProject,
  redo,
  undo,
  validate,
  type PrevisClip,
  type PrevisSequence,
  type Project,
  type Storyboard,
} from '../../src/model'
import { searchProject } from '../../src/search/project-search'
import { computeNormalizeGain } from '../../src/visual/previs-audio'
import {
  buildMediaManifest,
  exportFcpxml,
  exportMarkersSpottingCsv,
  exportNleBundleZip,
  exportOtio,
  exportPremiereXml,
  exportPrevisEdl,
} from '../../src/visual/previs-nle-export'
import { parseOtioToSequence } from '../../src/visual/previs-otio-import'
import {
  activeAudioClipsAt,
  activeVideoClipsAt,
  addMarkerToSequence,
  addTrackToSequence,
  clipKindFromMime,
  closeTrackGaps,
  collectSnapTargets,
  computeSceneRuntimeSummary,
  createDefaultPrevisSequence,
  createFreezeFrameAtPlayhead,
  deleteClip,
  deleteClipsBatch,
  deleteRange,
  detachAudioFromClip,
  duplicateClip,
  formatSmpteTimecode,
  importStoryboardToSequence,
  insertClipAtTime,
  joinThroughEdit,
  moveClip,
  moveClipsBatch,
  nextCutPoint,
  rationalTimebase,
  razorAtPlayhead,
  removeTrackFromSequence,
  replaceClipMedia,
  rippleTrimClipEnd,
  secToFrames,
  sequenceDurationSec,
  sliceSequenceToRange,
  slipClip,
  splitClipAtTime,
  switchClipVersion,
  trimClipEnd,
  trimClipStart,
} from '../../src/visual/previs-timeline'

function makeIds() {
  let n = 0
  return () => {
    n += 1
    return `id-${n}`
  }
}

function makeProject(): Project {
  const base = createProject({ title: 'Harvest Moon', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' })
  return {
    ...base,
    scenes: [
      {
        id: 'sc1',
        number: '1',
        omitted: false,
        intExt: 'INT',
        set: 'BARN',
        timeOfDay: 'NIGHT',
        heading: 'INT. BARN - NIGHT',
        lineStart: 1,
        lineEnd: 6,
        pageStart: 1,
        eighths: 4,
        synopsis: 'Mara lights the lantern.',
        notes: '',
        elementIds: [],
        highlights: [],
      },
    ],
    media: {
      hashImg1: { mime: 'image/png', bytes: 120, name: 'Opening Barn.png' },
      hashVid1: { mime: 'video/mp4', bytes: 4096, name: 'Lantern Push.mp4' },
      hashAud1: { mime: 'audio/wav', bytes: 2048, name: 'Scratch VO.wav' },
    },
  }
}

function makeSampleSequence(): PrevisSequence {
  const ids = makeIds()
  const base = createDefaultPrevisSequence('Act 1 Pre-vis', {
    id: 'seq1',
    fps: 24,
    resolution: '1920x1080',
    aspectRatio: '2.39:1',
    startTimecodeSec: 3600,
    ids,
  })
  const [v1, v2, a1] = base.tracks
  const clips: PrevisClip[] = [
    {
      id: 'c1',
      trackId: v1!.id,
      name: 'Opening Barn Wide',
      kind: 'image',
      mediaHash: 'hashImg1',
      sourceInSec: 0,
      startSec: 0,
      durationSec: 4,
      sceneId: 'sc1',
      shotNumber: '1A',
      shotSize: 'Wide',
      notes: 'Hold on rafters',
      opacity: 1,
      scale: 1,
    },
    {
      id: 'c2',
      trackId: v1!.id,
      name: 'Lantern Push Test',
      kind: 'video',
      mediaHash: 'hashVid1',
      sourceDurationSec: 10,
      sourceInSec: 2,
      startSec: 5, // intentional 1s gap between c1 (ends 4s) and c2 (starts 5s)
      durationSec: 4,
      sceneId: 'sc1',
      shotNumber: '1B',
      shotSize: 'Close-up',
      notes: 'Handheld push',
      transitionIn: { type: 'dissolve', durationSec: 0.5 },
      volume: 0.8,
      muted: false,
      opacity: 1,
      scale: 1,
    },
    {
      id: 'c3',
      trackId: v2!.id,
      name: 'VFX Overlay Slate',
      kind: 'slate',
      sourceInSec: 0,
      startSec: 2,
      durationSec: 2,
      notes: 'Add fog layer',
      slateText: 'VFX FOG PLATE',
      opacity: 0.75,
      scale: 1,
    },
    {
      id: 'c4',
      trackId: a1!.id,
      name: 'Mara Scratch VO',
      kind: 'audio',
      mediaHash: 'hashAud1',
      sourceDurationSec: 12,
      sourceInSec: 1,
      startSec: 0.5,
      durationSec: 6,
      notes: 'Temp dialogue',
      volume: 1,
      muted: false,
    },
  ]

  return {
    ...base,
    clips,
    markers: [
      { id: 'm1', timeSec: 2, label: 'Fog Cue', notes: 'Trigger practical haze' },
      { id: 'm2', timeSec: 5, label: 'Door Opens', notes: '' },
    ],
    notes: 'Director screening assembly',
  }
}

describe('Pre-vis data model, commands & history', () => {
  it('validates, applies, updates, removes, and undoes/redoes previs sequences cleanly', () => {
    const project = makeProject()
    const seq = makeSampleSequence()

    let history = createHistory(project)
    history = commit(history, { type: 'add-previs-sequence', sequence: seq })
    expect(validate(history.present).previsSequences).toHaveLength(1)
    expect(history.present.previsSequences?.[0]?.clips).toHaveLength(4)

    history = commit(history, {
      type: 'update-previs-sequence',
      sequenceId: seq.id,
      patch: { name: 'Act 1 Locked', fps: 23.976 },
    })
    expect(history.present.previsSequences?.[0]?.name).toBe('Act 1 Locked')
    expect(history.present.previsSequences?.[0]?.fps).toBe(23.976)

    history = undo(history)
    expect(history.present.previsSequences?.[0]?.name).toBe('Act 1 Pre-vis')
    history = redo(history)
    expect(history.present.previsSequences?.[0]?.name).toBe('Act 1 Locked')

    history = commit(history, { type: 'remove-previs-sequence', sequenceId: seq.id })
    expect(history.present.previsSequences).toHaveLength(0)
  })

  it('rejects clips referencing a missing track', () => {
    const project = makeProject()
    const seq = makeSampleSequence()
    const broken: PrevisSequence = {
      ...seq,
      clips: [{ ...seq.clips[0]!, trackId: 'missing-track' }],
    }
    expect(() => apply(project, { type: 'add-previs-sequence', sequence: broken })).toThrow(/missing track/i)
  })
})

describe('Nonlinear timeline engine', () => {
  it('formats SMPTE timecode and rational frame rates accurately across NLE standards', () => {
    expect(formatSmpteTimecode(0, 24, 3600)).toBe('01:00:00:00')
    expect(formatSmpteTimecode(2.5, 24, 3600)).toBe('01:00:02:12')
    expect(formatSmpteTimecode(1, 25, 0)).toBe('00:00:01:00')
    expect(rationalTimebase(23.976)).toMatchObject({ timebase: 24, ntsc: true, frameDurationNum: 1001, frameDurationDen: 24000 })
    expect(rationalTimebase(29.97)).toMatchObject({ timebase: 30, ntsc: true, frameDurationNum: 1001, frameDurationDen: 30000 })
    expect(secToFrames(1, 24)).toBe(24)
  })

  it('moves clips with magnetic snapping, trims non-destructively, and razor-splits preserving sourceInSec', () => {
    const seq = makeSampleSequence()
    const v1 = seq.tracks[0]!

    // Snap c2 (starts 5s) close to c1's end (4s)
    const targets = collectSnapTargets(seq, 'c2', 0)
    const snapped = moveClip(seq, 'c2', v1.id, 4.1, { snapThresholdSec: 0.25, snapTargets: targets })
    expect(snapped.clips.find((c) => c.id === 'c2')?.startSec).toBe(4)

    // Non-destructive left trim on timed video clip c2 (sourceInSec=2, startSec=5, dur=4 -> trim start to 6)
    const trimmedIn = trimClipStart(seq, 'c2', 6)
    const c2In = trimmedIn.clips.find((c) => c.id === 'c2')!
    expect(c2In.startSec).toBe(6)
    expect(c2In.durationSec).toBe(3)
    expect(c2In.sourceInSec).toBe(3)

    // Non-destructive right trim clamped to sourceDurationSec (10 - 2 = 8 max)
    const trimmedOut = trimClipEnd(seq, 'c2', 20)
    expect(trimmedOut.clips.find((c) => c.id === 'c2')?.durationSec).toBe(8)

    // Razor split c2 (start 5, dur 4, sourceIn 2) at t = 6.5 -> left dur 1.5, right starts 6.5 with sourceIn 3.5!
    const ids = makeIds()
    const split = splitClipAtTime(seq, 'c2', 6.5, ids)
    expect(split.rightClipId).not.toBeNull()
    const left = split.sequence.clips.find((c) => c.id === 'c2')!
    const right = split.sequence.clips.find((c) => c.id === split.rightClipId)!
    expect(left.durationSec).toBeCloseTo(1.5, 4)
    expect(right.startSec).toBeCloseTo(6.5, 4)
    expect(right.durationSec).toBeCloseTo(2.5, 4)
    expect(right.sourceInSec).toBeCloseTo(3.5, 4)

    // Razor at playhead with no selected clip splits all unlocked clips spanning t = 2.5 (c1, c3, c4)
    const multiSplit = razorAtPlayhead(seq, 2.5, null, makeIds())
    expect(multiSplit.splitCount).toBe(3)
  })

  it('supports lift delete vs ripple delete, close gaps, duplicate, track add/remove, and cut navigation', () => {
    const seq = makeSampleSequence()
    const v1 = seq.tracks[0]!

    // Lift delete keeps c2 at 5s
    const lifted = deleteClip(seq, 'c1', 'lift')
    expect(lifted.clips.find((c) => c.id === 'c2')?.startSec).toBe(5)

    // Ripple delete pulls c2 earlier by c1's duration (4s -> starts at 1s)
    const rippled = deleteClip(seq, 'c1', 'ripple')
    expect(rippled.clips.find((c) => c.id === 'c2')?.startSec).toBe(1)

    // Close gaps packs c1 (0..4) and c2 (5..9 -> 4..8)
    const packed = closeTrackGaps(seq, v1.id)
    expect(packed.clips.find((c) => c.id === 'c2')?.startSec).toBe(4)

    // Duplicate c1 places copy at 4s
    const dup = duplicateClip(seq, 'c1', makeIds())
    expect(dup.duplicateId).not.toBeNull()
    expect(dup.sequence.clips.find((c) => c.id === dup.duplicateId)?.startSec).toBe(4)

    // Track management & markers
    const withV3 = addTrackToSequence(seq, 'video', undefined, () => 'v3-track')
    expect(withV3.tracks.filter((t) => t.kind === 'video')).toHaveLength(3)
    const removedV3 = removeTrackFromSequence(withV3, 'v3-track')
    expect(removedV3.tracks.filter((t) => t.kind === 'video')).toHaveLength(2)

    const withMarker = addMarkerToSequence(seq, 3.25, 'Music Swell', 'Strings enter', undefined, () => 'm3-id')
    expect(withMarker.markers).toHaveLength(3)

    // Cut navigation
    expect(nextCutPoint(seq, 0, 1)).toBe(0.5)
    expect(nextCutPoint(seq, 5, -1)).toBe(4)
    expect(sequenceDurationSec(seq)).toBe(9)
  })

  it('maps media MIME types and replaces a board clip with test footage without losing shot timing', () => {
    expect(clipKindFromMime('video/mp4', true)).toBe('video')
    expect(clipKindFromMime('audio/wav', true)).toBe('audio')
    expect(clipKindFromMime('image/png', true)).toBe('image')
    expect(clipKindFromMime(undefined, false)).toBe('slate')

    const seq = makeSampleSequence()
    const replaced = replaceClipMedia(seq, 'c1', {
      name: 'Barn Wide Test',
      kind: 'video',
      mediaHash: 'hashVid1',
      sourceDurationSec: 10,
      ideaId: 'idea-test-1',
      notes: 'Handheld blocking test',
    })
    const clip = replaced.clips.find((item) => item.id === 'c1')!
    expect(clip.kind).toBe('video')
    expect(clip.mediaHash).toBe('hashVid1')
    expect(clip.startSec).toBe(0)
    expect(clip.durationSec).toBe(4)
    expect(clip.sourceInSec).toBe(0)
    expect(clip.sourceDurationSec).toBe(10)
    expect(clip.sceneId).toBe('sc1')
    expect(clip.shotNumber).toBe('1A')
    expect(clip.ideaId).toBe('idea-test-1')
    expect(clip.volume).toBe(1)

    const tooShort = replaceClipMedia(seq, 'c1', {
      kind: 'video',
      mediaHash: 'hashVid1',
      sourceDurationSec: 1.5,
    })
    expect(tooShort.clips.find((item) => item.id === 'c1')?.durationSec).toBe(1.5)

    const audioOnVideo = replaceClipMedia(seq, 'c1', {
      kind: 'audio',
      mediaHash: 'hashAud1',
      sourceDurationSec: 8,
    })
    expect(audioOnVideo).toBe(seq)
  })

  it('resolves multi-track video compositing, dissolve transitions, and audio layers with mute/solo', () => {
    const seq = makeSampleSequence()
    // At t = 2.5s, both V1 (c1) and V2 (c3, opacity 0.75) are active bottom-to-top
    const layers = activeVideoClipsAt(seq, 2.5)
    expect(layers.map((l) => l.clip.id)).toEqual(['c1', 'c3'])
    expect(layers[1]?.effectiveOpacity).toBeCloseTo(0.75, 4)

    // At t = 5.25s, c2 is halfway through its 0.5s dissolve-in
    const dissolveLayers = activeVideoClipsAt(seq, 5.25)
    expect(dissolveLayers).toHaveLength(1)
    expect(dissolveLayers[0]?.effectiveOpacity).toBeCloseTo(0.5, 2)

    // Audio layers at t = 5.5s include both A1 (c4) and V1 video clip (c2)
    const audioLayers = activeAudioClipsAt(seq, 5.5)
    expect(audioLayers.map((l) => l.clip.id).sort()).toEqual(['c2', 'c4'])

    // Soloing V2 hides V1 video layer
    const soloedV2: PrevisSequence = {
      ...seq,
      tracks: seq.tracks.map((t) => (t.name === 'V2' ? { ...t, solo: true } : t)),
    }
    expect(activeVideoClipsAt(soloedV2, 2.5).map((l) => l.clip.id)).toEqual(['c3'])
  })

  it('imports a Storyboard with frames and audio tracks into a multi-track PrevisSequence', () => {
    const project = makeProject()
    const board: Storyboard = {
      id: 'sb1',
      name: 'Barn Opening',
      aspectRatio: '2.39:1',
      frames: [
        { id: 'f1', number: '1', sceneId: 'sc1', title: 'Wide Barn', notes: 'Establish', image: 'hashImg1', durationSec: 2.5 },
        { id: 'f2', number: '2', sceneId: 'sc1', title: 'Lantern Slate', notes: 'No art yet', durationSec: 3 },
      ],
      audioTracks: [
        { id: 'at1', name: 'Scratch VO', kind: 'dialogue', mediaHash: 'hashAud1', startSec: 1, volume: 0.9, muted: false },
      ],
    }
    const seq = importStoryboardToSequence(board, project, makeIds())
    expect(seq.aspectRatio).toBe('2.39:1')
    expect(seq.clips).toHaveLength(3)
    expect(seq.clips[0]).toMatchObject({ kind: 'image', startSec: 0, durationSec: 2.5, mediaHash: 'hashImg1' })
    expect(seq.clips[1]).toMatchObject({ kind: 'slate', startSec: 2.5, durationSec: 3 })
    expect(seq.clips[2]).toMatchObject({ kind: 'audio', startSec: 1, mediaHash: 'hashAud1' })
  })
})

describe('Universal NLE exporters (FCPXML, Premiere XMEML, OpenTimelineIO, CMX 3600 EDL, Bundle ZIP)', () => {
  it('generates spec-compliant FCPXML 1.10 for Final Cut Pro and DaVinci Resolve', () => {
    const project = makeProject()
    const seq = makeSampleSequence()
    const xml = exportFcpxml(project, seq)

    expect(xml).toContain('<!DOCTYPE fcpxml>')
    expect(xml).toContain('<fcpxml version="1.10">')
    expect(xml).toContain('frameDuration="1/24s"')
    expect(xml).toContain('width="1920" height="1080"')
    expect(xml).toContain('src="file://./media/01_Opening-Barn.png"')
    expect(xml).toContain('src="file://./media/02_Lantern-Push.mp4"')
    expect(xml).toContain('src="file://./media/03_Scratch-VO.wav"')
    expect(xml).toContain('<gap name="Gap"')
    expect(xml).toContain('lane="1"') // V2 connected clip
    expect(xml).toContain('lane="-1"') // A1 connected clip
    expect(xml).toContain('<transition name="Cross Dissolve"')
    expect(xml).toContain('<marker ')
    expect(xml).toContain('value="Fog Cue"')
  })

  it('generates spec-compliant Premiere Pro / FCP7 XMEML v5 XML', () => {
    const project = makeProject()
    const seq = makeSampleSequence()
    const xml = exportPremiereXml(project, seq)

    expect(xml).toContain('<!DOCTYPE xmeml>')
    expect(xml).toContain('<xmeml version="5">')
    expect(xml).toContain('<timebase>24</timebase>')
    expect(xml).toContain('<ntsc>FALSE</ntsc>')
    expect(xml).toContain('<string>01:00:00:00</string>')
    expect(xml).toContain('<pathurl>file://localhost/media/01_Opening-Barn.png</pathurl>')
    expect(xml).toContain('<pathurl>file://localhost/media/02_Lantern-Push.mp4</pathurl>')
    expect(xml).toContain('<in>48</in>') // 2s sourceIn at 24fps = 48 frames
    expect(xml).toContain('<transitionitem>')
    expect(xml).toContain('<effectid>CrossDissolve</effectid>')
    expect(xml).toContain('<marker>')
    expect(xml).toContain('<name>Fog Cue</name>')
  })

  it('generates valid OpenTimelineIO (.otio) Timeline.1 JSON with tracks, gaps, transitions, and markers', () => {
    const project = makeProject()
    const seq = makeSampleSequence()
    const raw = exportOtio(project, seq)
    const parsed = JSON.parse(raw) as {
      OTIO_SCHEMA: string
      name: string
      global_start_time: { value: number; rate: number }
      tracks: {
        OTIO_SCHEMA: string
        markers: Array<{ OTIO_SCHEMA: string; name: string }>
        children: Array<{ OTIO_SCHEMA: string; name: string; kind: string; children: Array<{ OTIO_SCHEMA: string }> }>
      }
    }

    expect(parsed.OTIO_SCHEMA).toBe('Timeline.1')
    expect(parsed.name).toBe('Act 1 Pre-vis')
    expect(parsed.global_start_time.rate).toBe(24)
    expect(parsed.tracks.OTIO_SCHEMA).toBe('Stack.1')
    expect(parsed.tracks.markers.map((m) => m.name)).toEqual(['Fog Cue', 'Door Opens'])
    const v1 = parsed.tracks.children.find((t) => t.name === 'V1')!
    expect(v1.kind).toBe('Video')
    expect(v1.children.map((c) => c.OTIO_SCHEMA)).toEqual(['Clip.2', 'Gap.1', 'Transition.1', 'Clip.2'])
    const a1 = parsed.tracks.children.find((t) => t.name === 'A1')!
    expect(a1.kind).toBe('Audio')
    expect(a1.children.map((c) => c.OTIO_SCHEMA)).toEqual(['Gap.1', 'Clip.2'])
  })

  it('generates CMX 3600 EDL with reels, dissolves, source filenames, comments, and LOC markers', () => {
    const project = makeProject()
    const seq = makeSampleSequence()
    const edl = exportPrevisEdl(project, seq)

    expect(edl).toContain('TITLE: Harvest Moon Act 1 Pre-vis')
    expect(edl).toContain('FCM: NON-DROP FRAME')
    expect(edl).toContain('PV000001')
    expect(edl).toContain('D    012') // 0.5s dissolve at 24fps = 12 frames
    expect(edl).toContain('* FROM CLIP NAME: Opening Barn Wide')
    expect(edl).toContain('* SOURCE FILE: 02_Lantern-Push.mp4')
    expect(edl).toContain('* COMMENT: TRACK V1 | SC 1 | SHOT 1A | Wide | Hold on rafters')
    expect(edl).toContain('* LOC: 01:00:02:00 CYAN    Fog Cue - Trigger practical haze')
  })

  it('packs an all-in-one NLE transfer bundle .zip with all 4 formats, README, and media files', async () => {
    const project = makeProject()
    const seq = makeSampleSequence()
    const manifest = buildMediaManifest(project, seq)
    expect(manifest.entries).toHaveLength(3)

    const mediaOverrides = new Map<string, Uint8Array>([
      ['hashImg1', new Uint8Array([1, 2, 3])],
      ['hashVid1', new Uint8Array([4, 5, 6, 7])],
      ['hashAud1', new Uint8Array([8, 9])],
    ])
    const zipBytes = await exportNleBundleZip(project, seq, mediaOverrides)
    const files = unzipSync(zipBytes)
    const names = Object.keys(files).sort()

    expect(names).toContain('Act-1-Pre-vis.fcpxml')
    expect(names).toContain('Act-1-Pre-vis-premiere.xml')
    expect(names).toContain('Act-1-Pre-vis.otio')
    expect(names).toContain('Act-1-Pre-vis.edl')
    expect(names).toContain('README.txt')
    expect(names).toContain('media/01_Opening-Barn.png')
    expect(names).toContain('media/02_Lantern-Push.mp4')
    expect(names).toContain('media/03_Scratch-VO.wav')
    expect(strFromU8(files['README.txt']!)).toContain('DaVinci Resolve')
    expect(files['media/02_Lantern-Push.mp4']!).toEqual(new Uint8Array([4, 5, 6, 7]))
  })

  it('includes previs exports in full project archive, project search, and device sync merge', async () => {
    const local = makeProject()
    const seq = makeSampleSequence()
    const incoming: Project = { ...local, previsSequences: [seq] }

    const merge = buildProjectMerge(local, incoming)
    expect(merge.commands.some((cmd) => cmd.type === 'add-previs-sequence')).toBe(true)

    const hits = searchProject(incoming, 'Lantern')
    expect(hits.some((hit) => hit.moduleId === 'previs' && hit.title.includes('Lantern Push'))).toBe(true)

    const fullZip = await exportFullBundleZip(incoming)
    const fullFiles = unzipSync(fullZip)
    expect(Object.keys(fullFiles)).toContain('previs/Act 1 Pre-vis.otio')
    expect(Object.keys(fullFiles)).toContain('previs/Act 1 Pre-vis.fcpxml')
  })

  it('prevents same-track overlaps, renders true cross-dissolves, and supports slip, ripple trim, sync-lock, J/L detach, join, freeze-frame, and range edits', () => {
    const seq = makeSampleSequence()
    const v1 = seq.tracks[0]!

    // Overlap prevention: moving c2 (4s) onto c1 (0..4) snaps cleanly to 4s instead of stacking on 0..4
    const noOverlapMove = moveClip(seq, 'c2', v1.id, 1.5)
    expect(noOverlapMove.clips.find((c) => c.id === 'c2')?.startSec).toBe(4)

    // Overlap prevention on trimClipEnd: c1 (0..4) cannot extend past c2 (starts 5s)
    const clampedTrim = trimClipEnd(seq, 'c1', 9)
    expect(clampedTrim.clips.find((c) => c.id === 'c1')?.durationSec).toBe(5)

    // True cross-dissolve: when c1 (0..4) touches c2 (4..8, dissolve-in 0.5s), both layers appear at t = 4.25s
    const touching = moveClip(seq, 'c2', v1.id, 4)
    const xdissolve = activeVideoClipsAt(touching, 4.25)
    expect(xdissolve.map((l) => l.clip.id)).toEqual(['c1', 'c2'])
    expect(xdissolve[0]?.isTransitionOutgoing).toBe(true)
    expect(xdissolve[0]?.effectiveOpacity).toBe(1)
    expect(xdissolve[1]?.effectiveOpacity).toBeCloseTo(0.5, 2)

    // Slip clip: shifts sourceInSec without changing startSec or durationSec
    const slipped = slipClip(seq, 'c2', 1.5)
    const c2Slipped = slipped.clips.find((c) => c.id === 'c2')!
    expect(c2Slipped.startSec).toBe(5)
    expect(c2Slipped.durationSec).toBe(4)
    expect(c2Slipped.sourceInSec).toBe(3.5)

    // Ripple trim with sync-lock shifts downstream clips and markers
    const rippleTrimmed = rippleTrimClipEnd(seq, 'c1', 6, { respectSyncLock: true })
    expect(rippleTrimmed.clips.find((c) => c.id === 'c1')?.durationSec).toBe(6)
    expect(rippleTrimmed.clips.find((c) => c.id === 'c2')?.startSec).toBe(7)
    expect(rippleTrimmed.markers.find((m) => m.id === 'm2')?.timeSec).toBe(7)

    // Sync-locked ripple delete pulls downstream clips AND markers earlier
    const syncDeleted = deleteClip(seq, 'c1', 'ripple', { respectSyncLock: true })
    expect(syncDeleted.clips.find((c) => c.id === 'c2')?.startSec).toBe(1)
    expect(syncDeleted.markers.find((m) => m.id === 'm2')?.timeSec).toBe(1)

    // Detach audio (J/L cuts) extracts video audio onto audio track and mutes video
    const detached = detachAudioFromClip(seq, 'c2', makeIds())
    expect(detached.audioClipId).not.toBeNull()
    const detachedVid = detached.sequence.clips.find((c) => c.id === 'c2')!
    const detachedAud = detached.sequence.clips.find((c) => c.id === detached.audioClipId)!
    expect(detachedVid.muted).toBe(true)
    expect(detachedVid.linkedClipId).toBe(detachedAud.id)
    expect(detachedAud.kind).toBe('audio')
    expect(detachedAud.sourceInSec).toBe(2)

    // Split + Join through-edit heals back into one continuous clip
    const splitRes = splitClipAtTime(seq, 'c2', 7, makeIds())
    expect(splitRes.sequence.clips.filter((c) => c.trackId === v1.id)).toHaveLength(3)
    const joinedRes = joinThroughEdit(splitRes.sequence, 'c2')
    expect(joinedRes.joinedClipId).toBe('c2')
    expect(joinedRes.sequence.clips.find((c) => c.id === 'c2')?.durationSec).toBe(4)

    // Freeze-frame at playhead inserts a 2s frozen hold clip and shifts downstream clips
    const frozen = createFreezeFrameAtPlayhead(seq, 'c2', 6, 2, { respectSyncLock: true }, makeIds())
    expect(frozen.holdClipId).not.toBeNull()
    const holdClip = frozen.sequence.clips.find((c) => c.id === frozen.holdClipId)!
    expect(holdClip.freezeFrame).toBe(true)
    expect(holdClip.sourceInSec).toBe(3)
    expect(activeAudioClipsAt(frozen.sequence, 6.5).some((l) => l.clip.id === holdClip.id)).toBe(false)

    // Insert & Overwrite placement + Range lift/ripple + Batch move/delete
    const inserted = insertClipAtTime(
      seq,
      {
        id: 'ins-1',
        trackId: v1.id,
        name: 'Insert Slate',
        kind: 'slate',
        sourceInSec: 0,
        startSec: 2,
        durationSec: 2,
        notes: '',
      },
      'insert',
      { respectSyncLock: true },
      makeIds(),
    )
    expect(inserted.clips.find((c) => c.id === 'c2')?.startSec).toBe(7)

    const rangeRippled = deleteRange(seq, 1, 3, 'ripple', makeIds())
    expect(rangeRippled.clips.find((c) => c.id === 'c2')?.startSec).toBe(3)

    const batchMoved = moveClipsBatch(seq, ['c1', 'c2'], 2)
    expect(batchMoved.clips.find((c) => c.id === 'c1')?.startSec).toBe(2)
    expect(batchMoved.clips.find((c) => c.id === 'c2')?.startSec).toBe(7)

    const batchDeleted = deleteClipsBatch(seq, ['c1', 'c3'], 'lift')
    expect(batchDeleted.clips.map((c) => c.id)).toEqual(['c2', 'c4'])
  })

  it('preserves storyboard notes on replace, respects sourceInSec, and supports Board <-> Test Footage version toggling', () => {
    const seq = makeSampleSequence()
    const replaced = replaceClipMedia(
      seq,
      'c1',
      {
        name: 'Barn Rehearsal Tk 2',
        kind: 'video',
        mediaHash: 'hashVid1',
        sourceDurationSec: 10,
        sourceInSec: 3.5,
        camera: 'A-Cam',
        lens: '35mm',
        take: 'Tk 2',
        notes: 'Pre-vis test footage attached', // generic note must NOT wipe existing storyboard note
      },
      makeIds(),
    )
    const clip = replaced.clips.find((c) => c.id === 'c1')!
    expect(clip.notes).toBe('Hold on rafters')
    expect(clip.sourceInSec).toBe(3.5)
    expect(clip.camera).toBe('A-Cam')
    expect(clip.lens).toBe('35mm')
    expect(clip.versions).toHaveLength(2)

    // Toggle back to v1 (original storyboard frame)
    const v1Id = clip.versions![0]!.id
    const toggledBack = switchClipVersion(replaced, 'c1', v1Id)
    const backClip = toggledBack.clips.find((c) => c.id === 'c1')!
    expect(backClip.kind).toBe('image')
    expect(backClip.mediaHash).toBe('hashImg1')
    expect(backClip.name).toBe('Opening Barn Wide')
  })

  it('exports linked video audio across Premiere XML, EDL, and OTIO, respects silent video in FCPXML, slices In-Out ranges, and exports spotting CSV & timeline-only bundles', async () => {
    const project = makeProject()
    const base = makeSampleSequence()
    // Add technical metadata and speed on c2, and add a silent video clip to verify hasAudio: false
    const seq: PrevisSequence = {
      ...base,
      clips: base.clips.map((c) =>
        c.id === 'c2' ? { ...c, camera: 'A-Cam', lens: '50mm', take: 'Tk 4', speed: 0.5 } : c,
      ),
    }

    // Premiere XML emits linked audio track for unmuted video clip c2
    const prXml = exportPremiereXml(project, seq)
    expect(prXml).toContain('<link>')
    expect(prXml).toContain('<mediatype>audio</mediatype>')
    expect(prXml).toContain('Cam A-Cam | Lens 50mm | Tk 4 | SPEED 50%')
    expect(prXml).toContain('<effectid>timeremap</effectid>')

    // EDL emits channel B (V+AA) and M2 speed line for retimed video clip c2
    const edl = exportPrevisEdl(project, seq)
    expect(edl).toContain('PV000002 B     D    012')
    expect(edl).toContain('M2   PV000002')
    expect(edl).toContain('CAM A-Cam | LENS 50mm | TK 4')

    // OTIO emits LinearTimeWarp + synthetic Camera Audio track, and round-trip import skips duplicating it
    const otioRaw = exportOtio(project, seq)
    expect(otioRaw).toContain('LinearTimeWarp.1')
    expect(otioRaw).toContain('(Camera Audio)')
    const roundTrip = parseOtioToSequence(otioRaw, project, makeIds())
    expect(roundTrip.sequence.tracks.filter((t) => t.kind === 'audio')).toHaveLength(2)
    expect(roundTrip.sequence.clips.find((c) => c.name === 'Lantern Push Test')?.speed).toBe(0.5)

    // FCPXML respects silent video (hasAudio: false) and emits timeMap for 50% speed
    const silentSeq: PrevisSequence = {
      ...seq,
      clips: seq.clips.map((c) => (c.id === 'c2' ? { ...c, hasAudio: false } : c)),
    }
    const fcpXml = exportFcpxml(project, silentSeq)
    expect(fcpXml).toContain('hasVideo="1" hasAudio="0"')
    expect(fcpXml).toContain('<timeMap>')

    // Slice to In-Out range rebases start to 0 and shifts startTimecodeSec
    const sliced = sliceSequenceToRange(seq, 2, 7)
    expect(sliced.startTimecodeSec).toBe(3602)
    expect(sliced.clips.find((c) => c.id === 'c1')?.startSec).toBe(0)
    expect(sliced.clips.find((c) => c.id === 'c1')?.durationSec).toBe(2)
    expect(sliced.markers.find((m) => m.id === 'm1')?.timeSec).toBe(0)
    expect(sliced.markers.find((m) => m.id === 'm2')?.timeSec).toBe(3)

    // Spotting sheet CSV + Timeline-only NLE ZIP (no media blobs)
    const csv = exportMarkersSpottingCsv(project, seq)
    expect(csv).toContain('Timecode In,Timecode Out,Frame,Scene,Shot,Clip,Label,Notes,Color')
    expect(csv).toContain('01:00:02:00')
    expect(csv).toContain('Fog Cue')

    const timelineOnlyZip = await exportNleBundleZip(project, seq, undefined, { includeMedia: false })
    const zipEntries = Object.keys(unzipSync(timelineOnlyZip))
    expect(zipEntries).toContain('Act-1-Pre-vis.fcpxml')
    expect(zipEntries).toContain('Act-1-Pre-vis-spotting.csv')
    expect(zipEntries.some((name) => name.startsWith('media/'))).toBe(false)

    // Scene runtime summary & audio normalize gain
    const summary = computeSceneRuntimeSummary(seq, project)
    expect(summary).toHaveLength(1)
    expect(summary[0]?.cutDurationSec).toBe(8)
    expect(summary[0]?.scriptEstimateSec).toBe(30) // 4 eighths = 0.5 page = 30s

    expect(computeNormalizeGain([new Float32Array([0.1, -0.445, 0.2])]) ).toBe(2)
    expect(computeNormalizeGain([new Float32Array([0.2, -0.89, 0.4])]) ).toBe(1)
  })
})
