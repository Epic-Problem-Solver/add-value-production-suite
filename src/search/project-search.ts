import { MODULE_TOOL_META, resolveVisibleModuleSet, type Contact, type ModuleKey, type Project } from '../model'
import { copy, fill } from '../ui/copy'
import { navItemLabel, navPhases, type NavItemId } from '../ui/modules'

export interface ProjectSearchHit {
  id: string
  title: string
  snippet: string
  moduleId: NavItemId
  phaseLabel: string
  sectionLabel: string
  sceneId?: string
  elementId?: string
  hiddenTool?: boolean
  score: number
}

function phaseLabelFor(moduleId: NavItemId): string {
  const phase = navPhases.find((entry) => entry.items.includes(moduleId))
  return phase ? phase.label : 'Project'
}

function sectionPath(moduleId: NavItemId): string {
  return `${phaseLabelFor(moduleId)} · ${navItemLabel(moduleId)}`
}

function scoreField(haystack: string, needle: string, weight: number): number {
  const lower = haystack.toLowerCase()
  if (!lower) return 0
  if (lower === needle) return weight * 4
  if (lower.startsWith(needle)) return weight * 3
  const idx = lower.indexOf(needle)
  if (idx >= 0) {
    const wordBoundary = idx === 0 || /[\s\-_/.]/.test(lower[idx - 1] ?? '')
    return wordBoundary ? weight * 2 : weight
  }
  return 0
}

function matchTokens(fields: Array<[string, number]>, tokens: string[]): number {
  let total = 0
  for (const token of tokens) {
    let best = 0
    for (const [text, weight] of fields) {
      const s = scoreField(text, token, weight)
      if (s > best) best = s
    }
    if (best === 0) return 0
    total += best
  }
  return total
}

function compact(text: string, maxLen = 88): string {
  const cleaned = text.replace(/\s+/g, ' ').trim()
  if (cleaned.length <= maxLen) return cleaned
  return `${cleaned.slice(0, maxLen - 1)}…`
}

