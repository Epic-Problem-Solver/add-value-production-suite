import { fileSave } from 'browser-fs-access'
import { strToU8, zip } from 'fflate'
import { reportFileName, stripWindowsName } from '../files/name'
import type { MediaRef, PrevisClip, PrevisSequence, PrevisTrack, Project } from '../model'
import { getMedia } from '../store/db'
import { copy } from '../ui/copy'
import {
  clipPlaybackSpeed,
  formatSmpteTimecode,
  rationalTimebase,
  resolutionDimensions,
  secToFrames,
  sequenceDurationSec,
  tracksOfKind,
  type RationalTimebase,
} from './previs-timeline'

export interface ExportMediaEntry {
  hash: string
  assetId: string
  fileId: string
  reel: string
  fileName: string
  relativePath: string
  mime: string
  displayName: string
  hasVideo: boolean
  hasAudio: boolean
  durationSec: number
}

export interface MediaManifest {
  byHash: Map<string, ExportMediaEntry>
  entries: ExportMediaEntry[]
}

/** Build a deterministic, NLE-safe media manifest for every media blob referenced in a sequence. */
export function buildMediaManifest(project: Project, seq: PrevisSequence): MediaManifest {
  const byHash = new Map<string, ExportMediaEntry>()
  const entries: ExportMediaEntry[] = []
  const usedNames = new Set<string>()
  let counter = 0

  for (const clip of seq.clips) {
    if (!clip.mediaHash) continue
    const existing = byHash.get(clip.mediaHash)
    const clipHasAudio = clip.kind === 'audio' || (clip.kind === 'video' && clip.hasAudio !== false)
    const clipNeededDur = Math.max(
      clip.sourceDurationSec ?? 0,
      clip.sourceInSec + clip.durationSec * Math.max(1, clipPlaybackSpeed(clip)),
      1,
    )
    if (existing) {
      if (clipNeededDur > existing.durationSec) existing.durationSec = clipNeededDur
      if (clip.kind === 'video' || clip.kind === 'image') existing.hasVideo = true
      if (clipHasAudio) existing.hasAudio = true
      continue
    }

    counter += 1
    const ref: MediaRef | undefined = project.media[clip.mediaHash]
    const rawName = ref?.name || clip.name || `clip-${counter}`
    const mime = ref?.mime || defaultMimeForClip(clip)
    const ext = resolveExtension(rawName, mime, clip.kind)
    const stem = safeFileStem(rawName.replace(/\.[^.]+$/, ''), `clip-${counter}`)
    const prefix = String(counter).padStart(2, '0')
    let fileName = `${prefix}_${stem}${ext}`
    let dup = 2
    while (usedNames.has(fileName.toLowerCase())) {
      fileName = `${prefix}_${stem}-${dup}${ext}`
      dup += 1
    }
    usedNames.add(fileName.toLowerCase())

    const entry: ExportMediaEntry = {
      hash: clip.mediaHash,
      assetId: `r${counter + 3}`,
      fileId: `file-${counter}`,
      reel: `PV${String(counter).padStart(6, '0')}`,
      fileName,
      relativePath: `media/${fileName}`,
      mime,
      displayName: clip.name || rawName,
      hasVideo: clip.kind === 'video' || clip.kind === 'image',
      hasAudio: clipHasAudio,
      durationSec: clipNeededDur,
    }
    byHash.set(clip.mediaHash, entry)
    entries.push(entry)
  }

  return { byHash, entries }
}

/**
 * Export a nonlinear PrevisSequence as Apple Final Cut Pro XML (FCPXML 1.10).
 * Compatible with Apple Final Cut Pro (FCPX) and DaVinci Resolve.
 */
