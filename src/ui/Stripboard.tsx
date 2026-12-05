import { useEffect, useRef, useState, type FormEvent } from 'react'
import { newId, type Command, type Project, type Scene, type Strip } from '../model'
import { syncedStrips } from '../model/strips'
import { formatEighths, stripLabel, stripPaper } from '../schedule/paper'
import { copy, fill } from './copy'
import { moduleLabels } from './modules'

export function Stripboard({
  project,
  onCommand,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
}) {
  const schedule = project?.schedules.find((item) => item.id === project.activeScheduleId)
  const strips = schedule?.strips ?? []
  const [title, setTitle] = useState('')
  const [eighths, setEighths] = useState('8')
  const filled = useRef<string | null>(null)
  const count = Number(eighths)
  const ready = title.trim().length > 0 && Number.isInteger(count) && count >= 0
  const boneyard = strips.filter(
    (strip) => (strip.kind === 'scene' || strip.kind === 'manual') && strip.dayId === null,
  ).length

  useEffect(() => {
    if (!project || !schedule) return
    if (filled.current === schedule.id) return
    const live = project.scenes.some((scene) => !scene.omitted)
    const hasSceneStrip = schedule.strips.some((strip) => strip.kind === 'scene')
    if (!live || hasSceneStrip) return
    filled.current = schedule.id
    onCommand({
      type: 'set-strips',
      scheduleId: schedule.id,
      strips: syncedStrips(schedule.strips, project.scenes, newId),
    })
  }, [onCommand, project, schedule])

  function addManual(event: FormEvent) {
    event.preventDefault()
    if (!project || !schedule || !ready) return
    onCommand({
      type: 'set-strips',
      scheduleId: schedule.id,
      strips: [
        ...schedule.strips,
        {
          kind: 'manual',
          id: newId(),
          title: title.trim(),
          eighths: count,
          dayId: null,
          castIds: [],
        },
      ],
    })
    setTitle('')
  }

  return (
    <>
      {project && schedule ? (
        <form className="element-form" onSubmit={addManual}>
          <label>
            {copy.stripTitle}
            <input type="text" value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label>
            {copy.eighths}
            <input
              type="number"
              min={0}
              step={1}
              value={eighths}
              onChange={(event) => setEighths(event.target.value)}
            />
          </label>
          <button type="submit" disabled={!ready}>
            {copy.addStrip}
          </button>
        </form>
      ) : (
        <button type="button" disabled>
          {copy.addStrip}
        </button>
      )}
      {strips.length === 0 ? <p>{copy.stripsEmpty}</p> : null}
      {boneyard > 0 ? <h2>{fill(copy.boneyardCount, { n: String(boneyard) })}</h2> : null}
      {strips.length > 0 ? (
        <div role="listbox" aria-label={moduleLabels.stripboard} className="stripboard" tabIndex={0}>
          {strips.map((strip) => {
            if (strip.kind === 'scene') {
              const scene = project?.scenes.find((item) => item.id === strip.sceneId)
              if (!scene) return null
              return <SceneStrip key={strip.id} scene={scene} />
            }
            if (strip.kind === 'manual') return <ManualStrip key={strip.id} strip={strip} />
            return <PlainStrip key={strip.id} text={strip.kind === 'day' ? strip.label : strip.text} />
          })}
        </div>
      ) : null}
    </>
  )
}

function SceneStrip({ scene }: { scene: Scene }) {
  return (
    <div
      role="option"
      aria-roledescription="strip"
      aria-selected={false}
      tabIndex={-1}
      className="strip"
      data-paper={stripPaper(scene.intExt, scene.timeOfDay)}
    >
      <span className="strip-label">{stripLabel(scene.intExt, scene.timeOfDay)}</span>
      <span>{scene.number}</span>
      <span>{scene.heading}</span>
      <span className="strip-eighths">{formatEighths(scene.eighths)}</span>
    </div>
  )
}

function ManualStrip({ strip }: { strip: Extract<Strip, { kind: 'manual' }> }) {
  return (
    <div role="option" aria-roledescription="strip" aria-selected={false} tabIndex={-1} className="strip strip-plain">
      <span className="strip-label">{strip.title}</span>
      <span className="strip-eighths">{formatEighths(strip.eighths)}</span>
    </div>
  )
}

function PlainStrip({ text }: { text: string }) {
  return (
    <div role="option" aria-roledescription="strip" aria-selected={false} tabIndex={-1} className="strip strip-plain">
      <span>{text}</span>
    </div>
  )
}
