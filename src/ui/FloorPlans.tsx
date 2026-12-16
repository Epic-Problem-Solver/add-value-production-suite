import {
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  floorPlanItemKinds,
  newId,
  shotLenses,
  type Command,
  type FloorPlan,
  type FloorPlanItem,
  type FloorPlanItemKind,
  type Project,
} from '../model'
import { floorPlanPdf } from '../pdf/floorplan'
import { loadScriptFont } from '../pdf/script'
import { saveVisualPdf } from '../pdf/visual'
import {
  cameraWedgePoints,
  clampToPlan,
  createFloorPlanItem,
  DEFAULT_FLOOR_PLAN_HEIGHT,
  DEFAULT_FLOOR_PLAN_WIDTH,
  floorPlanToSvg,
  lensToFovDeg,
  normalizeAngle,
  saveFloorPlanSvg,
  segmentEndpoints,
} from '../visual/floorplan'
import { copy } from './copy'
import { contributeContextMenu } from './context-menu'
import { InlineInput, StepperInput } from './controls'
import { setExporting as markExporting } from './update'

const QUICK_LENSES = ['18mm', '24mm', '35mm', '50mm', '85mm', '135mm'] as const

function kindLabel(kind: FloorPlanItemKind): string {
  switch (kind) {
    case 'wall':
      return copy.floorPlanKindWall
    case 'door':
      return copy.floorPlanKindDoor
    case 'actor':
      return copy.floorPlanKindActor
    case 'camera':
      return copy.floorPlanKindCamera
    case 'light':
      return copy.floorPlanKindLight
    case 'prop':
      return copy.floorPlanKindProp
    case 'arrow':
      return copy.floorPlanKindArrow
  }
}