export function exportFcpxml(project: Project, seq: PrevisSequence): string {
  const tb = rationalTimebase(seq.fps)
  const dims = resolutionDimensions(seq.resolution)
  const manifest = buildMediaManifest(project, seq)
  const totalSec = Math.max(1, sequenceDurationSec(seq))
  const totalFrames = Math.max(1, secToFrames(totalSec, seq.fps))
  const tcStartFrames = Math.max(0, Math.round(seq.startTimecodeSec * tb.timebase))

  const videoTracks = tracksOfKind(seq, 'video')
  const audioTracks = tracksOfKind(seq, 'audio')
  const primaryTrack = videoTracks[0]

  // Assign FCPXML lanes: V1 = spine (0), V2 = 1, V3 = 2..., A1 = -1, A2 = -2...
  const laneByTrackId = new Map<string, number>()
  videoTracks.forEach((track, idx) => laneByTrackId.set(track.id, idx))
  audioTracks.forEach((track, idx) => laneByTrackId.set(track.id, -(idx + 1)))

  const secondaryClips = seq.clips
    .filter((clip) => !primaryTrack || clip.trackId !== primaryTrack.id)
    .sort((a, b) => a.startSec - b.startSec || (laneByTrackId.get(a.trackId) ?? 0) - (laneByTrackId.get(b.trackId) ?? 0))

  const primaryClips = primaryTrack
    ? seq.clips.filter((clip) => clip.trackId === primaryTrack.id).sort((a, b) => a.startSec - b.startSec)
    : []

  // Build spine segments (clips + gaps covering 0..totalFrames)
  interface SpineItem {
    kind: 'clip' | 'gap'
    startFrame: number
    durationFrames: number
    clip?: PrevisClip
  }

  const spineItems: SpineItem[] = []
  let cursor = 0
  for (const clip of primaryClips) {
    const clipStart = secToFrames(clip.startSec, seq.fps)
    const clipDur = Math.max(1, secToFrames(clip.durationSec, seq.fps))
    if (clipStart > cursor) {
      spineItems.push({ kind: 'gap', startFrame: cursor, durationFrames: clipStart - cursor })
      cursor = clipStart
    }
    const effectiveStart = Math.max(cursor, clipStart)
    spineItems.push({ kind: 'clip', startFrame: effectiveStart, durationFrames: clipDur, clip })
    cursor = effectiveStart + clipDur
  }
  if (cursor < totalFrames || spineItems.length === 0) {
    spineItems.push({
      kind: 'gap',
      startFrame: cursor,
      durationFrames: Math.max(1, totalFrames - cursor),
    })
  }

  // Attach secondary connected clips and markers to the spine element covering their timeline start.
  const attachedClips = new Map<number, PrevisClip[]>()
  const attachedMarkers = new Map<number, PrevisSequence['markers']>()

  const findSpineIndex = (frame: number): number => {
    for (let i = 0; i < spineItems.length; i += 1) {
      const item = spineItems[i]!
      if (frame >= item.startFrame && frame < item.startFrame + item.durationFrames) return i
    }
    return Math.max(0, spineItems.length - 1)
  }

  for (const clip of secondaryClips) {
    const idx = findSpineIndex(secToFrames(clip.startSec, seq.fps))
    const list = attachedClips.get(idx) ?? []
    list.push(clip)
    attachedClips.set(idx, list)
  }

  for (const marker of seq.markers) {
    const idx = findSpineIndex(secToFrames(marker.timeSec, seq.fps))
    const list = attachedMarkers.get(idx) ?? []
    list.push(marker)
    attachedMarkers.set(idx, list)
  }

  const formatName = `FFVideoFormat${dims.height}p${String(seq.fps).replace('.', '')}`
  const frameDurStr = `${tb.frameDurationNum}/${tb.frameDurationDen}s`

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE fcpxml>',
    '<fcpxml version="1.10">',
    '  <resources>',
    `    <format id="r1" name="${xmlAttr(formatName)}" frameDuration="${frameDurStr}" width="${dims.width}" height="${dims.height}" colorSpace="1-1-1 (Rec. 709)"/>`,
    '    <effect id="r2" name="Basic Title" uid=".../Titles.localized/Bumper:Opener.localized/Basic Title.localized/Basic Title.moti"/>',
    '    <effect id="r3" name="Cross Dissolve" uid="FxPlug:4731E73A-8DAC-4113-9A30-AE85B1761265"/>',
  ]

  for (const entry of manifest.entries) {
    const assetFrames = Math.max(1, secToFrames(entry.durationSec, seq.fps))
    const durAttr = entry.mime.startsWith('image/') ? '0s' : fcpxmlRational(assetFrames, tb)
    const attrs = [
      `id="${entry.assetId}"`,
      `name="${xmlAttr(entry.displayName)}"`,
      `start="0s"`,
      `duration="${durAttr}"`,
      `hasVideo="${entry.hasVideo ? '1' : '0'}"`,
      `hasAudio="${entry.hasAudio ? '1' : '0'}"`,
      ...(entry.hasVideo ? ['format="r1"'] : []),
      ...(entry.hasAudio ? ['audioSources="1"', 'audioChannels="2"', 'audioRate="48000"'] : []),
    ].join(' ')
    lines.push(`    <asset ${attrs}>`)
    lines.push(`      <media-rep kind="original-media" src="file://./${encodePathUrl(entry.relativePath)}"/>`)
    lines.push('    </asset>')
  }

  lines.push('  </resources>')
  lines.push('  <library>')
  lines.push(`    <event name="${xmlAttr(project.title || 'Add Value Production Suite')}">`)
  lines.push(`      <project name="${xmlAttr(seq.name)}">`)
  lines.push(
    `        <sequence format="r1" duration="${fcpxmlRational(totalFrames, tb)}" tcStart="${fcpxmlRational(tcStartFrames, tb)}" tcFormat="NDF" audioLayout="stereo" audioRate="48k">`,
  )
  lines.push('          <spine>')

  const sceneById = new Map(project.scenes.map((scene) => [scene.id, scene]))

  spineItems.forEach((item, index) => {
    const offsetStr = fcpxmlRational(tcStartFrames + item.startFrame, tb)
    const durStr = fcpxmlRational(item.durationFrames, tb)
    const children: string[] = []

    const connected = attachedClips.get(index) ?? []
    for (const c of connected) {
      const lane = laneByTrackId.get(c.trackId) ?? 1
      const cOffset = fcpxmlRational(tcStartFrames + secToFrames(c.startSec, seq.fps), tb)
      const cStart = fcpxmlRational(secToFrames(c.sourceInSec, seq.fps), tb)
      const cDur = fcpxmlRational(Math.max(1, secToFrames(c.durationSec, seq.fps)), tb)
      const media = c.mediaHash ? manifest.byHash.get(c.mediaHash) : undefined
      if (media) {
        children.push(
          `              <asset-clip ref="${media.assetId}" lane="${lane}" offset="${cOffset}" name="${xmlAttr(c.name)}" start="${cStart}" duration="${cDur}"${c.muted ? ' enabled="0"' : ''}/>`,
        )
      } else {
        const slate = c.slateText || c.name
        children.push(
          `              <title ref="r2" lane="${lane}" offset="${cOffset}" name="${xmlAttr(c.name)}" start="0s" duration="${cDur}">`,
        )
        children.push(`                <text><text-style ref="ts-${c.id}">${xmlText(slate)}</text-style></text>`)
        children.push(
          `                <text-style-def id="ts-${c.id}"><text-style fontSize="64" alignment="center"/></text-style-def>`,
        )
        children.push('              </title>')
      }
    }

    const markers = attachedMarkers.get(index) ?? []
    for (const marker of markers) {
      const mStart = fcpxmlRational(tcStartFrames + secToFrames(marker.timeSec, seq.fps), tb)
      children.push(
        `              <marker start="${mStart}" duration="${frameDurStr}" value="${xmlAttr(marker.label)}"${marker.notes ? ` note="${xmlAttr(marker.notes)}"` : ''}/>`,
      )
    }

    if (item.kind === 'gap' || !item.clip) {
      if (children.length === 0) {
        lines.push(`            <gap name="Gap" offset="${offsetStr}" start="0s" duration="${durStr}"/>`)
      } else {
        lines.push(`            <gap name="Gap" offset="${offsetStr}" start="0s" duration="${durStr}">`)
        lines.push(...children)
        lines.push('            </gap>')
      }
      return
    }

    const clip = item.clip
    if (clip.transitionIn && clip.transitionIn.type !== 'cut' && clip.transitionIn.durationSec > 0) {
      const trFrames = Math.max(1, secToFrames(clip.transitionIn.durationSec, seq.fps))
      const trOffset = fcpxmlRational(Math.max(0, tcStartFrames + item.startFrame - Math.floor(trFrames / 2)), tb)
      lines.push(
        `            <transition name="${clip.transitionIn.type === 'fade' ? 'Fade to Color' : 'Cross Dissolve'}" offset="${trOffset}" duration="${fcpxmlRational(trFrames, tb)}">`,
      )
      lines.push('              <filter-video ref="r3" name="Cross Dissolve"/>')
      lines.push('            </transition>')
    }

    const media = clip.mediaHash ? manifest.byHash.get(clip.mediaHash) : undefined
    const scene = clip.sceneId ? sceneById.get(clip.sceneId) : undefined
    const noteText = [
      scene ? `Sc ${scene.number}` : '',
      clip.shotNumber ? `Shot ${clip.shotNumber}` : '',
      clip.camera ? `Cam ${clip.camera}` : '',
      clip.lens ? `Lens ${clip.lens}` : '',
      clip.take ? formatTakeTag(clip.take) : '',
      clip.notes,
    ]
      .filter(Boolean)
      .join(' · ')
    if (noteText) {
      children.unshift(`              <note>${xmlText(noteText)}</note>`)
    }

    const speed = clipPlaybackSpeed(clip)
    if (clip.freezeFrame || Math.abs(speed - 1) > 0.001) {
      const srcInFrames = secToFrames(clip.sourceInSec, seq.fps)
      const srcSpanFrames = clip.freezeFrame ? 0 : Math.max(1, Math.round(item.durationFrames * speed))
      children.push(
        '              <timeMap>',
        `                <timept time="0s" value="${fcpxmlRational(srcInFrames, tb)}" interp="linear"/>`,
        `                <timept time="${durStr}" value="${fcpxmlRational(srcInFrames + srcSpanFrames, tb)}" interp="linear"/>`,
        '              </timeMap>',
      )
    }

    const cStart = fcpxmlRational(secToFrames(clip.sourceInSec, seq.fps), tb)
    if (media) {
      const attrs = `ref="${media.assetId}" offset="${offsetStr}" name="${xmlAttr(clip.name)}" start="${cStart}" duration="${durStr}"${clip.muted ? ' enabled="0"' : ''}`
      if (children.length === 0) {
        lines.push(`            <asset-clip ${attrs}/>`)
      } else {
        lines.push(`            <asset-clip ${attrs}>`)
        lines.push(...children)
        lines.push('            </asset-clip>')
      }
    } else {
      const slate = clip.slateText || clip.name
      lines.push(`            <title ref="r2" offset="${offsetStr}" name="${xmlAttr(clip.name)}" start="0s" duration="${durStr}">`)
      lines.push(`              <text><text-style ref="ts-${clip.id}">${xmlText(slate)}</text-style></text>`)
      lines.push(
        `              <text-style-def id="ts-${clip.id}"><text-style fontSize="64" alignment="center"/></text-style-def>`,
      )
      lines.push(...children)
      lines.push('            </title>')
    }
  })

  lines.push('          </spine>')
  lines.push('        </sequence>')
  lines.push('      </project>')
  lines.push('    </event>')
  lines.push('  </library>')
  lines.push('</fcpxml>')
  return `${lines.join('\n')}\n`
}

