import { useRef, useState } from 'react'
import { newId, type AtomicCommand, type Command, type FieldIdeaKind, type Project } from '../model'
import { copy } from './copy'
import { contributeContextMenu, copyTextToClipboard } from './context-menu'
import { IdeaCapture } from './IdeaCapture'
import { MediaThumb } from './media'
import { storeMediaFile } from './media-store'

export type CaptureMode = 'ideas' | 'scout' | 'previs'

export function FieldCapture({
  project,
  mode,
  onCommand,
}: {
  project: Project | undefined
  mode: CaptureMode
  onCommand: (command: Command) => void
}) {
  if (mode === 'ideas') {
    return <IdeaCapture project={project} onCommand={onCommand} />
  }
  return <FieldCaptureForm project={project} mode={mode} onCommand={onCommand} />
}

function FieldCaptureForm({
  project,
  mode,
  onCommand,
}: {
  project: Project | undefined
  mode: CaptureMode
  onCommand: (command: Command) => void
}) {
  const [ideaTitle, setIdeaTitle] = useState('')
  const [ideaText, setIdeaText] = useState('')
  const [ideaTags, setIdeaTags] = useState('')
  const [sceneId, setSceneId] = useState('')
  const ideaTitleRef = useRef<HTMLInputElement>(null)
  const [recording, setRecording] = useState(false)
  const [voiceHash, setVoiceHash] = useState<string | null>(null)
  const [voiceCommand, setVoiceCommand] = useState<AtomicCommand | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])

  // Scout state
  const [locationId, setLocationId] = useState('')
  const [newLocName, setNewLocName] = useState('')
  const [scoutGroup, setScoutGroup] = useState('')
  const [scoutParking, setScoutParking] = useState('')
  const [scoutNotes, setScoutNotes] = useState('')
  const [scoutCoords, setScoutCoords] = useState<{ lat: number; lon: number } | null>(null)
  const [scoutPhotoHash, setScoutPhotoHash] = useState<string | null>(null)
  const [scoutMediaCmd, setScoutMediaCmd] = useState<AtomicCommand | null>(null)

  // Pre-vis state
  const [previsTitle, setPrevisTitle] = useState('')
  const [previsSceneId, setPrevisSceneId] = useState('')
  const [previsMediaHash, setPrevisMediaHash] = useState<string | null>(null)
  const [previsMediaCmd, setPrevisMediaCmd] = useState<AtomicCommand | null>(null)

  const [notice, setNotice] = useState('')

  if (!project) {
    return (
      <div className="guided-empty-card">
        <p>{copy.ideasEmptyProject}</p>
        <a className="button-link primary" href="#/home">
          {copy.openProjectsHome}
        </a>
      </div>
    )
  }

  const allIdeas = project.ideas ?? []
  const ideas = allIdeas.filter((idea) => {
    if (mode === 'ideas') return idea.kind === 'note' || idea.kind === 'voice'
    if (mode === 'scout') return idea.kind === 'photo'
    return idea.kind === 'previs'
  })
  const sceneById = new Map(project.scenes.map((scene) => [scene.id, scene]))
  const locationById = new Map(project.locations.map((loc) => [loc.id, loc]))
  const scoutTeamSuggestions = [
    ...new Set([
      ...project.locations.map((loc) => loc.group?.trim() ?? '').filter(Boolean),
      ...project.schedules.flatMap((sched) =>
        (sched.geoBoard?.teams ?? []).flatMap((team) => [team.name.trim(), team.locationGroup?.trim() ?? '']),
      ).filter(Boolean),
    ]),
  ].sort((a, b) => a.localeCompare(b))

  async function toggleVoiceRecording() {
    if (recording) {
      recorderRef.current?.stop()
      setRecording(false)
      return
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setNotice('Microphone recording is unavailable in this browser.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = new MediaRecorder(stream)
      chunksRef.current = []
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      }
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        const file = new File([blob], `voice-${Date.now()}.webm`, { type: blob.type })
        void storeMediaFile(file, 'voice.webm').then((stored) => {
          setVoiceHash(stored.hash)
          setVoiceCommand({ type: 'add-media', hash: stored.hash, media: stored.media })
          setNotice('Voice clip attached.')
        })
      }
      recorderRef.current = recorder
      recorder.start()
      setRecording(true)
      setNotice('')
    } catch {
      setNotice('Microphone permission was declined.')
    }
  }

  function submitIdea() {
    const title = ideaTitle.trim() || ideaText.trim().slice(0, 48) || (voiceHash ? 'Voice idea' : '')
    if (!title) {
      ideaTitleRef.current?.focus()
      return
    }
    const kind: FieldIdeaKind = voiceHash ? 'voice' : 'note'
    const now = new Date().toISOString()
    const tags = ideaTags
      .split(',')
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0)
    const commands: AtomicCommand[] = []
    if (voiceCommand) commands.push(voiceCommand)
    commands.push({
      type: 'add-idea',
      idea: {
        id: newId(),
        kind,
        title,
        text: ideaText.trim(),
        ...(sceneId ? { sceneId } : {}),
        ...(voiceHash ? { mediaHash: voiceHash } : {}),
        tags,
        createdAt: now,
        updatedAt: now,
      },
    })
    onCommand(commands.length === 1 ? commands[0]! : { type: 'batch', commands })
    setIdeaTitle('')
    setIdeaText('')
    setIdeaTags('')
    setVoiceHash(null)
    setVoiceCommand(null)
    setNotice('Idea saved.')
  }

  function captureGps() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setNotice('Geolocation is unavailable in this browser.')
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setScoutCoords({
          lat: Number(pos.coords.latitude.toFixed(5)),
          lon: Number(pos.coords.longitude.toFixed(5)),
        })
        setNotice('GPS coordinates captured.')
      },
      () => setNotice('Could not read GPS location.'),
    )
  }

  async function pickScoutPhoto(file: File | undefined) {
    if (!file) return
    const stored = await storeMediaFile(file, 'scout.jpg')
    setScoutPhotoHash(stored.hash)
    setScoutMediaCmd({ type: 'add-media', hash: stored.hash, media: stored.media })
    setNotice('Scout photo ready.')
  }

  function saveScout() {
    const targetId = locationId || newId()
    const creating = !locationId
    if (creating && newLocName.trim().length === 0) return
    const commands: AtomicCommand[] = []
    if (scoutMediaCmd) commands.push(scoutMediaCmd)
    if (creating) {
      const trimmedGroup = scoutGroup.trim()
      commands.push({
        type: 'add-location',
        location: {
          id: targetId,
          name: newLocName.trim(),
          address: '',
          ...(scoutCoords ? { lat: scoutCoords.lat, lon: scoutCoords.lon } : {}),
          parking: scoutParking.trim(),
          scoutingNotes: scoutNotes.trim(),
          ...(trimmedGroup ? { group: trimmedGroup } : {}),
          ...(scoutPhotoHash ? { photos: [scoutPhotoHash] } : {}),
        },
      })
    } else {
      const existing = locationById.get(targetId)
      const trimmedGroup = scoutGroup.trim()
      const nextNotes = scoutNotes.trim()
      const combinedNotes =
        nextNotes && existing?.scoutingNotes.trim()
          ? `${existing.scoutingNotes.trim()}\n${nextNotes}`
          : nextNotes || existing?.scoutingNotes || ''
      const nextPhotos = scoutPhotoHash
        ? [...new Set([...(existing?.photos ?? []), scoutPhotoHash])]
        : existing?.photos
      const patch = {
        ...(scoutCoords ? { lat: scoutCoords.lat, lon: scoutCoords.lon } : {}),
        ...(scoutParking.trim() ? { parking: scoutParking.trim() } : {}),
        ...(trimmedGroup && trimmedGroup !== (existing?.group ?? '') ? { group: trimmedGroup } : {}),
        ...(combinedNotes !== existing?.scoutingNotes ? { scoutingNotes: combinedNotes } : {}),
        ...(nextPhotos && nextPhotos.length > (existing?.photos?.length ?? 0) ? { photos: nextPhotos } : {}),
      }
      if (Object.keys(patch).length > 0) {
        commands.push({
          type: 'update-location',
          locationId: targetId,
          patch,
        })
      }
    }
    if (scoutPhotoHash) {
      const now = new Date().toISOString()
      commands.push({
        type: 'add-idea',
        idea: {
          id: newId(),
          kind: 'photo',
          title: creating ? `Scout · ${newLocName.trim()}` : `Scout · ${locationById.get(targetId)?.name ?? 'Location'}`,
          text: scoutNotes.trim(),
          locationId: targetId,
          mediaHash: scoutPhotoHash,
          tags: ['scout'],
          createdAt: now,
          updatedAt: now,
        },
      })
    }
    if (commands.length > 0) {
      onCommand(commands.length === 1 ? commands[0]! : { type: 'batch', commands })
    }
    setNewLocName('')
    setScoutGroup('')
    setScoutParking('')
    setScoutNotes('')
    setScoutCoords(null)
    setScoutPhotoHash(null)
    setScoutMediaCmd(null)
    setNotice(copy.captureScoutSaved)
  }

  async function pickPrevisMedia(file: File | undefined) {
    if (!file) return
    const stored = await storeMediaFile(file, 'previs.mp4')
    setPrevisMediaHash(stored.hash)
    setPrevisMediaCmd({ type: 'add-media', hash: stored.hash, media: stored.media })
    setNotice(`Attached ${file.name}.`)
  }

  function savePrevis() {
    const title = previsTitle.trim()
    if (!title) return
    const now = new Date().toISOString()
    const commands: AtomicCommand[] = []
    if (previsMediaCmd) commands.push(previsMediaCmd)
    commands.push({
      type: 'add-idea',
      idea: {
        id: newId(),
        kind: 'previs',
        title,
        text: previsMediaHash ? 'Pre-vis test footage attached' : 'Pre-vis shot idea',
        ...(previsSceneId ? { sceneId: previsSceneId } : {}),
        ...(previsMediaHash ? { mediaHash: previsMediaHash } : {}),
        tags: ['previs'],
        createdAt: now,
        updatedAt: now,
      },
    })
    onCommand(commands.length === 1 ? commands[0]! : { type: 'batch', commands })
    setPrevisTitle('')
    setPrevisMediaHash(null)
    setPrevisMediaCmd(null)
    setNotice(copy.capturePrevisSaved)
  }

  const subtitle =
    mode === 'scout'
      ? copy.captureScoutSubtitle
      : mode === 'previs'
        ? copy.capturePrevisSubtitle
        : copy.captureSubtitle

  return (
    <div className="capture-workspace">
      <p className="help">{subtitle}</p>

      {notice ? (
        <p className="scene-note" role="status">
          {notice}
        </p>
      ) : null}

      <div className="capture-grid">
        <section className="capture-form-panel ui-card">
          {mode === 'ideas' ? (
            <form
              className="capture-form"
              onSubmit={(event) => {
                event.preventDefault()
                submitIdea()
              }}
            >
              <label>
                {copy.captureIdeaTitle}
                <input
                  ref={ideaTitleRef}
                  type="text"
                  value={ideaTitle}
                  placeholder="Headlights flicker when door opens"
                  onChange={(event) => setIdeaTitle(event.target.value)}
                />
              </label>
              <label>
                {copy.captureIdeaText}
                <textarea
                  rows={4}
                  value={ideaText}
                  onChange={(event) => setIdeaText(event.target.value)}
                />
              </label>
              <label>
                {copy.captureAttachScene}
                <select value={sceneId} onChange={(event) => setSceneId(event.target.value)}>
                  <option value="">{copy.captureNoScene}</option>
                  {project.scenes.map((scene) => (
                    <option key={scene.id} value={scene.id}>
                      {`${scene.number} · ${scene.heading}`}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {copy.captureIdeaTags}
                <input
                  type="text"
                  value={ideaTags}
                  placeholder="lighting, beat, sound"
                  onChange={(event) => setIdeaTags(event.target.value)}
                />
              </label>
              <div className="capture-actions">
                <button type="button" onClick={() => void toggleVoiceRecording()}>
                  {recording ? copy.captureStopVoice : copy.captureRecordVoice}
                </button>
                <button type="submit" className="primary">
                  {copy.captureSaveIdea}
                </button>
              </div>
            </form>
          ) : null}

          {mode === 'scout' ? (
            <form
              className="capture-form"
              onSubmit={(event) => {
                event.preventDefault()
                saveScout()
              }}
            >
              <label>
                {copy.captureScoutLocation}
                <select value={locationId} onChange={(event) => setLocationId(event.target.value)}>
                  <option value="">+ New location</option>
                  {project.locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </label>
              {!locationId ? (
                <label>
                  {copy.captureScoutNewLocation}
                  <input
                    type="text"
                    value={newLocName}
                    placeholder="Old Mill Barn"
                    onChange={(event) => setNewLocName(event.target.value)}
                  />
                </label>
              ) : null}
              <label>
                {copy.captureScoutTeam}
                <input
                  type="text"
                  list="scout-team-suggestions"
                  value={scoutGroup}
                  placeholder={copy.captureScoutTeamPlaceholder}
                  onChange={(event) => setScoutGroup(event.target.value)}
                />
              </label>
              <datalist id="scout-team-suggestions">
                {scoutTeamSuggestions.map((item) => (
                  <option key={item} value={item} />
                ))}
              </datalist>
              <div className="capture-actions">
                <button type="button" onClick={captureGps}>
                  {copy.captureScoutCaptureGps}
                </button>
                {scoutCoords ? (
                  <span className="help">{`${scoutCoords.lat}, ${scoutCoords.lon}`}</span>
                ) : null}
              </div>
              <label>
                {copy.captureScoutPhoto}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(event) => {
                    void pickScoutPhoto(event.target.files?.[0])
                    event.target.value = ''
                  }}
                />
              </label>
              <label>
                {copy.captureScoutParking}
                <input
                  type="text"
                  value={scoutParking}
                  placeholder="Gravel lot fits 2 grip trucks"
                  onChange={(event) => setScoutParking(event.target.value)}
                />
              </label>
              <label>
                {copy.captureScoutNotes}
                <textarea
                  rows={3}
                  value={scoutNotes}
                  onChange={(event) => setScoutNotes(event.target.value)}
                />
              </label>
              <button
                type="submit"
                className="primary"
                disabled={!locationId && newLocName.trim().length === 0}
              >
                {copy.captureScoutSave}
              </button>
            </form>
          ) : null}

          {mode === 'previs' ? (
            <form
              className="capture-form"
              onSubmit={(event) => {
                event.preventDefault()
                savePrevis()
              }}
            >
              <label>
                {copy.capturePrevisTitle}
                <input
                  type="text"
                  value={previsTitle}
                  placeholder="Shot 2A handheld push test"
                  onChange={(event) => setPrevisTitle(event.target.value)}
                />
              </label>
              <label>
                {copy.captureAttachScene}
                <select value={previsSceneId} onChange={(event) => setPrevisSceneId(event.target.value)}>
                  <option value="">{copy.captureNoScene}</option>
                  {project.scenes.map((scene) => (
                    <option key={scene.id} value={scene.id}>
                      {`${scene.number} · ${scene.heading}`}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {copy.capturePrevisPickMedia}
                <input
                  type="file"
                  accept="image/*,video/*"
                  capture="environment"
                  onChange={(event) => {
                    void pickPrevisMedia(event.target.files?.[0])
                    event.target.value = ''
                  }}
                />
              </label>
              <button type="submit" className="primary" disabled={previsTitle.trim().length === 0}>
                {copy.capturePrevisSave}
              </button>
            </form>
          ) : null}
        </section>

        <section className="capture-feed" aria-label="Captured items">
          <h2>{`Captured (${ideas.length})`}</h2>
          {ideas.length === 0 ? (
            <p className="help">{copy.captureEmpty}</p>
          ) : (
            <ul className="capture-list">
              {[...ideas].reverse().map((idea) => {
                const linkedScene = idea.sceneId ? sceneById.get(idea.sceneId) : undefined
                const linkedLocation = idea.locationId ? locationById.get(idea.locationId) : undefined
                const mediaRef = idea.mediaHash ? project.media[idea.mediaHash] : undefined
                return (
                  <li
                    key={idea.id}
                    className="capture-card"
                    onContextMenu={(event) => {
                      contributeContextMenu(event, {
                        contextLabel: idea.title,
                        contextDetail: idea.kind,
                        phase: mode === 'scout' ? 'visualize' : 'write',
                        groups: [
                          {
                            id: `capture-card-${idea.id}`,
                            items: [
                              {
                                id: `capture-copy-${idea.id}`,
                                label: 'Copy note',
                                icon: 'copy',
                                onSelect: () =>
                                  void copyTextToClipboard([idea.title, idea.text].filter(Boolean).join('\n')),
                              },
                              {
                                id: `capture-del-${idea.id}`,
                                label: 'Remove note',
                                icon: 'trash',
                                danger: true,
                                onSelect: () => onCommand({ type: 'remove-idea', ideaId: idea.id }),
                              },
                            ],
                          },
                        ],
                      })
                    }}
                  >
                    <div className="capture-card-head">
                      <strong>{idea.title}</strong>
                      <span className="capture-kind-badge">{idea.kind}</span>
                    </div>
                    {idea.text ? <p>{idea.text}</p> : null}
                    {idea.mediaHash && mediaRef?.mime.startsWith('image/') ? (
                      <MediaThumb hash={idea.mediaHash} alt={idea.title} className="capture-thumb" />
                    ) : null}
                    <div className="capture-card-meta">
                      {linkedScene ? <span>{`Sc. ${linkedScene.number} · ${linkedScene.heading}`}</span> : null}
                      {linkedLocation ? <span>{linkedLocation.name}</span> : null}
                      {idea.tags.map((tag) => (
                        <span key={tag} className="capture-tag">
                          {tag}
                        </span>
                      ))}
                      <button
                        type="button"
                        onClick={() => onCommand({ type: 'remove-idea', ideaId: idea.id })}
                      >
                        Remove
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