export function FloorPlans({
  project,
  onCommand,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
}) {
  const planNameId = useId()
  const [planName, setPlanName] = useState('')
  const [planSceneId, setPlanSceneId] = useState('')
  const [activeId, setActiveId] = useState('')
  const [tool, setTool] = useState<FloorPlanItemKind>('camera')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [dragState, setDragState] = useState<{ itemId: string; x: number; y: number } | null>(null)
  const [status, setStatus] = useState('')
  const [holding, setHolding] = useState(false)
  const busy = useRef(false)
  const svgRef = useRef<SVGSVGElement>(null)
  const dragOriginRef = useRef<{ itemId: string; offsetX: number; offsetY: number; moved: boolean } | null>(null)

  const plans = useMemo(() => project?.floorPlans ?? [], [project?.floorPlans])
  const active: FloorPlan | undefined = plans.find((plan) => plan.id === activeId) ?? plans[0]
  const scenes = useMemo(() => (project?.scenes ?? []).filter((scene) => !scene.omitted), [project?.scenes])

  const selectedItem = useMemo(
    () => active?.items.find((item) => item.id === selectedId) ?? null,
    [active, selectedId],
  )

  if (!project) {
    return (
      <section className="visual-screen">
        <div className="guided-empty-card">
          <p>{copy.floorPlansEmpty}</p>
          <a className="button-link primary" href="#/home">
            {copy.openProjectsHome}
          </a>
        </div>
      </section>
    )
  }

  function createPlan() {
    const trimmed = planName.trim() || `Floor plan ${plans.length + 1}`
    const id = newId()
    const floorPlan: FloorPlan = {
      id,
      name: trimmed,
      notes: '',
      width: DEFAULT_FLOOR_PLAN_WIDTH,
      height: DEFAULT_FLOOR_PLAN_HEIGHT,
      items: [],
    }
    if (planSceneId) floorPlan.sceneId = planSceneId
    onCommand({ type: 'add-floor-plan', floorPlan })
    setActiveId(id)
    setSelectedId(null)
    setPlanName('')
    setPlanSceneId('')
  }

  function updateItems(nextItems: FloorPlanItem[]) {
    if (!active) return
    onCommand({ type: 'update-floor-plan', floorPlanId: active.id, patch: { items: nextItems } })
  }

  function patchItem(itemId: string, updater: (item: FloorPlanItem) => FloorPlanItem) {
    if (!active) return
    updateItems(active.items.map((item) => (item.id === itemId ? updater(item) : item)))
  }

  function addItemAt(kind: FloorPlanItemKind, rawX: number, rawY: number) {
    if (!active) return
    const pos = clampToPlan(rawX, rawY, active.width, active.height)
    const countOfKind = active.items.filter((item) => item.kind === kind).length
    const created = createFloorPlanItem(kind, countOfKind, pos.x, pos.y, newId())
    updateItems([...active.items, created])
    setSelectedId(created.id)
  }

  function addItemCenter() {
    if (!active) return
    const offset = (active.items.length % 5) * 28 - 56
    addItemAt(tool, active.width / 2 + offset, active.height / 2 + offset / 2)
  }

  function clientToPlan(clientX: number, clientY: number): { x: number; y: number } {
    const svg = svgRef.current
    if (!svg || !active) return { x: 0, y: 0 }
    const rect = svg.getBoundingClientRect()
    const scaleX = rect.width > 0 ? active.width / rect.width : 1
    const scaleY = rect.height > 0 ? active.height / rect.height : 1
    return clampToPlan((clientX - rect.left) * scaleX, (clientY - rect.top) * scaleY, active.width, active.height)
  }

  function onCanvasClick(event: ReactMouseEvent<SVGSVGElement>) {
    if (event.target !== event.currentTarget && !(event.target instanceof SVGRectElement && event.target.dataset.canvasBg === 'true')) {
      return
    }
    const pos = clientToPlan(event.clientX, event.clientY)
    addItemAt(tool, pos.x, pos.y)
  }

  function onItemPointerDown(item: FloorPlanItem, event: ReactPointerEvent<SVGGElement>) {
    event.stopPropagation()
    setSelectedId(item.id)
    event.currentTarget.setPointerCapture(event.pointerId)
    const pt = clientToPlan(event.clientX, event.clientY)
    dragOriginRef.current = {
      itemId: item.id,
      offsetX: pt.x - item.x,
      offsetY: pt.y - item.y,
      moved: false,
    }
    setDragState({ itemId: item.id, x: item.x, y: item.y })
  }

  function onItemPointerMove(event: ReactPointerEvent<SVGGElement>) {
    const origin = dragOriginRef.current
    if (!origin || !active) return
    const pt = clientToPlan(event.clientX, event.clientY)
    const clamped = clampToPlan(pt.x - origin.offsetX, pt.y - origin.offsetY, active.width, active.height)
    origin.moved = true
    setDragState({ itemId: origin.itemId, x: clamped.x, y: clamped.y })
  }

  function onItemPointerUp() {
    const origin = dragOriginRef.current
    const currentDrag = dragState
    dragOriginRef.current = null
    setDragState(null)
    if (!origin || !origin.moved || !currentDrag) return
    patchItem(origin.itemId, (item) => ({ ...item, x: currentDrag.x, y: currentDrag.y }))
  }

  function onItemKeyDown(item: FloorPlanItem, event: ReactKeyboardEvent<SVGGElement>) {
    if (!active) return
    const step = event.shiftKey ? 25 : 10
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      const pos = clampToPlan(item.x - step, item.y, active.width, active.height)
      patchItem(item.id, (cur) => ({ ...cur, x: pos.x, y: pos.y }))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      const pos = clampToPlan(item.x + step, item.y, active.width, active.height)
      patchItem(item.id, (cur) => ({ ...cur, x: pos.x, y: pos.y }))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      const pos = clampToPlan(item.x, item.y - step, active.width, active.height)
      patchItem(item.id, (cur) => ({ ...cur, x: pos.x, y: pos.y }))
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      const pos = clampToPlan(item.x, item.y + step, active.width, active.height)
      patchItem(item.id, (cur) => ({ ...cur, x: pos.x, y: pos.y }))
    } else if (event.key === '[') {
      event.preventDefault()
      patchItem(item.id, (cur) => ({ ...cur, rotation: normalizeAngle(cur.rotation - 15) }))
    } else if (event.key === ']') {
      event.preventDefault()
      patchItem(item.id, (cur) => ({ ...cur, rotation: normalizeAngle(cur.rotation + 15) }))
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      updateItems(active.items.filter((entry) => entry.id !== item.id))
      setSelectedId(null)
    }
  }

  async function exportPdf() {
    if (!project || !active || busy.current) return
    busy.current = true
    setHolding(true)
    setStatus('')
    markExporting(true)
    const timer = window.setTimeout(() => setStatus(copy.buildingPdf), 1000)
    try {
      const bytes = await floorPlanPdf(project, active, await loadScriptFont())
      const saved = await saveVisualPdf(bytes, project.title, `floor plan ${active.name}`)
      if (saved === 'saved') setStatus(copy.floorPlanSaved)
    } catch {
      setStatus(copy.pdfFailed)
    } finally {
      window.clearTimeout(timer)
      busy.current = false
      setHolding(false)
      markExporting(false)
      setStatus((current) => (current === copy.buildingPdf ? '' : current))
    }
  }

  async function exportSvg() {
    if (!project || !active || busy.current) return
    busy.current = true
    setHolding(true)
    setStatus('')
    markExporting(true)
    try {
      const scene = active.sceneId ? scenes.find((item) => item.id === active.sceneId) : undefined
      const heading = [project.title, active.name, scene ? `Sc ${scene.number}` : ''].filter(Boolean).join(' — ')
      const svg = floorPlanToSvg(active, heading)
      const saved = await saveFloorPlanSvg(svg, project.title, active.name)
      if (saved === 'saved') setStatus(copy.floorPlanSaved)
    } finally {
      busy.current = false
      setHolding(false)
      markExporting(false)
    }
  }

  const gridLinesX: number[] = []
  const gridLinesY: number[] = []
  if (active) {
    for (let x = 50; x < active.width; x += 50) gridLinesX.push(x)
    for (let y = 50; y < active.height; y += 50) gridLinesY.push(y)
  }

  return (
    <section className="visual-screen">
      <form
        className={plans.length === 0 ? 'element-form ui-card visual-create-card' : 'ui-quick-add'}
        onSubmit={(event) => {
          event.preventDefault()
          createPlan()
        }}
      >
        <label htmlFor={planNameId} className={plans.length === 0 ? undefined : 'sr-only'}>
          {copy.floorPlanName}
        </label>
        <input
          id={planNameId}
          type="text"
          value={planName}
          placeholder={copy.floorPlanPlaceholder}
          onChange={(event) => setPlanName(event.target.value)}
        />
        {scenes.length > 0 ? (
          <label>
            <span className={plans.length === 0 ? 'ui-inline-label-muted' : 'sr-only'}>{copy.shotScene}</span>
            <select
              className="ui-select-pill"
              value={planSceneId}
              onChange={(event) => setPlanSceneId(event.target.value)}
            >
              <option value="">{copy.noScene}</option>
              {scenes.map((scene) => (
                <option key={scene.id} value={scene.id}>
                  {`${scene.number} ${scene.heading}`}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button type="submit" className="primary">
          {copy.addFloorPlan}
        </button>
      </form>

      {plans.length === 0 ? <p>{copy.floorPlansEmpty}</p> : null}

      {active ? (
        <>
          <div className="element-form ui-row-flex">
            <label>
              <span className="ui-inline-label-muted">{copy.selectFloorPlan}</span>
              <select
                className="ui-select-pill"
                value={active.id}
                onChange={(event) => {
                  setActiveId(event.target.value)
                  setSelectedId(null)
                }}
              >
                {plans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name}
                  </option>
                ))}
              </select>
            </label>
            {scenes.length > 0 ? (
              <label>
                <span className="ui-inline-label-muted">{copy.shotScene}</span>
                <select
                  className="ui-select-pill"
                  aria-label={`${copy.shotScene} (${active.name})`}
                  value={active.sceneId ?? ''}
                  onChange={(event) =>
                    onCommand({
                      type: 'update-floor-plan',
                      floorPlanId: active.id,
                      patch: { sceneId: event.target.value || null },
                    })
                  }
                >
                  <option value="">{copy.noScene}</option>
                  {scenes.map((scene) => (
                    <option key={scene.id} value={scene.id}>
                      {`${scene.number} ${scene.heading}`}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <InlineInput
              key={active.id}
              ariaLabel={copy.floorPlanNotes}
              placeholder={copy.floorPlanNotes}
              value={active.notes}
              onCommit={(next) => {
                onCommand({
                  type: 'update-floor-plan',
                  floorPlanId: active.id,
                  patch: { notes: next },
                })
              }}
            />
            <button type="button" disabled={holding} onClick={() => void exportPdf()}>
              {copy.exportFloorPlanPdf}
            </button>
            <button type="button" disabled={holding} onClick={() => void exportSvg()}>
              {copy.exportFloorPlanSvg}
            </button>
            <button
              type="button"
              className="btn-danger"
              onClick={() => {
                onCommand({ type: 'remove-floor-plan', floorPlanId: active.id })
                setActiveId('')
                setSelectedId(null)
              }}
            >
              {copy.deleteFloorPlan}
            </button>
          </div>

          <p role="status">{status}</p>

          <div className="floorplan-toolbar" role="toolbar" aria-label={copy.floorPlanAddTool}>
            <div className="strip-toggle-group">
              {floorPlanItemKinds.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={tool === kind}
                  onClick={() => setTool(kind)}
                >
                  {kindLabel(kind)}
                </button>
              ))}
            </div>
            <button type="button" className="primary" onClick={addItemCenter}>
              {copy.floorPlanAddCenter}
            </button>
          </div>

          <div className="floorplan-workspace">
            <div className="floorplan-canvas-wrap">
              <svg
                ref={svgRef}
                className="floorplan-svg"
                viewBox={`0 0 ${active.width} ${active.height}`}
                role="group"
                aria-label={copy.floorPlanCanvasLabel}
                onClick={onCanvasClick}
                onContextMenu={(event) => {
                  const pt = clientToPlan(event.clientX, event.clientY)
                  contributeContextMenu(event, {
                    contextLabel: active.name,
                    contextDetail: 'Floor plan',
                    phase: 'visualize',
                    groups: [
                      {
                        id: 'floorplan-place-here',
                        label: 'Place at cursor',
                        items: [
                          {
                            id: 'fp-place-camera',
                            label: `Add ${copy.floorPlanKindCamera} here`,
                            icon: 'camera',
                            onSelect: () => addItemAt('camera', pt.x, pt.y),
                          },
                          {
                            id: 'fp-place-actor',
                            label: `Add ${copy.floorPlanKindActor} here`,
                            icon: 'add',
                            onSelect: () => addItemAt('actor', pt.x, pt.y),
                          },
                          {
                            id: 'fp-place-light',
                            label: `Add ${copy.floorPlanKindLight} here`,
                            icon: 'sun',
                            onSelect: () => addItemAt('light', pt.x, pt.y),
                          },
                          {
                            id: 'fp-place-more',
                            label: 'More markers here',
                            icon: 'grid',
                            submenu: (['wall', 'door', 'prop', 'arrow'] as const).map((kind) => ({
                              id: `fp-place-${kind}`,
                              label: `Add ${kindLabel(kind)}`,
                              onSelect: () => addItemAt(kind, pt.x, pt.y),
                            })),
                          },
                        ],
                      },
                      {
                        id: 'floorplan-export',
                        label: 'Export',
                        items: [
                          {
                            id: 'fp-export-pdf',
                            label: copy.exportFloorPlanPdf,
                            icon: 'export',
                            disabled: holding,
                            onSelect: () => void exportPdf(),
                          },
                          {
                            id: 'fp-export-svg',
                            label: copy.exportFloorPlanSvg,
                            icon: 'export',
                            disabled: holding,
                            onSelect: () => void exportSvg(),
                          },
                        ],
                      },
                    ],
                  })
                }}
              >
                <rect
                  x={0}
                  y={0}
                  width={active.width}
                  height={active.height}
                  className="floorplan-bg"
                  data-canvas-bg="true"
                />
                {gridLinesX.map((gx) => (
                  <line key={`gx-${gx}`} x1={gx} y1={0} x2={gx} y2={active.height} className="floorplan-grid-line" />
                ))}
                {gridLinesY.map((gy) => (
                  <line key={`gy-${gy}`} x1={0} y1={gy} x2={active.width} y2={gy} className="floorplan-grid-line" />
                ))}

                {active.items.map((item) => {
                  const posX = dragState?.itemId === item.id ? dragState.x : item.x
                  const posY = dragState?.itemId === item.id ? dragState.y : item.y
                  const displayItem: FloorPlanItem = { ...item, x: posX, y: posY }
                  const isSelected = selectedId === item.id
                  return (
                    <g
                      key={item.id}
                      className="floorplan-item"
                      data-kind={item.kind}
                      data-selected={isSelected ? 'true' : 'false'}
                      tabIndex={0}
                      role="button"
                      aria-label={`${kindLabel(item.kind)}: ${item.label}`}
                      onClick={(event) => {
                        event.stopPropagation()
                        setSelectedId(item.id)
                      }}
                      onPointerDown={(event) => onItemPointerDown(item, event)}
                      onPointerMove={onItemPointerMove}
                      onPointerUp={onItemPointerUp}
                      onPointerCancel={onItemPointerUp}
                      onKeyDown={(event) => onItemKeyDown(item, event)}
                      onContextMenu={(event) => {
                        setSelectedId(item.id)
                        contributeContextMenu(event, {
                          contextLabel: item.label || kindLabel(item.kind),
                          contextDetail: kindLabel(item.kind),
                          phase: 'visualize',
                          groups: [
                            {
                              id: `fp-item-${item.id}`,
                              items: [
                                {
                                  id: `fp-rot-cw-${item.id}`,
                                  label: 'Rotate +45°',
                                  icon: 'rotate-cw',
                                  onSelect: () =>
                                    patchItem(item.id, (cur) => ({
                                      ...cur,
                                      rotation: normalizeAngle(cur.rotation + 45),
                                    })),
                                },
                                {
                                  id: `fp-rot-ccw-${item.id}`,
                                  label: 'Rotate −45°',
                                  icon: 'rotate-ccw',
                                  onSelect: () =>
                                    patchItem(item.id, (cur) => ({
                                      ...cur,
                                      rotation: normalizeAngle(cur.rotation - 45),
                                    })),
                                },
                                {
                                  id: `fp-dup-${item.id}`,
                                  label: 'Duplicate marker',
                                  icon: 'duplicate',
                                  onSelect: () => {
                                    const pos = clampToPlan(item.x + 24, item.y + 24, active.width, active.height)
                                    const cloned: FloorPlanItem = { ...item, id: newId(), x: pos.x, y: pos.y }
                                    updateItems([...active.items, cloned])
                                    setSelectedId(cloned.id)
                                  },
                                },
                                {
                                  id: `fp-del-${item.id}`,
                                  label: 'Delete marker',
                                  icon: 'trash',
                                  danger: true,
                                  onSelect: () => {
                                    updateItems(active.items.filter((entry) => entry.id !== item.id))
                                    setSelectedId(null)
                                  },
                                },
                              ],
                            },
                          ],
                        })
                      }}
                    >
                      <FloorPlanItemGraphic item={displayItem} />
                    </g>
                  )
                })}
              </svg>
            </div>

            <aside className="floorplan-inspector" aria-label={copy.floorPlanInspector}>
              <h2>{copy.floorPlanInspector}</h2>
              {selectedItem ? (
                <div className="floorplan-inspector-fields">
                  <span className="project-group-badge">{kindLabel(selectedItem.kind)}</span>
                  <div className="ui-prop-item">
                    <span className="ui-prop-label">{copy.floorPlanItemLabel}</span>
                    <InlineInput
                      key={selectedItem.id}
                      className="ui-inline-title"
                      ariaLabel={copy.floorPlanItemLabel}
                      placeholder={copy.floorPlanItemLabel}
                      value={selectedItem.label}
                      onCommit={(next) =>
                        patchItem(selectedItem.id, (cur) => ({ ...cur, label: next }))
                      }
                    />
                  </div>
                  <div className="floorplan-rotate-row">
                    <div className="ui-prop-item">
                      <span className="ui-prop-label">{copy.floorPlanItemRotation}</span>
                      <FloorPlanStepper
                        value={Math.round(selectedItem.rotation)}
                        min={-360}
                        max={720}
                        step={5}
                        unit="°"
                        ariaLabel={copy.floorPlanItemRotation}
                        decreaseLabel="Step angle counter-clockwise"
                        increaseLabel="Step angle clockwise"
                        onChange={(next) =>
                          patchItem(selectedItem.id, (cur) => ({ ...cur, rotation: normalizeAngle(next) }))
                        }
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        patchItem(selectedItem.id, (cur) => ({ ...cur, rotation: normalizeAngle(cur.rotation - 15) }))
                      }
                    >
                      {copy.floorPlanRotateLeft}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        patchItem(selectedItem.id, (cur) => ({ ...cur, rotation: normalizeAngle(cur.rotation + 15) }))
                      }
                    >
                      {copy.floorPlanRotateRight}
                    </button>
                  </div>
                  <div className="floorplan-coord-row">
                    <div className="ui-prop-item">
                      <span className="ui-prop-label">{copy.floorPlanItemX}</span>
                      <StepperInput
                        value={Math.round(selectedItem.x)}
                        min={0}
                        max={active.width}
                        step={10}
                        ariaLabel={copy.floorPlanItemX}
                        onChange={(next) => {
                          const pos = clampToPlan(next, selectedItem.y, active.width, active.height)
                          patchItem(selectedItem.id, (cur) => ({ ...cur, x: pos.x }))
                        }}
                      />
                    </div>
                    <div className="ui-prop-item">
                      <span className="ui-prop-label">{copy.floorPlanItemY}</span>
                      <StepperInput
                        value={Math.round(selectedItem.y)}
                        min={0}
                        max={active.height}
                        step={10}
                        ariaLabel={copy.floorPlanItemY}
                        onChange={(next) => {
                          const pos = clampToPlan(selectedItem.x, next, active.width, active.height)
                          patchItem(selectedItem.id, (cur) => ({ ...cur, y: pos.y }))
                        }}
                      />
                    </div>
                  </div>
                  {selectedItem.kind === 'camera' ? (
                    <>
                      <div className="ui-prop-item">
                        <div className="ui-row-between">
                          <span className="ui-prop-label">{copy.floorPlanItemLens}</span>
                          <select
                            className="ui-select-pill"
                            aria-label={copy.floorPlanItemLens}
                            value={selectedItem.lens ?? '35mm'}
                            onChange={(event) => {
                              const lens = event.target.value
                              patchItem(selectedItem.id, (cur) => ({
                                ...cur,
                                lens,
                                fovDeg: lensToFovDeg(lens),
                              }))
                            }}
                          >
                            {shotLenses.map((lens) => (
                              <option key={lens} value={lens}>
                                {lens}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="ui-chip-bar" role="group" aria-label="Focal length presets">
                          {QUICK_LENSES.map((lens) => (
                            <button
                              key={lens}
                              type="button"
                              className="ui-chip-btn"
                              aria-pressed={(selectedItem.lens ?? '35mm') === lens}
                              onClick={() =>
                                patchItem(selectedItem.id, (cur) => ({
                                  ...cur,
                                  lens,
                                  fovDeg: lensToFovDeg(lens),
                                }))
                              }
                            >
                              {lens}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="ui-prop-item">
                        <span className="ui-prop-label">{copy.floorPlanItemFov}</span>
                        <FloorPlanStepper
                          value={Math.round(selectedItem.fovDeg ?? 54)}
                          min={5}
                          max={160}
                          step={1}
                          unit="°"
                          ariaLabel={copy.floorPlanItemFov}
                          decreaseLabel="Narrow field of view"
                          increaseLabel="Widen field of view"
                          onChange={(next) =>
                            patchItem(selectedItem.id, (cur) => ({ ...cur, fovDeg: next }))
                          }
                        />
                      </div>
                    </>
                  ) : null}
                  {selectedItem.kind === 'wall' || selectedItem.kind === 'door' || selectedItem.kind === 'arrow' ? (
                    <div className="ui-prop-item">
                      <span className="ui-prop-label">{copy.floorPlanItemLength}</span>
                      <StepperInput
                        value={Math.round(selectedItem.length ?? 100)}
                        min={20}
                        max={600}
                        step={10}
                        ariaLabel={copy.floorPlanItemLength}
                        onChange={(next) =>
                          patchItem(selectedItem.id, (cur) => ({ ...cur, length: next }))
                        }
                      />
                    </div>
                  ) : null}
                  <button
                    type="button"
                    className="btn-danger"
                    onClick={() => {
                      updateItems(active.items.filter((entry) => entry.id !== selectedItem.id))
                      setSelectedId(null)
                    }}
                  >
                    {copy.floorPlanDeleteItem}
                  </button>
                </div>
              ) : (
                <p className="help">{copy.floorPlanNoSelection}</p>
              )}

              {active.items.length > 0 ? (
                <div className="floorplan-list-wrap">
                  <h3>{copy.floorPlanItemsList}</h3>
                  <ul className="floorplan-item-list">
                    {active.items.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          aria-pressed={selectedId === item.id}
                          onClick={() => setSelectedId(item.id)}
                        >
                          {`${kindLabel(item.kind)} — ${item.label}${item.lens ? ` (${item.lens})` : ''}`}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </aside>
          </div>
        </>
      ) : null}
    </section>
  )
}

function FloorPlanStepper({
  value,
  onChange,
  min,
  max,
  step = 1,
  unit,
  ariaLabel,
  decreaseLabel,
  increaseLabel,
}: {
  value: number
  onChange: (next: number) => void
  min?: number
  max?: number
  step?: number
  unit?: string
  ariaLabel: string
  decreaseLabel: string
  increaseLabel: string
}) {
  const [text, setText] = useState(String(value))
  const [prev, setPrev] = useState(value)
  if (value !== prev) {
    setPrev(value)
    setText(String(value))
  }

  function clamp(next: number): number {
    let clamped = next
    if (min !== undefined) clamped = Math.max(min, clamped)
    if (max !== undefined) clamped = Math.min(max, clamped)
    return Math.round(clamped * 1000) / 1000
  }

  function stepBy(delta: number) {
    const next = clamp(value + delta)
    setText(String(next))
    if (next !== value) onChange(next)
  }

  function commitText(raw: string) {
    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) {
      setText(String(value))
      return
    }
    const next = clamp(parsed)
    setText(String(next))
    if (next !== value) onChange(next)
  }

  return (
    <div className="ui-stepper">
      <button
        type="button"
        className="ui-stepper-btn"
        aria-label={decreaseLabel}
        disabled={min !== undefined && value <= min}
        onClick={() => stepBy(-step)}
      >
        −
      </button>
      <input
        type="number"
        className="ui-stepper-input"
        value={text}
        min={min}
        max={max}
        step={step}
        aria-label={ariaLabel}
        onChange={(event) => {
          const raw = event.target.value
          setText(raw)
          const parsed = Number(raw)
          if (raw.trim() !== '' && Number.isFinite(parsed)) {
            const clamped = clamp(parsed)
            if (clamped !== value) onChange(clamped)
          }
        }}
        onBlur={() => commitText(text)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commitText(text)
            event.currentTarget.blur()
          }
        }}
      />
      {unit ? <span className="ui-stepper-unit">{unit}</span> : null}
      <button
        type="button"
        className="ui-stepper-btn"
        aria-label={increaseLabel}
        disabled={max !== undefined && value >= max}
        onClick={() => stepBy(step)}
      >
        +
      </button>
    </div>
  )
}

function FloorPlanItemGraphic({ item }: { item: FloorPlanItem }) {
  if (item.kind === 'wall') {
    const { start, end } = segmentEndpoints(item.x, item.y, item.rotation, item.length ?? 140)
    return (
      <>
        <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} className="fp-wall" />
        <text x={item.x} y={item.y - 12} textAnchor="middle" className="fp-label">
          {item.label}
        </text>
      </>
    )
  }
  if (item.kind === 'door') {
    const { start, end } = segmentEndpoints(item.x, item.y, item.rotation, item.length ?? 64)
    return (
      <>
        <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} className="fp-door" />
        <circle cx={start.x} cy={start.y} r={3.5} className="fp-solid" />
        <text x={item.x} y={item.y - 12} textAnchor="middle" className="fp-label">
          {item.label}
        </text>
      </>
    )
  }
  if (item.kind === 'camera') {
    const wedge = cameraWedgePoints(item, 130)
    return (
      <>
        <polygon
          points={`${wedge.origin.x},${wedge.origin.y} ${wedge.left.x},${wedge.left.y} ${wedge.right.x},${wedge.right.y}`}
          className="fp-fov"
        />
        <g transform={`translate(${item.x}, ${item.y}) rotate(${item.rotation})`}>
          <rect x={-12} y={-8} width={20} height={16} className="fp-camera" />
          <polygon points="8,-5 16,-9 16,9 8,5" className="fp-camera" />
        </g>
        <text x={item.x} y={item.y + 24} textAnchor="middle" className="fp-label">
          {item.lens ? `${item.label} (${item.lens})` : item.label}
        </text>
      </>
    )
  }
  if (item.kind === 'light') {
    return (
      <>
        <g transform={`translate(${item.x}, ${item.y}) rotate(${item.rotation})`}>
          <circle cx={0} cy={0} r={10} className="fp-light" />
          <line x1={12} y1={-6} x2={24} y2={-10} className="fp-stroke" />
          <line x1={13} y1={0} x2={26} y2={0} className="fp-stroke" />
          <line x1={12} y1={6} x2={24} y2={10} className="fp-stroke" />
        </g>
        <text x={item.x} y={item.y + 24} textAnchor="middle" className="fp-label">
          {item.label}
        </text>
      </>
    )
  }
  if (item.kind === 'actor') {
    return (
      <>
        <g transform={`translate(${item.x}, ${item.y}) rotate(${item.rotation})`}>
          <circle cx={0} cy={0} r={12} className="fp-actor" />
          <polygon points="10,-5 19,0 10,5" className="fp-solid" />
        </g>
        <text x={item.x} y={item.y + 26} textAnchor="middle" className="fp-label">
          {item.label}
        </text>
      </>
    )
  }
  if (item.kind === 'arrow') {
    const half = (item.length ?? 90) / 2
    return (
      <>
        <g transform={`translate(${item.x}, ${item.y}) rotate(${item.rotation})`}>
          <line x1={-half} y1={0} x2={half - 6} y2={0} className="fp-arrow" />
          <polygon points={`${half},0 ${half - 12},-6 ${half - 12},6`} className="fp-solid" />
        </g>
        <text x={item.x} y={item.y - 12} textAnchor="middle" className="fp-label">
          {item.label}
        </text>
      </>
    )
  }
  // prop
  return (
    <>
      <g transform={`translate(${item.x}, ${item.y}) rotate(${item.rotation})`}>
        <rect x={-12} y={-12} width={24} height={24} className="fp-prop" />
      </g>
      <text x={item.x} y={item.y + 24} textAnchor="middle" className="fp-label">
        {item.label}
      </text>
    </>
  )
}