/**
 * Export a nonlinear PrevisSequence as Premiere Pro / Final Cut Pro 7 XML (XMEML v5).
 * Compatible with Adobe Premiere Pro, DaVinci Resolve, Final Cut Pro 7, Kdenlive, Shotcut, and Lightworks.
 */
export function exportPremiereXml(project: Project, seq: PrevisSequence): string {
  const tb = rationalTimebase(seq.fps)
  const dims = resolutionDimensions(seq.resolution)
  const manifest = buildMediaManifest(project, seq)
  const totalSec = Math.max(1, sequenceDurationSec(seq))
  const totalFrames = Math.max(1, secToFrames(totalSec, seq.fps))
  const tcStartFrames = Math.max(0, Math.round(seq.startTimecodeSec * tb.timebase))
  const startTcString = formatSmpteTimecode(0, seq.fps, seq.startTimecodeSec)
  const sceneById = new Map(project.scenes.map((scene) => [scene.id, scene]))

  const definedFiles = new Set<string>()
  const videoTracks = tracksOfKind(seq, 'video')
  const audioTracks = tracksOfKind(seq, 'audio')
  let clipItemCounter = 0

  interface LinkedVideoAudioEntry {
    videoClipItemId: string
    videoTrackIndex: number
    audioClipItemId: string
    audioTrackIndex: number
    clip: PrevisClip
    entry: ExportMediaEntry
  }
  const linkedVideoAudio: LinkedVideoAudioEntry[] = []
  const embeddedAudioTrackIndex = audioTracks.length + 1

  const renderRate = (indent: string) => [
    `${indent}<rate>`,
    `${indent}  <timebase>${tb.timebase}</timebase>`,
    `${indent}  <ntsc>${tb.ntsc ? 'TRUE' : 'FALSE'}</ntsc>`,
    `${indent}</rate>`,
  ]

  const renderFileElement = (indent: string, entry: ExportMediaEntry): string[] => {
    if (definedFiles.has(entry.fileId)) {
      return [`${indent}<file id="${entry.fileId}"/>`]
    }
    definedFiles.add(entry.fileId)
    const fileDur = Math.max(1, secToFrames(entry.durationSec, seq.fps))
    const out: string[] = [
      `${indent}<file id="${entry.fileId}">`,
      `${indent}  <name>${xmlText(entry.fileName)}</name>`,
      `${indent}  <pathurl>file://localhost/${encodePathUrl(entry.relativePath)}</pathurl>`,
      ...renderRate(`${indent}  `),
      `${indent}  <duration>${fileDur}</duration>`,
      `${indent}  <timecode>`,
      ...renderRate(`${indent}    `),
      `${indent}    <string>00:00:00:00</string>`,
      `${indent}    <frame>0</frame>`,
      `${indent}    <displayformat>NDF</displayformat>`,
      `${indent}  </timecode>`,
      `${indent}  <media>`,
    ]
    if (entry.hasVideo) {
      out.push(
        `${indent}    <video>`,
        `${indent}      <samplecharacteristics>`,
        ...renderRate(`${indent}        `),
        `${indent}        <width>${dims.width}</width>`,
        `${indent}        <height>${dims.height}</height>`,
        `${indent}      </samplecharacteristics>`,
        `${indent}    </video>`,
      )
    }
    if (entry.hasAudio) {
      out.push(
        `${indent}    <audio>`,
        `${indent}      <samplecharacteristics>`,
        `${indent}        <depth>16</depth>`,
        `${indent}        <samplerate>48000</samplerate>`,
        `${indent}      </samplecharacteristics>`,
        `${indent}      <channelcount>2</channelcount>`,
        `${indent}    </audio>`,
      )
    }
    out.push(`${indent}  </media>`, `${indent}</file>`)
    return out
  }

  const renderTrackClips = (track: PrevisTrack, isAudio: boolean, trackIndex: number): string[] => {
    const trackClips = seq.clips
      .filter((clip) => clip.trackId === track.id)
      .sort((a, b) => a.startSec - b.startSec)
    const out: string[] = [
      '        <track>',
      `          <enabled>${track.muted ? 'FALSE' : 'TRUE'}</enabled>`,
      `          <locked>${track.locked ? 'TRUE' : 'FALSE'}</locked>`,
    ]

    for (const clip of trackClips) {
      clipItemCounter += 1
      const clipItemId = `clipitem-${clipItemCounter}`
      const startFrame = secToFrames(clip.startSec, seq.fps)
      const durFrames = Math.max(1, secToFrames(clip.durationSec, seq.fps))
      const endFrame = startFrame + durFrames
      const inFrame = secToFrames(clip.sourceInSec, seq.fps)
      const speed = clipPlaybackSpeed(clip)
      const outFrame = inFrame + (clip.freezeFrame ? 1 : Math.max(1, Math.round(durFrames * speed)))
      const entry = clip.mediaHash ? manifest.byHash.get(clip.mediaHash) : undefined
      const scene = clip.sceneId ? sceneById.get(clip.sceneId) : undefined
      const comment = [
        scene ? `Sc ${scene.number}` : '',
        clip.shotNumber ? `Shot ${clip.shotNumber}` : '',
        clip.shotSize ?? '',
        clip.camera ? `Cam ${clip.camera}` : '',
        clip.lens ? `Lens ${clip.lens}` : '',
        clip.take ? formatTakeTag(clip.take) : '',
        clip.freezeFrame ? 'FREEZE' : Math.abs(speed - 1) > 0.001 ? `SPEED ${Math.round(speed * 100)}%` : '',
        clip.notes,
      ]
        .filter(Boolean)
        .join(' | ')

      let pairedAudioId: string | null = null
      if (!isAudio && clip.kind === 'video' && !clip.muted && !clip.freezeFrame && entry?.hasAudio) {
        clipItemCounter += 1
        pairedAudioId = `clipitem-${clipItemCounter}`
        linkedVideoAudio.push({
          videoClipItemId: clipItemId,
          videoTrackIndex: trackIndex,
          audioClipItemId: pairedAudioId,
          audioTrackIndex: embeddedAudioTrackIndex,
          clip,
          entry,
        })
      }

      if (!isAudio && clip.transitionIn && clip.transitionIn.type !== 'cut' && clip.transitionIn.durationSec > 0) {
        const trDur = Math.max(1, secToFrames(clip.transitionIn.durationSec, seq.fps))
        const trHalf = Math.floor(trDur / 2)
        const effectName = clip.transitionIn.type === 'fade' ? 'Dip to Color Dissolve' : 'Cross Dissolve'
        out.push(
          '          <transitionitem>',
          ...renderRate('            '),
          `            <start>${Math.max(0, startFrame - trHalf)}</start>`,
          `            <end>${startFrame + (trDur - trHalf)}</end>`,
          '            <alignment>center</alignment>',
          '            <effect>',
          `              <name>${effectName}</name>`,
          `              <effectid>${clip.transitionIn.type === 'fade' ? 'DipToColorDissolve' : 'CrossDissolve'}</effectid>`,
          '              <effecttype>transition</effecttype>',
          '              <mediatype>video</mediatype>',
          '            </effect>',
          '          </transitionitem>',
        )
      }

      out.push(
        `          <clipitem id="${clipItemId}">`,
        `            <name>${xmlText(clip.name)}</name>`,
        `            <enabled>${clip.muted ? 'FALSE' : 'TRUE'}</enabled>`,
        `            <duration>${Math.max(outFrame, durFrames)}</duration>`,
        ...renderRate('            '),
        `            <start>${startFrame}</start>`,
        `            <end>${endFrame}</end>`,
        `            <in>${inFrame}</in>`,
        `            <out>${outFrame}</out>`,
      )
      if (entry) {
        out.push(...renderFileElement('            ', entry))
      } else if (!isAudio) {
        out.push(
          '            <effect>',
          '              <name>Slug</name>',
          '              <effectid>Slug</effectid>',
          '              <effecttype>generator</effecttype>',
          '              <mediatype>video</mediatype>',
          '            </effect>',
        )
      }
      if (clip.freezeFrame || Math.abs(speed - 1) > 0.001) {
        out.push(
          '            <filter>',
          '              <effect>',
          '                <name>Time Remap</name>',
          '                <effectid>timeremap</effectid>',
          '                <effecttype>motion</effecttype>',
          `                <mediatype>${isAudio ? 'audio' : 'video'}</mediatype>`,
          '                <parameter>',
          '                  <parameterid>speed</parameterid>',
          `                  <value>${clip.freezeFrame ? 0 : Number((speed * 100).toFixed(2))}</value>`,
          '                </parameter>',
          '              </effect>',
          '            </filter>',
        )
      }
      if (comment) {
        out.push(
          '            <comments>',
          `              <mastercomment1>${xmlText(comment)}</mastercomment1>`,
          '            </comments>',
        )
      }
      if (pairedAudioId) {
        out.push(
          '            <link>',
          `              <linkclipref>${clipItemId}</linkclipref>`,
          '              <mediatype>video</mediatype>',
          `              <trackindex>${trackIndex}</trackindex>`,
          '            </link>',
          '            <link>',
          `              <linkclipref>${pairedAudioId}</linkclipref>`,
          '              <mediatype>audio</mediatype>',
          `              <trackindex>${embeddedAudioTrackIndex}</trackindex>`,
          '            </link>',
        )
      }
      if (isAudio) {
        out.push(
          '            <sourcetrack>',
          '              <mediatype>audio</mediatype>',
          '              <trackindex>1</trackindex>',
          '            </sourcetrack>',
        )
      }
      out.push('          </clipitem>')
    }

    out.push('        </track>')
    return out
  }

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE xmeml>',
    '<xmeml version="5">',
    `  <sequence id="sequence-1">`,
    `    <name>${xmlText(seq.name)}</name>`,
    `    <duration>${totalFrames}</duration>`,
    ...renderRate('    '),
    '    <timecode>',
    ...renderRate('      '),
    `      <string>${startTcString}</string>`,
    `      <frame>${tcStartFrames}</frame>`,
    '      <displayformat>NDF</displayformat>',
    '    </timecode>',
    '    <media>',
    '      <video>',
    '        <format>',
    '          <samplecharacteristics>',
    ...renderRate('            '),
    `            <width>${dims.width}</width>`,
    `            <height>${dims.height}</height>`,
    '            <anamorphic>FALSE</anamorphic>',
    '            <pixelaspectratio>square</pixelaspectratio>',
    '            <fielddominance>none</fielddominance>',
    '          </samplecharacteristics>',
    '        </format>',
  ]

  videoTracks.forEach((track, idx) => {
    lines.push(...renderTrackClips(track, false, idx + 1))
  })
  lines.push('      </video>')

  lines.push(
    '      <audio>',
    '        <numOutputChannels>2</numOutputChannels>',
    '        <format>',
    '          <samplecharacteristics>',
    '            <depth>16</depth>',
    '            <samplerate>48000</samplerate>',
    '          </samplecharacteristics>',
    '        </format>',
  )
  audioTracks.forEach((track, idx) => {
    lines.push(...renderTrackClips(track, true, idx + 1))
  })

  // Emit linked embedded audio track for unmuted video clips (test footage production audio)
  if (linkedVideoAudio.length > 0) {
    lines.push('        <track>', '          <enabled>TRUE</enabled>', '          <locked>FALSE</locked>')
    for (const linked of linkedVideoAudio) {
      const startFrame = secToFrames(linked.clip.startSec, seq.fps)
      const durFrames = Math.max(1, secToFrames(linked.clip.durationSec, seq.fps))
      const endFrame = startFrame + durFrames
      const inFrame = secToFrames(linked.clip.sourceInSec, seq.fps)
      const speed = clipPlaybackSpeed(linked.clip)
      const outFrame = inFrame + Math.max(1, Math.round(durFrames * speed))
      lines.push(
        `          <clipitem id="${linked.audioClipItemId}">`,
        `            <name>${xmlText(linked.clip.name)}</name>`,
        '            <enabled>TRUE</enabled>',
        `            <duration>${Math.max(outFrame, durFrames)}</duration>`,
        ...renderRate('            '),
        `            <start>${startFrame}</start>`,
        `            <end>${endFrame}</end>`,
        `            <in>${inFrame}</in>`,
        `            <out>${outFrame}</out>`,
        ...renderFileElement('            ', linked.entry),
        '            <sourcetrack>',
        '              <mediatype>audio</mediatype>',
        '              <trackindex>1</trackindex>',
        '            </sourcetrack>',
        '            <link>',
        `              <linkclipref>${linked.videoClipItemId}</linkclipref>`,
        '              <mediatype>video</mediatype>',
        `              <trackindex>${linked.videoTrackIndex}</trackindex>`,
        '            </link>',
        '            <link>',
        `              <linkclipref>${linked.audioClipItemId}</linkclipref>`,
        '              <mediatype>audio</mediatype>',
        `              <trackindex>${linked.audioTrackIndex}</trackindex>`,
        '            </link>',
        '          </clipitem>',
      )
    }
    lines.push('        </track>')
  }

  lines.push('      </audio>')
  lines.push('    </media>')

  for (const marker of seq.markers) {
    const mFrame = secToFrames(marker.timeSec, seq.fps)
    lines.push(
      '    <marker>',
      `      <name>${xmlText(marker.label)}</name>`,
      `      <comment>${xmlText(marker.notes)}</comment>`,
      `      <in>${mFrame}</in>`,
      '      <out>-1</out>',
      '    </marker>',
    )
  }

  lines.push('  </sequence>')
  lines.push('</xmeml>')
  return `${lines.join('\n')}\n`
}