export function searchProject(
  project: Project | undefined,
  query: string,
  options: { contacts?: readonly Contact[]; limit?: number; includeHiddenModules?: boolean } = {},
): ProjectSearchHit[] {
  const limit = options.limit ?? 14
  const trimmed = query.trim().toLowerCase()
  const visibleModules = resolveVisibleModuleSet(project)
  const visible = (id: NavItemId) => id === 'settings' || visibleModules.has(id)

  // Empty query returns quick-jump suggestions across major sections.
  if (trimmed.length === 0) {
    const suggestions: ProjectSearchHit[] = []
    if (project) {
      for (const scene of project.scenes.slice(0, 3)) {
        suggestions.push({
          id: `scene:${scene.id}`,
          title: `${scene.number} · ${scene.heading}`,
          snippet: scene.synopsis ? compact(scene.synopsis) : `p.${scene.pageStart} · ${scene.set}`,
          moduleId: 'script',
          phaseLabel: phaseLabelFor('script'),
          sectionLabel: sectionPath('script'),
          sceneId: scene.id,
          score: 10,
        })
      }
      for (const idea of (project.ideas ?? []).slice(0, 2)) {
        const mod: NavItemId =
          idea.kind === 'photo' ? 'location-scout' : idea.kind === 'previs' ? 'previs' : 'ideas'
        suggestions.push({
          id: `idea:${idea.id}`,
          title: idea.title,
          snippet: compact(idea.text || `${idea.kind} capture`),
          moduleId: mod,
          phaseLabel: phaseLabelFor(mod),
          sectionLabel: sectionPath(mod),
          sceneId: idea.sceneId,
          score: 9,
        })
      }
      for (const loc of project.locations.slice(0, 2)) {
        suggestions.push({
          id: `loc:${loc.id}`,
          title: loc.name,
          snippet: compact(loc.scoutingNotes || loc.address || 'Location'),
          moduleId: 'locations',
          phaseLabel: phaseLabelFor('locations'),
          sectionLabel: sectionPath('locations'),
          score: 8,
        })
      }
      for (const el of project.elements.slice(0, 2)) {
        suggestions.push({
          id: `el:${el.id}`,
          title: el.castId ? `${el.castId} · ${el.name}` : el.name,
          snippet: compact(el.notes || el.prepStatus || 'Element'),
          moduleId: 'elements',
          phaseLabel: phaseLabelFor('elements'),
          sectionLabel: sectionPath('elements'),
          elementId: el.id,
          score: 7,
        })
      }
    }
    return suggestions.filter((hit) => visible(hit.moduleId)).slice(0, limit)
  }

  const tokens = trimmed.split(/\s+/).filter((token) => token.length > 0)
  const hits: ProjectSearchHit[] = []

  // Section shortcuts themselves so typing "floor", "sides", "budget" jumps right there
  for (const phase of navPhases) {
    for (const id of phase.items) {
      const isVisible = visible(id)
      if (!isVisible && !options.includeHiddenModules) continue
      const label = navItemLabel(id)
      const summary = id === 'settings' ? '' : MODULE_TOOL_META[id as ModuleKey].summary
      const score = matchTokens(
        [
          [label, 8],
          [phase.label, 4],
          [id, 4],
          [summary, 3],
        ],
        tokens,
      )
      if (score > 0) {
        if (isVisible) {
          hits.push({
            id: `nav:${id}`,
            title: label,
            snippet: `Open ${label} section`,
            moduleId: id,
            phaseLabel: phase.label,
            sectionLabel: sectionPath(id),
            score: score + 2,
          })
        } else {
          hits.push({
            id: `nav-hidden:${id}`,
            title: label,
            snippet: fill(copy.workspaceHiddenSearchSnippet, { label }),
            moduleId: id,
            phaseLabel: phase.label,
            sectionLabel: fill(copy.workspaceHiddenSearchLabel, { phase: phase.label }),
            hiddenTool: true,
            score: Math.max(1, score - 1),
          })
        }
      }
    }
  }

  if (!project) {
    return hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, limit)
  }

  // TV Episodes
  if (visible('episodes')) {
    for (const ep of project.episodes ?? []) {
      const score = matchTokens(
        [
          [ep.code, 10],
          [ep.title, 9],
          [ep.writer ?? '', 5],
          [ep.status ?? '', 4],
          [ep.notes, 3],
        ],
        tokens,
      )
      if (score > 0) {
        hits.push({
          id: `ep:${ep.id}`,
          title: `Ep ${ep.code} · ${ep.title}`,
          snippet: compact(ep.writer || ep.notes || ep.status || 'Episode'),
          moduleId: 'episodes',
          phaseLabel: phaseLabelFor('episodes'),
          sectionLabel: sectionPath('episodes'),
          score: score + 1,
        })
      }
    }
  }

  // Scenes (Script + Breakdown)
  for (const scene of project.scenes) {
    const score = matchTokens(
      [
        [scene.heading, 10],
        [scene.number, 9],
        [scene.set, 8],
        [scene.synopsis, 5],
        [scene.notes, 4],
        [scene.storyDay ?? '', 4],
      ],
      tokens,
    )
    if (score > 0 && visible('script')) {
      hits.push({
        id: `scene-script:${scene.id}`,
        title: `${scene.number} · ${scene.heading}`,
        snippet: compact(scene.synopsis || scene.notes || `p.${scene.pageStart} · ${scene.set}`),
        moduleId: 'script',
        phaseLabel: phaseLabelFor('script'),
        sectionLabel: sectionPath('script'),
        sceneId: scene.id,
        score,
      })
    }
    if (score > 0 && visible('breakdown')) {
      hits.push({
        id: `scene-breakdown:${scene.id}`,
        title: `${scene.number} · ${scene.heading}`,
        snippet: `${scene.elementIds.length} tagged element${scene.elementIds.length === 1 ? '' : 's'}`,
        moduleId: 'breakdown',
        phaseLabel: phaseLabelFor('breakdown'),
        sectionLabel: sectionPath('breakdown'),
        sceneId: scene.id,
        score: score - 1,
      })
    }
  }

  // Script body line match when query appears in fountain text
  if (project.script?.fountain && visible('script')) {
    const lines = project.script.fountain.split(/\r\n|\r|\n/)
    let lineMatches = 0
    for (let i = 0; i < lines.length && lineMatches < 3; i += 1) {
      const line = lines[i] ?? ''
      if (!line.trim()) continue
      const score = matchTokens([[line, 4]], tokens)
      if (score > 0) {
        const owner = project.scenes.find((s) => i + 1 >= s.lineStart && i + 1 <= s.lineEnd)
        hits.push({
          id: `script-line:${i + 1}`,
          title: compact(line, 64),
          snippet: owner ? `Line ${i + 1} in Sc. ${owner.number} (${owner.heading})` : `Script line ${i + 1}`,
          moduleId: 'script',
          phaseLabel: phaseLabelFor('script'),
          sectionLabel: sectionPath('script'),
          sceneId: owner?.id,
          score,
        })
        lineMatches += 1
      }
    }
  }

  // Field ideas, location scout snaps, and pre-vis clips
  for (const idea of project.ideas ?? []) {
    const mod: NavItemId =
      idea.kind === 'photo' ? 'location-scout' : idea.kind === 'previs' ? 'previs' : 'ideas'
    if (!visible(mod)) continue
    const score = matchTokens(
      [
        [idea.title, 10],
        [idea.text, 6],
        [idea.tags.join(' '), 7],
        [idea.kind, 4],
      ],
      tokens,
    )
    if (score > 0) {
      hits.push({
        id: `idea:${idea.id}`,
        title: idea.title,
        snippet: compact(idea.text || `${idea.kind} capture`),
        moduleId: mod,
        phaseLabel: phaseLabelFor(mod),
        sectionLabel: sectionPath(mod),
        sceneId: idea.sceneId,
        score,
      })
    }
  }

  // Breakdown Elements
  if (visible('elements')) {
    for (const element of project.elements) {
      const score = matchTokens(
        [
          [element.name, 10],
          [element.castId ? `cast ${element.castId}` : '', 7],
          [element.notes, 5],
          [element.vendor ?? '', 5],
          [element.prepStatus ?? '', 4],
        ],
        tokens,
      )
      if (score > 0) {
        hits.push({
          id: `element:${element.id}`,
          title: element.castId ? `${element.castId} · ${element.name}` : element.name,
          snippet: compact(element.notes || [element.prepStatus, element.vendor].filter(Boolean).join(' · ') || 'Breakdown element'),
          moduleId: 'elements',
          phaseLabel: phaseLabelFor('elements'),
          sectionLabel: sectionPath('elements'),
          elementId: element.id,
          score,
        })
      }
    }
  }

  // Locations & scouting notes
  if (visible('locations')) {
    for (const location of project.locations) {
      const score = matchTokens(
        [
          [location.name, 10],
          [location.address, 7],
          [location.scoutingNotes, 6],
          [location.parking, 5],
          [location.group ?? '', 5],
        ],
        tokens,
      )
      if (score > 0) {
        const photoCount = location.photos?.length ?? 0
        const photoSuffix = photoCount > 0 ? ` · ${photoCount} scout photo${photoCount === 1 ? '' : 's'}` : ''
        hits.push({
          id: `location:${location.id}`,
          title: location.name,
          snippet: compact((location.scoutingNotes || location.address || 'Location') + photoSuffix),
          moduleId: 'locations',
          phaseLabel: phaseLabelFor('locations'),
          sectionLabel: sectionPath('locations'),
          score,
        })
      }
    }
  }

  // Visuals: Shot lists, Storyboards, Floor plans, Mood boards
  if (visible('shot-lists')) {
    for (const list of project.shotLists) {
      for (const shot of list.shots) {
        const score = matchTokens(
          [
            [`${shot.number} ${shot.description}`, 9],
            [shot.lens, 6],
            [shot.size, 5],
            [shot.notes, 4],
            [list.name, 4],
          ],
          tokens,
        )
        if (score > 0) {
          hits.push({
            id: `shot:${list.id}:${shot.id}`,
            title: `Shot ${shot.number} · ${compact(shot.description, 44)}`,
            snippet: compact(`${list.name} · ${[shot.size, shot.lens, shot.movement].filter(Boolean).join(' · ')}`),
            moduleId: 'shot-lists',
            phaseLabel: phaseLabelFor('shot-lists'),
            sectionLabel: sectionPath('shot-lists'),
            sceneId: shot.sceneId,
            score,
          })
        }
      }
    }
  }

  if (visible('storyboards')) {
    for (const board of project.storyboards) {
      const boardScore = matchTokens([[board.name, 8]], tokens)
      if (boardScore > 0) {
        hits.push({
          id: `board:${board.id}`,
          title: board.name,
          snippet: `${board.frames.length} storyboard frame${board.frames.length === 1 ? '' : 's'}`,
          moduleId: 'storyboards',
          phaseLabel: phaseLabelFor('storyboards'),
          sectionLabel: sectionPath('storyboards'),
          score: boardScore,
        })
      }
      for (const frame of board.frames) {
        const score = matchTokens(
          [
            [`${frame.number} ${frame.title}`, 9],
            [frame.notes, 5],
            [frame.shotSize ?? '', 4],
          ],
          tokens,
        )
        if (score > 0) {
          hits.push({
            id: `frame:${board.id}:${frame.id}`,
            title: `Frame ${frame.number} · ${frame.title}`,
            snippet: compact(frame.notes || board.name),
            moduleId: 'storyboards',
            phaseLabel: phaseLabelFor('storyboards'),
            sectionLabel: sectionPath('storyboards'),
            sceneId: frame.sceneId,
            score,
          })
        }
      }
    }
  }

  if (visible('floor-plans')) {
    for (const plan of project.floorPlans ?? []) {
      const itemLabels = plan.items
        .map((item) => `${item.label} ${item.lens ?? ''} ${item.shotNumber ?? ''} ${item.notes ?? ''}`)
        .join(' ')
      const score = matchTokens(
        [
          [plan.name, 10],
          [plan.notes, 6],
          [itemLabels, 5],
        ],
        tokens,
      )
      if (score > 0) {
        hits.push({
          id: `floorplan:${plan.id}`,
          title: plan.name,
          snippet: compact(plan.notes || `${plan.items.length} blocking item${plan.items.length === 1 ? '' : 's'}`),
          moduleId: 'floor-plans',
          phaseLabel: phaseLabelFor('floor-plans'),
          sectionLabel: sectionPath('floor-plans'),
          sceneId: plan.sceneId,
          score,
        })
      }
    }
  }

  if (visible('mood-boards')) {
    for (const mb of project.moodBoards ?? []) {
      const captions = mb.items.map((item) => `${item.caption} ${item.notes}`).join(' ')
      const score = matchTokens(
        [
          [mb.name, 9],
          [mb.notes, 5],
          [captions, 5],
        ],
        tokens,
      )
      if (score > 0) {
        hits.push({
          id: `moodboard:${mb.id}`,
          title: mb.name,
          snippet: compact(mb.notes || `${mb.items.length} reference image${mb.items.length === 1 ? '' : 's'}`),
          moduleId: 'mood-boards',
          phaseLabel: phaseLabelFor('mood-boards'),
          sectionLabel: sectionPath('mood-boards'),
          score,
        })
      }
    }
  }

  if (visible('previs')) {
    for (const seq of project.previsSequences ?? []) {
      const seqScore = matchTokens(
        [
          [seq.name, 10],
          [seq.notes ?? '', 5],
          [`${seq.fps}fps ${seq.resolution} ${seq.aspectRatio}`, 4],
        ],
        tokens,
      )
      if (seqScore > 0) {
        hits.push({
          id: `previs-seq:${seq.id}`,
          title: seq.name,
          snippet: compact(
            seq.notes ||
              `${seq.clips.length} clip${seq.clips.length === 1 ? '' : 's'} · ${seq.tracks.length} tracks · ${seq.fps} fps`,
          ),
          moduleId: 'previs',
          phaseLabel: phaseLabelFor('previs'),
          sectionLabel: sectionPath('previs'),
          score: seqScore,
        })
      }
      for (const clip of seq.clips) {
        const clipScore = matchTokens(
          [
            [clip.name, 9],
            [clip.shotNumber ?? '', 6],
            [clip.shotSize ?? '', 4],
            [clip.notes, 5],
            [clip.slateText ?? '', 5],
          ],
          tokens,
        )
        if (clipScore > 0) {
          hits.push({
            id: `previs-clip:${seq.id}:${clip.id}`,
            title: clip.name,
            snippet: compact(`${seq.name} · ${clip.notes || clip.kind}`),
            moduleId: 'previs',
            phaseLabel: phaseLabelFor('previs'),
            sectionLabel: sectionPath('previs'),
            sceneId: clip.sceneId,
            score: clipScore,
          })
        }
      }
      for (const marker of seq.markers) {
        const markerScore = matchTokens(
          [
            [marker.label, 8],
            [marker.notes, 5],
          ],
          tokens,
        )
        if (markerScore > 0) {
          hits.push({
            id: `previs-marker:${seq.id}:${marker.id}`,
            title: `Marker · ${marker.label}`,
            snippet: compact(`${seq.name} · ${marker.notes || 'Timeline marker'}`),
            moduleId: 'previs',
            phaseLabel: phaseLabelFor('previs'),
            sectionLabel: sectionPath('previs'),
            score: markerScore,
          })
        }
      }
    }
  }

  // Stripboard shoot days & manual strips
  if (visible('stripboard')) {
    const active = project.schedules.find((s) => s.id === project.activeScheduleId) ?? project.schedules[0]
    let dayNum = 0
    for (const strip of active?.strips ?? []) {
      if (strip.kind === 'day') {
        dayNum += 1
        const label = strip.label || `Day ${dayNum}`
        const score = matchTokens(
          [
            [label, 9],
            [`day ${dayNum}`, 9],
            [strip.date ?? '', 7],
          ],
          tokens,
        )
        if (score > 0) {
          hits.push({
            id: `day:${strip.id}`,
            title: strip.date ? `${label} · ${strip.date}` : label,
            snippet: active ? `${active.name}` : 'Shoot day',
            moduleId: 'stripboard',
            phaseLabel: phaseLabelFor('stripboard'),
            sectionLabel: sectionPath('stripboard'),
            score,
          })
        }
      } else if (strip.kind === 'manual') {
        const score = matchTokens([[strip.title, 8]], tokens)
        if (score > 0) {
          hits.push({
            id: `strip:${strip.id}`,
            title: strip.title,
            snippet: 'Manual strip',
            moduleId: 'stripboard',
            phaseLabel: phaseLabelFor('stripboard'),
            sectionLabel: sectionPath('stripboard'),
            score,
          })
        }
      }
    }
  }

  // Contacts
  if (visible('contacts') && options.contacts) {
    const refByContact = new Map(project.contacts.map((ref) => [ref.contactId, ref]))
    for (const contact of options.contacts) {
      const ref = refByContact.get(contact.id)
      const score = matchTokens(
        [
          [contact.name, 10],
          [ref?.role ?? '', 7],
          [contact.email ?? '', 5],
          [contact.notes, 4],
        ],
        tokens,
      )
      if (score > 0) {
        hits.push({
          id: `contact:${contact.id}`,
          title: contact.name,
          snippet: compact(ref?.role || contact.email || contact.notes || 'Contact'),
          moduleId: 'contacts',
          phaseLabel: phaseLabelFor('contacts'),
          sectionLabel: sectionPath('contacts'),
          score,
        })
      }
    }
  }

  // Calendar events
  if (visible('calendar')) {
    for (const event of project.calendarEvents ?? []) {
      const score = matchTokens(
        [
          [event.title, 9],
          [event.date, 6],
          [event.notes, 4],
        ],
        tokens,
      )
      if (score > 0) {
        hits.push({
          id: `cal:${event.id}`,
          title: event.title,
          snippet: compact(`${event.date} · ${event.kind}`),
          moduleId: 'calendar',
          phaseLabel: phaseLabelFor('calendar'),
          sectionLabel: sectionPath('calendar'),
          score,
        })
      }
    }
  }

  // Production tasks (routes to Task Board when visible, otherwise Calendar)
  const taskModule = visible('tasks') ? 'tasks' : visible('calendar') ? 'calendar' : null
  if (taskModule) {
    for (const task of project.prepTasks ?? []) {
      const score = matchTokens(
        [
          [task.title, 9],
          [task.department, 6],
          [task.assigneeName ?? '', 6],
          [task.notes, 4],
        ],
        tokens,
      )
      if (score > 0) {
        hits.push({
          id: `task:${task.id}`,
          title: task.title,
          snippet: compact(`${task.department}${task.dueDate ? ` · due ${task.dueDate}` : ''}`),
          moduleId: taskModule,
          phaseLabel: phaseLabelFor(taskModule),
          sectionLabel: sectionPath(taskModule),
          score,
        })
      }
    }
  }

  // Casting candidates & role briefs
  if (visible('casting')) {
    const elementsById = new Map(project.elements.map((el) => [el.id, el]))
    const rolesByCand = new Map<string, string[]>()
    for (const cons of project.castingConsiderations ?? []) {
      const charName = elementsById.get(cons.elementId)?.name
      if (!charName) continue
      const list = rolesByCand.get(cons.candidateId) ?? []
      const rankSuffix = cons.rank ? ` (${cons.rank === 1 ? '1st' : cons.rank === 2 ? '2nd' : '3rd'})` : ''
      list.push(`${charName}${rankSuffix}`)
      rolesByCand.set(cons.candidateId, list)
    }
    for (const cand of project.castingCandidates ?? []) {
      const roleTags = (rolesByCand.get(cand.id) ?? []).join(', ')
      const score = matchTokens(
        [
          [cand.name, 10],
          [roleTags, 7],
          [cand.bio, 5],
          [cand.representation ?? '', 5],
          [cand.directorNotes, 5],
          [cand.castingNotes, 5],
          [cand.skills ?? '', 4],
          [cand.location ?? '', 4],
        ],
        tokens,
      )
      if (score > 0) {
        hits.push({
          id: `cast-cand:${cand.id}`,
          title: cand.name,
          snippet: compact(roleTags || cand.bio || 'Casting candidate'),
          moduleId: 'casting',
          phaseLabel: phaseLabelFor('casting'),
          sectionLabel: sectionPath('casting'),
          score,
        })
      }
    }
    for (const brief of project.castingRoles ?? []) {
      const el = elementsById.get(brief.elementId)
      if (!el) continue
      const score = matchTokens(
        [
          [el.name, 8],
          [brief.description, 6],
          [brief.ageRange ?? '', 5],
          [brief.roleType ?? '', 4],
        ],
        tokens,
      )
      if (score > 0) {
        hits.push({
          id: `cast-role:${brief.elementId}`,
          title: `${el.name} — Role brief`,
          snippet: compact(brief.description || brief.ageRange || 'Casting role brief'),
          moduleId: 'casting',
          phaseLabel: phaseLabelFor('casting'),
          sectionLabel: sectionPath('casting'),
          elementId: brief.elementId,
          score,
        })
      }
    }
  }

  // Animation pipeline shots & assets
  if (visible('pipeline') && project.pipeline) {
    const elementById = new Map(project.elements.map((el) => [el.id, el]))
    for (const shot of project.pipeline.shots) {
      const score = matchTokens(
        [
          [shot.code, 10],
          [shot.sequence, 7],
          [shot.title, 8],
          [shot.notes, 5],
          [shot.complexity, 4],
        ],
        tokens,
      )
      if (score > 0) {
        hits.push({
          id: `pipe-shot:${shot.id}`,
          title: `${shot.code} · ${shot.title || shot.sequence}`,
          snippet: compact(`${shot.frames}f · ${shot.complexity}${shot.notes ? ` · ${shot.notes}` : ''}`),
          moduleId: 'pipeline',
          phaseLabel: phaseLabelFor('pipeline'),
          sectionLabel: sectionPath('pipeline'),
          sceneId: shot.sceneId,
          score,
        })
      }
    }
    for (const asset of project.pipeline.assets) {
      const el = elementById.get(asset.elementId)
      if (!el) continue
      const score = matchTokens(
        [
          [el.name, 9],
          [asset.assetType, 6],
          [asset.notes, 5],
        ],
        tokens,
      )
      if (score > 0) {
        hits.push({
          id: `pipe-asset:${asset.elementId}`,
          title: `${el.name} (${asset.assetType})`,
          snippet: compact(asset.notes || 'Animation asset pipeline'),
          moduleId: 'pipeline',
          phaseLabel: phaseLabelFor('pipeline'),
          sectionLabel: sectionPath('pipeline'),
          elementId: asset.elementId,
          score,
        })
      }
    }
  }

  // Set log / Take logs / DPR
  if (visible('set-log')) {
    for (const take of project.takeLogs ?? []) {
      const score = matchTokens(
        [
          [`${take.sceneNumber} ${take.shotNumber} take ${take.takeNumber}`, 9],
          [take.lens, 6],
          [take.continuityNotes, 5],
        ],
        tokens,
      )
      if (score > 0) {
        hits.push({
          id: `take:${take.id}`,
          title: `Shot ${take.shotNumber} · Take ${take.takeNumber}${take.circled ? ' ★' : ''}`,
          snippet: compact(take.continuityNotes || take.lens || 'Take log'),
          moduleId: 'set-log',
          phaseLabel: phaseLabelFor('set-log'),
          sectionLabel: sectionPath('set-log'),
          sceneId: take.sceneId,
          score,
        })
      }
    }
  }

  return hits
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, limit)
}