/**
 * Export a nonlinear PrevisSequence as OpenTimelineIO (.otio) JSON.
 * Supported by DaVinci Resolve, Avid Media Composer, Premiere Pro, Blender VSE, Nuke Studio, and Kdenlive.
 */
export function exportOtio(project: Project, seq: PrevisSequence): string {
  const tb = rationalTimebase(seq.fps)
  const dims = resolutionDimensions(seq.resolution)
  const manifest = buildMediaManifest(project, seq)
  const sceneById = new Map(project.scenes.map((scene) => [scene.id, scene]))
  const tcStartFrames = Math.max(0, Math.round(seq.startTimecodeSec * tb.timebase))

  const rational = (frames: number) => ({
    OTIO_SCHEMA: 'RationalTime.1',
    rate: Number(tb.exactFps.toFixed(6)),
    value: frames,
  })

  const timeRange = (startFrames: number, durationFrames: number) => ({
    OTIO_SCHEMA: 'TimeRange.1',
    start_time: rational(startFrames),
    duration: rational(durationFrames),
  })

  const otioTracks = seq.tracks.map((track) => {
    const sortedClips = seq.clips
      .filter((clip) => clip.trackId === track.id)
      .sort((a, b) => a.startSec - b.startSec)

    const children: unknown[] = []
    let cursor = 0

    for (const clip of sortedClips) {
      const clipStart = secToFrames(clip.startSec, seq.fps)
      const clipDur = Math.max(1, secToFrames(clip.durationSec, seq.fps))
      const sourceIn = secToFrames(clip.sourceInSec, seq.fps)

      if (clipStart > cursor) {
        children.push({
          OTIO_SCHEMA: 'Gap.1',
          name: '',
          source_range: timeRange(0, clipStart - cursor),
          effects: [],
          markers: [],
          metadata: {},
        })
        cursor = clipStart
      }

      if (clip.transitionIn && clip.transitionIn.type !== 'cut' && clip.transitionIn.durationSec > 0 && children.length > 0) {
        const trFrames = Math.max(1, secToFrames(clip.transitionIn.durationSec, seq.fps))
        const half = Math.max(1, Math.floor(trFrames / 2))
        children.push({
          OTIO_SCHEMA: 'Transition.1',
          name: clip.transitionIn.type === 'fade' ? 'Fade' : 'Cross Dissolve',
          transition_type: 'SMPTE_Dissolve',
          in_offset: rational(half),
          out_offset: rational(Math.max(1, trFrames - half)),
          metadata: { avps_transition: clip.transitionIn.type },
        })
      }

      const entry = clip.mediaHash ? manifest.byHash.get(clip.mediaHash) : undefined
      const scene = clip.sceneId ? sceneById.get(clip.sceneId) : undefined
      const mediaRef = entry
        ? {
            OTIO_SCHEMA: 'ExternalReference.1',
            name: entry.fileName,
            target_url: entry.relativePath,
            available_range: timeRange(0, Math.max(sourceIn + clipDur, secToFrames(entry.durationSec, seq.fps))),
            metadata: { mime: entry.mime, sha256: entry.hash },
          }
        : {
            OTIO_SCHEMA: 'MissingReference.1',
            name: clip.name,
            metadata: { kind: clip.kind, slateText: clip.slateText ?? clip.name },
          }

      const clipEffects: unknown[] = []
      const speed = clipPlaybackSpeed(clip)
      if (clip.freezeFrame) {
        clipEffects.push({
          OTIO_SCHEMA: 'FreezeFrame.1',
          name: 'Freeze Frame',
          effect_name: 'FreezeFrame',
          metadata: {},
        })
      } else if (Math.abs(speed - 1) > 0.001) {
        clipEffects.push({
          OTIO_SCHEMA: 'LinearTimeWarp.1',
          name: 'Time Warp',
          effect_name: 'LinearTimeWarp',
          time_scalar: Number(speed.toFixed(4)),
          metadata: {},
        })
      }

      children.push({
        OTIO_SCHEMA: 'Clip.2',
        name: clip.name,
        source_range: timeRange(sourceIn, clipDur),
        media_reference: mediaRef,
        active_media_reference_key: 'DEFAULT_MEDIA',
        enabled: !clip.muted,
        effects: clipEffects,
        markers: [],
        metadata: {
          avps: {
            clipId: clip.id,
            kind: clip.kind,
            ...(scene ? { sceneNumber: scene.number, sceneHeading: scene.heading } : {}),
            ...(clip.shotNumber ? { shotNumber: clip.shotNumber } : {}),
            ...(clip.shotSize ? { shotSize: clip.shotSize } : {}),
            ...(clip.notes ? { notes: clip.notes } : {}),
            ...(clip.slateText ? { slateText: clip.slateText } : {}),
            ...(clip.opacity !== undefined ? { opacity: clip.opacity } : {}),
            ...(clip.scale !== undefined ? { scale: clip.scale } : {}),
            ...(clip.panX !== undefined ? { panX: clip.panX } : {}),
            ...(clip.panY !== undefined ? { panY: clip.panY } : {}),
            ...(clip.fit ? { fit: clip.fit } : {}),
            ...(clip.rotation ? { rotation: clip.rotation } : {}),
            ...(clip.flipH ? { flipH: clip.flipH } : {}),
            ...(clip.speed !== undefined ? { speed: clip.speed } : {}),
            ...(clip.freezeFrame ? { freezeFrame: clip.freezeFrame } : {}),
            ...(typeof clip.hasAudio === 'boolean' ? { hasAudio: clip.hasAudio } : {}),
            ...(clip.camera ? { camera: clip.camera } : {}),
            ...(clip.lens ? { lens: clip.lens } : {}),
            ...(clip.take ? { take: clip.take } : {}),
            ...(typeof clip.sourceFps === 'number' ? { sourceFps: clip.sourceFps } : {}),
            ...(clip.volume !== undefined ? { volume: clip.volume } : {}),
          },
        },
      })
      cursor = Math.max(cursor, clipStart) + clipDur
    }

    return {
      OTIO_SCHEMA: 'Track.1',
      name: track.name,
      kind: track.kind === 'audio' ? 'Audio' : 'Video',
      enabled: !track.muted,
      children,
      effects: [],
      markers: [],
      metadata: {
        avps: {
          trackId: track.id,
          locked: track.locked,
          solo: track.solo,
          ...(typeof track.syncLock === 'boolean' ? { syncLock: track.syncLock } : {}),
          volume: track.volume,
          opacity: track.opacity,
        },
      },
    }
  })

  // Also append a Production Audio track for embedded unmuted video clip audio so NLEs keep camera sound
  const embeddedVideoAudioClips = seq.clips
    .filter((clip) => {
      if (clip.kind !== 'video' || clip.muted || clip.freezeFrame || !clip.mediaHash) return false
      const entry = manifest.byHash.get(clip.mediaHash)
      return Boolean(entry?.hasAudio)
    })
    .sort((a, b) => a.startSec - b.startSec)

  if (embeddedVideoAudioClips.length > 0) {
    const prodChildren: unknown[] = []
    let cursor = 0
    for (const clip of embeddedVideoAudioClips) {
      const clipStart = secToFrames(clip.startSec, seq.fps)
      const clipDur = Math.max(1, secToFrames(clip.durationSec, seq.fps))
      const sourceIn = secToFrames(clip.sourceInSec, seq.fps)
      if (clipStart > cursor) {
        prodChildren.push({
          OTIO_SCHEMA: 'Gap.1',
          name: '',
          source_range: timeRange(0, clipStart - cursor),
          effects: [],
          markers: [],
          metadata: {},
        })
        cursor = clipStart
      }
      const entry = manifest.byHash.get(clip.mediaHash!)!
      prodChildren.push({
        OTIO_SCHEMA: 'Clip.2',
        name: `${clip.name} (Production Audio)`,
        source_range: timeRange(sourceIn, clipDur),
        media_reference: {
          OTIO_SCHEMA: 'ExternalReference.1',
          name: entry.fileName,
          target_url: entry.relativePath,
          available_range: timeRange(0, Math.max(sourceIn + clipDur, secToFrames(entry.durationSec, seq.fps))),
          metadata: { mime: entry.mime, sha256: entry.hash },
        },
        active_media_reference_key: 'DEFAULT_MEDIA',
        enabled: true,
        effects: [],
        markers: [],
        metadata: { avps: { embeddedFromClipId: clip.id } },
      })
      cursor = Math.max(cursor, clipStart) + clipDur
    }
    otioTracks.push({
      OTIO_SCHEMA: 'Track.1',
      name: `A${tracksOfKind(seq, 'audio').length + 1} (Camera Audio)`,
      kind: 'Audio',
      enabled: true,
      children: prodChildren,
      effects: [],
      markers: [],
      metadata: {
        avps: {
          trackId: 'embedded-camera-audio',
          locked: false,
          solo: false,
          volume: 1,
          opacity: 1,
          embeddedFromVideoTrack: true,
        },
      },
    } as (typeof otioTracks)[number])
  }

  const otioMarkers = seq.markers.map((marker) => ({
    OTIO_SCHEMA: 'Marker.2',
    name: marker.label,
    color: 'CYAN',
    comment: marker.notes,
    marked_range: timeRange(secToFrames(marker.timeSec, seq.fps), 1),
    metadata: { avpsMarkerId: marker.id },
  }))

  const doc = {
    OTIO_SCHEMA: 'Timeline.1',
    name: seq.name,
    global_start_time: rational(tcStartFrames),
    tracks: {
      OTIO_SCHEMA: 'Stack.1',
      name: 'tracks',
      children: otioTracks,
      effects: [],
      markers: otioMarkers,
      metadata: {},
    },
    metadata: {
      avps: {
        projectTitle: project.title,
        sequenceId: seq.id,
        fps: seq.fps,
        resolution: seq.resolution,
        width: dims.width,
        height: dims.height,
        aspectRatio: seq.aspectRatio,
        ...(seq.notes ? { notes: seq.notes } : {}),
      },
    },
  }

  return `${JSON.stringify(doc, null, 2)}\n`
}

/**
 * Export a nonlinear PrevisSequence as CMX 3600 EDL.
 * Universal conform format for Avid Media Composer, DaVinci Resolve, Premiere Pro, Vegas Pro, and Flame.
 */
export function exportPrevisEdl(project: Project, seq: PrevisSequence): string {
  const manifest = buildMediaManifest(project, seq)
  const sceneById = new Map(project.scenes.map((scene) => [scene.id, scene]))
  const title = sanitizeEdlText(`${project.title} ${seq.name}`.trim() || 'PREVIS').slice(0, 64)
  const lines: string[] = [`TITLE: ${title}`, 'FCM: NON-DROP FRAME', '']

  let eventNum = 1
  const emitTrack = (track: PrevisTrack, channelCode: string) => {
    if (track.muted) return
    const clips = seq.clips
      .filter((clip) => clip.trackId === track.id && !clip.muted)
      .sort((a, b) => a.startSec - b.startSec)

    for (const clip of clips) {
      const entry = clip.mediaHash ? manifest.byHash.get(clip.mediaHash) : undefined
      const reel = (entry?.reel ?? 'AX').padEnd(8, ' ')
      const speed = clipPlaybackSpeed(clip)
      const srcIn = formatSmpteTimecode(clip.sourceInSec, seq.fps, 0)
      const srcOut = formatSmpteTimecode(
        clip.sourceInSec + (clip.freezeFrame ? 0 : clip.durationSec * speed),
        seq.fps,
        0,
      )
      const recIn = formatSmpteTimecode(clip.startSec, seq.fps, seq.startTimecodeSec)
      const recOut = formatSmpteTimecode(clip.startSec + clip.durationSec, seq.fps, seq.startTimecodeSec)
      const num = String(eventNum).padStart(3, '0')
      eventNum += 1

      const hasDissolve =
        clip.transitionIn && clip.transitionIn.type !== 'cut' && clip.transitionIn.durationSec > 0
      const transFrames = hasDissolve
        ? String(Math.min(999, Math.max(1, secToFrames(clip.transitionIn!.durationSec, seq.fps)))).padStart(3, '0')
        : ''
      const transCol = hasDissolve ? `D    ${transFrames}` : 'C       '
      // Emit channel B (V + A1/A2) for unmuted video clips that carry embedded production audio
      const effectiveChannel =
        channelCode === 'V' && clip.kind === 'video' && !clip.muted && !clip.freezeFrame && entry?.hasAudio
          ? 'B'
          : channelCode
      const chanCol = effectiveChannel.padEnd(5, ' ')

      lines.push(`${num}  ${reel} ${chanCol} ${transCol} ${srcIn} ${srcOut} ${recIn} ${recOut}`)
      if (clip.freezeFrame || Math.abs(speed - 1) > 0.001) {
        const effFps = (seq.fps * speed).toFixed(1).padStart(5, '0')
        lines.push(`M2   ${reel}       ${effFps}                ${srcIn}`)
      }
      lines.push(`* FROM CLIP NAME: ${sanitizeEdlText(clip.name)}`)
      if (entry) {
        lines.push(`* SOURCE FILE: ${entry.fileName}`)
      }
      const scene = clip.sceneId ? sceneById.get(clip.sceneId) : undefined
      const commentParts = [
        `TRACK ${track.name}`,
        scene ? `SC ${scene.number}` : '',
        clip.shotNumber ? `SHOT ${clip.shotNumber}` : '',
        clip.shotSize ?? '',
        clip.camera ? `CAM ${clip.camera}` : '',
        clip.lens ? `LENS ${clip.lens}` : '',
        clip.take ? formatTakeTag(clip.take).toUpperCase() : '',
        clip.notes,
      ]
        .map((part) => sanitizeEdlText(part))
        .filter((part) => part.length > 0)
      if (commentParts.length > 0) {
        lines.push(`* COMMENT: ${commentParts.join(' | ')}`)
      }
    }
  }

  for (const track of tracksOfKind(seq, 'video')) {
    emitTrack(track, 'V')
  }
  for (const track of tracksOfKind(seq, 'audio')) {
    emitTrack(track, 'AA')
  }

  for (const marker of seq.markers) {
    const tc = formatSmpteTimecode(marker.timeSec, seq.fps, seq.startTimecodeSec)
    const label = sanitizeEdlText(marker.notes ? `${marker.label} - ${marker.notes}` : marker.label)
    lines.push(`* LOC: ${tc} CYAN    ${label}`)
  }

  return `${lines.join('\r\n')}\r\n`
}

/**
 * Export timeline markers as a Spotting Sheet / Marker CSV compatible with DaVinci Resolve,
 * Frame.io, and production spreadsheets.
 */
export function exportMarkersSpottingCsv(project: Project, seq: PrevisSequence): string {
  const sceneById = new Map(project.scenes.map((scene) => [scene.id, scene]))
  const vTracks = new Set(tracksOfKind(seq, 'video').map((t) => t.id))
  const header = ['Timecode In', 'Timecode Out', 'Frame', 'Scene', 'Shot', 'Clip', 'Label', 'Notes', 'Color']
  const rows: string[][] = [header]

  const sorted = [...seq.markers].sort((a, b) => a.timeSec - b.timeSec)
  for (const marker of sorted) {
    const tcIn = formatSmpteTimecode(marker.timeSec, seq.fps, seq.startTimecodeSec)
    const tcOut = formatSmpteTimecode(marker.timeSec + 1 / seq.fps, seq.fps, seq.startTimecodeSec)
    const frame = String(secToFrames(marker.timeSec, seq.fps))
    const activeClip = seq.clips.find(
      (c) => vTracks.has(c.trackId) && marker.timeSec >= c.startSec && marker.timeSec < c.startSec + c.durationSec,
    )
    const scene = activeClip?.sceneId ? sceneById.get(activeClip.sceneId) : undefined
    rows.push([
      tcIn,
      tcOut,
      frame,
      scene ? `Sc ${scene.number}` : '',
      activeClip?.shotNumber ?? '',
      activeClip?.name ?? '',
      marker.label,
      marker.notes,
      marker.color ?? 'Cyan',
    ])
  }

  return `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`
}

export async function saveMarkersSpottingCsv(
  csv: string,
  projectTitle: string,
  sequenceName: string,
): Promise<'saved' | 'aborted'> {
  return saveTextExport(csv, projectTitle, `${sequenceName} spotting sheet`, 'csv', 'text/csv', 'avps-previs-spotting-csv')
}

function csvCell(value: string): string {
  const safe = value.replace(/\r?\n/g, ' ')
  if (/[",]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`
  return safe
}

/**
 * Build an all-in-one NLE transfer package (.zip) containing FCPXML, Premiere/FCP7 XML,
 * OpenTimelineIO (.otio), CMX 3600 EDL, a spotting sheet CSV, a conform README, and optionally
 * all referenced source media files (set `includeMedia: false` for lightweight timeline-only bundles).
 */
export async function exportNleBundleZip(
  project: Project,
  seq: PrevisSequence,
  mediaOverrides?: ReadonlyMap<string, Uint8Array>,
  options: { includeMedia?: boolean } = {},
): Promise<Uint8Array> {
  const includeMedia = options.includeMedia !== false
  const manifest = buildMediaManifest(project, seq)
  const stem = safeFileStem(seq.name, 'previs-sequence')

  const files: Record<string, Uint8Array> = {
    [`${stem}.fcpxml`]: strToU8(exportFcpxml(project, seq)),
    [`${stem}-premiere.xml`]: strToU8(exportPremiereXml(project, seq)),
    [`${stem}.otio`]: strToU8(exportOtio(project, seq)),
    [`${stem}.edl`]: strToU8(exportPrevisEdl(project, seq)),
    [`${stem}-spotting.csv`]: strToU8(exportMarkersSpottingCsv(project, seq)),
    'README.txt': strToU8(buildConformReadme(project, seq, stem, manifest, includeMedia)),
  }

  if (includeMedia) {
    for (const entry of manifest.entries) {
      const override = mediaOverrides?.get(entry.hash)
      if (override) {
        files[entry.relativePath] = override
        continue
      }
      const stored = await getMedia(entry.hash).catch(() => undefined)
      if (stored) {
        files[entry.relativePath] = new Uint8Array(stored.data)
      }
    }
  }

  return new Promise<Uint8Array>((resolve, reject) => {
    zip(files, { level: 6 }, (error, data) => {
      if (error) reject(error)
      else resolve(data)
    })
  })
}

function buildConformReadme(
  project: Project,
  seq: PrevisSequence,
  stem: string,
  manifest: MediaManifest,
  includeMedia = true,
): string {
  const tcStart = formatSmpteTimecode(0, seq.fps, seq.startTimecodeSec)
  const runtime = formatSmpteTimecode(sequenceDurationSec(seq), seq.fps, 0)
  return [
    `Add Value Production Suite — Pre-Vis NLE Transfer Package`,
    `=========================================================`,
    `Project:    ${project.title}`,
    `Sequence:   ${seq.name}`,
    `Frame rate: ${seq.fps} fps`,
    `Resolution: ${seq.resolution} (${seq.aspectRatio} matte)`,
    `Start TC:   ${tcStart}`,
    `Runtime:    ${runtime}`,
    `Tracks:     ${seq.tracks.length} (${tracksOfKind(seq, 'video').length} video, ${tracksOfKind(seq, 'audio').length} audio)`,
    `Clips:      ${seq.clips.length}`,
    `Media:      ${includeMedia ? `${manifest.entries.length} bundled file(s) in ./media/` : `Timeline-only package (${manifest.entries.length} external media file(s) to relink)`}`,
    ``,
    `HOW TO IMPORT INTO YOUR NLE`,
    `---------------------------`,
    `1. Unzip this entire folder to a local drive${includeMedia ? ', keeping the ./media/ subfolder next to the timeline files' : ' and relink to your local media directory when prompted'}.`,
    ``,
    `- Apple Final Cut Pro (FCPX):`,
    `  File -> Import -> XML... -> choose "${stem}.fcpxml"`,
    ``,
    `- DaVinci Resolve:`,
    `  File -> Import -> Timeline... -> choose "${stem}.otio", "${stem}.fcpxml", or "${stem}-premiere.xml"`,
    `  (If prompted for media, point Resolve at the ./media/ folder.)`,
    ``,
    `- Adobe Premiere Pro / Final Cut Pro 7 / Kdenlive / Shotcut / Lightworks:`,
    `  File -> Import... -> choose "${stem}-premiere.xml"`,
    `  (If prompted to locate files, select the ./media/ folder.)`,
    ``,
    `- Avid Media Composer / Blender VSE / Nuke Studio / Hiero:`,
    `  Import "${stem}.otio" (OpenTimelineIO) or conform via "${stem}.edl" (CMX 3600 EDL).`,
    ``,
    `- Spotting Sheet / Marker Notes:`,
    `  Open "${stem}-spotting.csv" in Resolve, Frame.io, or any spreadsheet app.`,
    ``,
  ].join('\r\n')
}

export async function saveFcpxmlFile(
  xml: string,
  projectTitle: string,
  sequenceName: string,
): Promise<'saved' | 'aborted'> {
  return saveTextExport(xml, projectTitle, sequenceName, 'fcpxml', 'application/xml', 'avps-previs-fcpxml')
}

export async function savePremiereXmlFile(
  xml: string,
  projectTitle: string,
  sequenceName: string,
): Promise<'saved' | 'aborted'> {
  return saveTextExport(xml, projectTitle, `${sequenceName} premiere`, 'xml', 'application/xml', 'avps-previs-xmeml')
}

export async function saveOtioFile(
  otio: string,
  projectTitle: string,
  sequenceName: string,
): Promise<'saved' | 'aborted'> {
  return saveTextExport(otio, projectTitle, sequenceName, 'otio', 'application/json', 'avps-previs-otio')
}

export async function savePrevisEdlFile(
  edl: string,
  projectTitle: string,
  sequenceName: string,
): Promise<'saved' | 'aborted'> {
  return saveTextExport(edl, projectTitle, sequenceName, 'edl', 'text/plain', 'avps-previs-edl')
}

export async function saveNleBundleZip(
  project: Project,
  seq: PrevisSequence,
  options: { includeMedia?: boolean } = {},
): Promise<'saved' | 'aborted'> {
  try {
    const includeMedia = options.includeMedia !== false
    const bytes = await exportNleBundleZip(project, seq, undefined, { includeMedia })
    const body = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(body).set(bytes)
    await fileSave(new Blob([body], { type: 'application/zip' }), {
      description: copy.fullName,
      extensions: ['.zip'],
      mimeTypes: ['application/zip'],
      id: includeMedia ? 'avps-previs-nle-bundle' : 'avps-previs-nle-timelines-only',
      fileName: reportFileName(
        project.title,
        includeMedia ? `previs ${seq.name} nle bundle` : `previs ${seq.name} nle timelines`,
        'zip',
      ),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

async function saveTextExport(
  content: string,
  projectTitle: string,
  sequenceName: string,
  ext: 'fcpxml' | 'xml' | 'otio' | 'edl' | 'csv',
  mime: string,
  id: string,
): Promise<'saved' | 'aborted'> {
  try {
    await fileSave(new Blob([content], { type: `${mime};charset=utf-8` }), {
      description: copy.fullName,
      extensions: [`.${ext}`],
      mimeTypes: [mime],
      id,
      fileName: reportFileName(projectTitle, `previs ${sequenceName}`, ext),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

function fcpxmlRational(frames: number, tb: RationalTimebase): string {
  if (frames <= 0) return '0s'
  const num = frames * tb.frameDurationNum
  const den = tb.frameDurationDen
  const d = gcd(num, den)
  const rNum = num / d
  const rDen = den / d
  return rDen === 1 ? `${rNum}s` : `${rNum}/${rDen}s`
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a))
  let y = Math.abs(Math.round(b))
  while (y !== 0) {
    const t = y
    y = x % y
    x = t
  }
  return x || 1
}

function xmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function xmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function encodePathUrl(relativePath: string): string {
  return relativePath
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/')
}

function formatTakeTag(take: string): string {
  const trimmed = take.trim()
  return /^(?:tk|take)\b/i.test(trimmed) ? trimmed : `Tk ${trimmed}`
}

function sanitizeEdlText(value: string): string {
  return value.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()
}

function safeFileStem(raw: string, fallback: string): string {
  const cleaned = stripWindowsName(raw)
    .replace(/[^\w.-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 48)
  return cleaned.length > 0 ? cleaned : fallback
}

function defaultMimeForClip(clip: PrevisClip): string {
  if (clip.kind === 'audio') return 'audio/wav'
  if (clip.kind === 'video') return 'video/mp4'
  return 'image/png'
}

function resolveExtension(name: string, mime: string, kind: PrevisClip['kind']): string {
  const match = /\.[a-z0-9]{2,5}$/i.exec(name.trim())
  if (match) return match[0].toLowerCase()
  const lower = mime.toLowerCase()
  if (lower.includes('mp4')) return '.mp4'
  if (lower.includes('webm')) return kind === 'audio' ? '.weba' : '.webm'
  if (lower.includes('quicktime')) return '.mov'
  if (lower.includes('png')) return '.png'
  if (lower.includes('jpeg') || lower.includes('jpg')) return '.jpg'
  if (lower.includes('webp')) return '.webp'
  if (lower.includes('wav')) return '.wav'
  if (lower.includes('mpeg') || lower.includes('mp3')) return '.mp3'
  if (lower.includes('ogg')) return '.ogg'
  if (lower.includes('aac') || lower.includes('m4a')) return '.m4a'
  return kind === 'audio' ? '.wav' : kind === 'video' ? '.mp4' : '.png'
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}
