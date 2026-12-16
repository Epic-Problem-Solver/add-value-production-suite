import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { pipelineAssetsCsv, pipelineShotsCsv, savePipelineCsv } from '../export/pipeline-csv'
import {
  PIPELINE_ASSET_TYPE_LABELS,
  PIPELINE_DISCIPLINE_LABELS,
  PIPELINE_STATUS_LABELS,
  PIPELINE_STATUS_SHORT,
  SHOT_COMPLEXITY_LABELS,
  buildPipelineAssetsFromElements,
  buildPipelineShotsFromPrevis,
  buildPipelineShotsFromShotList,
  buildPipelineShotsFromStoryboard,
  computeAssetReuse,
  computePipelineMetrics,
  createDefaultPipeline,
  defaultAssetStages,
  defaultShotStages,
  formatDurationFrames,
  formatFeetFrames,
  framesToSeconds,
  newId,
  nextPipelineStatus,
  pipelineAssetTypes,
  pipelineDisciplines,
  pipelineStatuses,
  previsFramerates,
  shotComplexities,
  taskForStage,
  withUpdatedTask,
  type AnimationPipeline,
  type AssetPipelineEntry,
  type AtomicCommand,
  type Command,
  type Contact,
  type PipelineAssetType,
  type PipelineDiscipline,
  type PipelineShot,
  type PipelineStatus,
  type PrevisFramerate,
  type Project,
  type ShotComplexity,
} from '../model'
import { listContacts } from '../store/db'
import { InlineInput, InlineTextarea, SegmentedControl, StepperInput } from './controls'
import { copy, fill } from './copy'

type PipelineTab = 'shots' | 'assets' | 'quota'

export function Pipeline({
  project,
  onCommand,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
}) {
  const [tab, setTab] = useState<PipelineTab>('shots')
  const [contacts, setContacts] = useState<Contact[]>([])
  const [statusMsg, setStatusMsg] = useState('')

  // Shot creation form
  const [newCode, setNewCode] = useState('')
  const [newSeq, setNewSeq] = useState('SQ01')
  const [newTitle, setNewTitle] = useState('')
  const [newFrames, setNewFrames] = useState('72')
  const [newComplexity, setNewComplexity] = useState<ShotComplexity>('medium')
  const [newSceneId, setNewSceneId] = useState('')

  // Filters & selection
  const [seqFilter, setSeqFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<PipelineStatus | 'all'>('all')
  const [artistFilter, setArtistFilter] = useState('')
  const [shotQuery, setShotQuery] = useState('')
  const [selectedShotId, setSelectedShotId] = useState<string | null>(null)
  const [assetTypeFilter, setAssetTypeFilter] = useState<PipelineAssetType | 'all'>('all')
  const [syncBoardId, setSyncBoardId] = useState('')
  const [syncShotListId, setSyncShotListId] = useState('')
  const [syncPrevisId, setSyncPrevisId] = useState('')

  useEffect(() => {
    let cancel = false
    listContacts()
      .then((rows) => {
        if (!cancel) setContacts(rows)
      })
      .catch(() => {})
    return () => {
      cancel = true
    }
  }, [])

  const pipeline: AnimationPipeline = useMemo(() => {
    if (project?.pipeline) return project.pipeline
    const discipline: PipelineDiscipline =
      project?.workspace?.preset === 'stop-motion' ? 'stop-motion' : '3d'
    return createDefaultPipeline(discipline)
  }, [project])

  const metrics = useMemo(() => computePipelineMetrics(pipeline), [pipeline])
  const reuseMap = useMemo(
    () => (project ? computeAssetReuse(project, pipeline) : new Map()),
    [pipeline, project],
  )

  const elementById = useMemo(
    () => new Map((project?.elements ?? []).map((el) => [el.id, el])),
    [project?.elements],
  )
  const sceneById = useMemo(
    () => new Map((project?.scenes ?? []).map((scene) => [scene.id, scene])),
    [project?.scenes],
  )
  const contactById = useMemo(
    () => new Map(contacts.map((c) => [c.id, c])),
    [contacts],
  )

  const sequences = useMemo(() => {
    return [...new Set(pipeline.shots.map((shot) => shot.sequence))].sort()
  }, [pipeline.shots])

  const filteredShots = useMemo(() => {
    const needle = shotQuery.trim().toLowerCase()
    return pipeline.shots.filter((shot) => {
      if (seqFilter && shot.sequence !== seqFilter) return false
      if (statusFilter !== 'all') {
        const hasStatus = pipeline.shotStages.some(
          (stage) => taskForStage(shot.tasks, stage.id).status === statusFilter,
        )
        if (!hasStatus) return false
      }
      if (artistFilter) {
        const hasArtist = shot.tasks.some((task) => task.assigneeContactId === artistFilter)
        if (!hasArtist) return false
      }
      if (needle) {
        const match =
          shot.code.toLowerCase().includes(needle) ||
          shot.title.toLowerCase().includes(needle) ||
          shot.sequence.toLowerCase().includes(needle) ||
          shot.notes.toLowerCase().includes(needle)
        if (!match) return false
      }
      return true
    })
  }, [artistFilter, pipeline.shotStages, pipeline.shots, seqFilter, shotQuery, statusFilter])

  const filteredAssets = useMemo(() => {
    return pipeline.assets
      .filter((entry) => assetTypeFilter === 'all' || entry.assetType === assetTypeFilter)
      .slice()
      .sort((a, b) => {
        const ra = reuseMap.get(a.elementId)?.shotCount ?? 0
        const rb = reuseMap.get(b.elementId)?.shotCount ?? 0
        if (rb !== ra) return rb - ra
        const na = elementById.get(a.elementId)?.name ?? a.elementId
        const nb = elementById.get(b.elementId)?.name ?? b.elementId
        return na.localeCompare(nb)
      })
  }, [assetTypeFilter, elementById, pipeline.assets, reuseMap])

  const selectedShot = useMemo(
    () => pipeline.shots.find((shot) => shot.id === selectedShotId) ?? null,
    [pipeline.shots, selectedShotId],
  )

  if (!project) {
    return (
      <section className="pipeline-screen">
        <div className="guided-empty-card">
          <p>{copy.pipelineEmptyProject}</p>
          <a className="button-link primary" href="#/home">
            {copy.openProjectsHome}
          </a>
        </div>
      </section>
    )
  }

  const activeBoard =
    project.storyboards.find((b) => b.id === syncBoardId) ?? project.storyboards[0]
  const activeShotList =
    project.shotLists.find((l) => l.id === syncShotListId) ?? project.shotLists[0]
  const activePrevis =
    (project.previsSequences ?? []).find((s) => s.id === syncPrevisId) ?? project.previsSequences?.[0]
  const activeScenes = project.scenes.filter((scene) => !scene.omitted)
  const acceptedElements = project.elements.filter((el) => el.status === 'accepted')

  function addManualShot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const seq = newSeq.trim().toUpperCase() || 'SQ01'
    const fallbackCode = `${seq}_SH${String((pipeline.shots.length + 1) * 10).padStart(3, '0')}`
    const code = newCode.trim().toUpperCase() || fallbackCode
    const frames = Math.max(1, Math.round(Number(newFrames) || pipeline.fps * 3))
    const scene = newSceneId ? sceneById.get(newSceneId) : undefined
    const shot: PipelineShot = {
      id: newId(),
      code,
      sequence: seq,
      ...(newSceneId ? { sceneId: newSceneId } : {}),
      title: newTitle.trim() || code,
      frames,
      complexity: newComplexity,
      assetElementIds: scene ? [...scene.elementIds] : [],
      tasks: [],
      notes: '',
    }
    onCommand({ type: 'add-pipeline-shot', shot })
    setNewCode('')
    setNewTitle('')
    setSelectedShotId(shot.id)
    setStatusMsg(fill(copy.pipelineShotAddedStatus, { code: shot.code }))
  }

  function cycleShotStage(shot: PipelineShot, stageId: string) {
    const current = taskForStage(shot.tasks, stageId).status
    const next = nextPipelineStatus(current)
    const tasks = withUpdatedTask(shot.tasks, stageId, {
      status: next,
      updatedAt: new Date().toISOString().slice(0, 10),
    })
    onCommand({ type: 'update-pipeline-shot', shotId: shot.id, patch: { tasks } })
  }

  function setShotStageTask(
    shot: PipelineShot,
    stageId: string,
    patch: { status?: PipelineStatus; assigneeContactId?: string | undefined; notes?: string | undefined },
  ) {
    const tasks = withUpdatedTask(shot.tasks, stageId, {
      ...patch,
      updatedAt: new Date().toISOString().slice(0, 10),
    })
    onCommand({ type: 'update-pipeline-shot', shotId: shot.id, patch: { tasks } })
  }

  function toggleShotAsset(shot: PipelineShot, elementId: string) {
    const has = shot.assetElementIds.includes(elementId)
    const assetElementIds = has
      ? shot.assetElementIds.filter((id) => id !== elementId)
      : [...shot.assetElementIds, elementId]
    onCommand({ type: 'update-pipeline-shot', shotId: shot.id, patch: { assetElementIds } })
  }

  function cycleAssetStage(entry: AssetPipelineEntry, stageId: string) {
    const current = taskForStage(entry.tasks, stageId).status
    const next = nextPipelineStatus(current)
    const tasks = withUpdatedTask(entry.tasks, stageId, {
      status: next,
      updatedAt: new Date().toISOString().slice(0, 10),
    })
    onCommand({ type: 'upsert-pipeline-asset', asset: { ...entry, tasks } })
  }

  function updateAssetEntry(entry: AssetPipelineEntry, patch: Partial<AssetPipelineEntry>) {
    onCommand({ type: 'upsert-pipeline-asset', asset: { ...entry, ...patch } })
  }

  function syncFromStoryboard() {
    if (!activeBoard || !project) return
    const added = buildPipelineShotsFromStoryboard(activeBoard, pipeline, project.scenes)
    if (added.length === 0) {
      setStatusMsg(copy.pipelineSyncNothingNew)
      return
    }
    const commands: AtomicCommand[] = added.map((shot) => ({ type: 'add-pipeline-shot', shot }))
    onCommand({ type: 'batch', commands })
    setStatusMsg(fill(copy.pipelineSyncedShotsStatus, { n: String(added.length) }))
  }

  function syncFromShotList() {
    if (!activeShotList || !project) return
    const added = buildPipelineShotsFromShotList(activeShotList, pipeline, project.scenes)
    if (added.length === 0) {
      setStatusMsg(copy.pipelineSyncNothingNew)
      return
    }
    const commands: AtomicCommand[] = added.map((shot) => ({ type: 'add-pipeline-shot', shot }))
    onCommand({ type: 'batch', commands })
    setStatusMsg(fill(copy.pipelineSyncedShotsStatus, { n: String(added.length) }))
  }

  function syncFromPrevis() {
    if (!activePrevis || !project) return
    const added = buildPipelineShotsFromPrevis(activePrevis, pipeline, project.scenes)
    if (added.length === 0) {
      setStatusMsg(copy.pipelineSyncNothingNew)
      return
    }
    const commands: AtomicCommand[] = added.map((shot) => ({ type: 'add-pipeline-shot', shot }))
    onCommand({ type: 'batch', commands })
    setStatusMsg(fill(copy.pipelineSyncedShotsStatus, { n: String(added.length) }))
  }

  function importAssetsFromBreakdown() {
    if (!project) return
    const added = buildPipelineAssetsFromElements(project, pipeline)
    if (added.length === 0) {
      setStatusMsg(copy.pipelineSyncNothingNew)
      return
    }
    const commands: AtomicCommand[] = added.map((asset) => ({ type: 'upsert-pipeline-asset', asset }))
    onCommand({ type: 'batch', commands })
    setStatusMsg(fill(copy.pipelineImportedAssetsStatus, { n: String(added.length) }))
  }

  async function exportShotsCsv() {
    if (!project) return
    const csv = pipelineShotsCsv(project, pipeline, contacts)
    const saved = await savePipelineCsv(csv, project.title, 'shot-pipeline')
    if (saved === 'saved') setStatusMsg(copy.pipelineCsvSaved)
  }

  async function exportAssetsCsv() {
    if (!project) return
    const csv = pipelineAssetsCsv(project, pipeline)
    const saved = await savePipelineCsv(csv, project.title, 'asset-pipeline')
    if (saved === 'saved') setStatusMsg(copy.pipelineCsvSaved)
  }

  function applyDisciplineDefaults(discipline: PipelineDiscipline) {
    onCommand({
      type: 'set-pipeline-config',
      patch: {
        discipline,
        assetStages: defaultAssetStages(discipline),
        shotStages: defaultShotStages(discipline),
      },
    })
    setStatusMsg(
      fill(copy.pipelineDisciplineUpdatedStatus, { name: PIPELINE_DISCIPLINE_LABELS[discipline] }),
    )
  }

  return (
    <section className="pipeline-screen">
      <div className="pipeline-kpi-bar">
        <div className="pipeline-kpi-card">
          <span className="pipeline-kpi-label">{copy.pipelineKpiShots}</span>
          <strong className="pipeline-kpi-value">
            {metrics.completedShots} / {metrics.totalShots}
          </strong>
          <span className="pipeline-kpi-sub">{metrics.completionPct}% tasks approved</span>
        </div>
        <div className="pipeline-kpi-card">
          <span className="pipeline-kpi-label">{copy.pipelineKpiFootage}</span>
          <strong className="pipeline-kpi-value">{formatDurationFrames(metrics.totalFrames, pipeline.fps)}</strong>
          <span className="pipeline-kpi-sub">
            {formatFeetFrames(metrics.totalFrames)} ft · {pipeline.fps} fps
          </span>
        </div>
        <div className="pipeline-kpi-card">
          <span className="pipeline-kpi-label">{copy.pipelineKpiAssets}</span>
          <strong className="pipeline-kpi-value">
            {metrics.completedAssets} / {metrics.totalAssets}
          </strong>
          <span className="pipeline-kpi-sub">{PIPELINE_DISCIPLINE_LABELS[pipeline.discipline]}</span>
        </div>
        <div className="pipeline-kpi-card">
          <span className="pipeline-kpi-label">{copy.pipelineKpiBurndown}</span>
          <strong className="pipeline-kpi-value">
            {metrics.weightedWeeksRemaining > 0 ? `${metrics.weightedWeeksRemaining.toFixed(1)} wk` : '0 wk'}
          </strong>
          <span className="pipeline-kpi-sub">
            {metrics.projectedEndDate
              ? `Est. ${metrics.projectedEndDate}`
              : `${metrics.weeklyTeamCapacitySec.toFixed(1)}s/wk team`}
          </span>
        </div>
      </div>

      <div className="pipeline-tabbar" role="tablist" aria-label={copy.pipelineHeading}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'shots'}
          className={tab === 'shots' ? 'pipeline-tab active' : 'pipeline-tab'}
          onClick={() => setTab('shots')}
        >
          {copy.pipelineTabShots} ({pipeline.shots.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'assets'}
          className={tab === 'assets' ? 'pipeline-tab active' : 'pipeline-tab'}
          onClick={() => setTab('assets')}
        >
          {copy.pipelineTabAssets} ({pipeline.assets.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'quota'}
          className={tab === 'quota' ? 'pipeline-tab active' : 'pipeline-tab'}
          onClick={() => setTab('quota')}
        >
          {copy.pipelineTabQuota}
        </button>
      </div>

      {statusMsg ? (
        <p className="status-note" role="status" aria-live="polite">
          {statusMsg}
        </p>
      ) : null}

      {tab === 'shots' ? (
        <div className="pipeline-panel">
          <div className="pipeline-sync-bar ui-card">
            <div className="pipeline-sync-group">
              {project.storyboards.length > 0 ? (
                <div className="pipeline-sync-item">
                  {project.storyboards.length > 1 ? (
                    <select
                      className="ui-select-pill"
                      aria-label={copy.pipelineSelectStoryboard}
                      value={activeBoard?.id ?? ''}
                      onChange={(e) => setSyncBoardId(e.target.value)}
                    >
                      {project.storyboards.map((board) => (
                        <option key={board.id} value={board.id}>
                          {board.name}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  <button type="button" onClick={syncFromStoryboard}>
                    {copy.pipelineSyncStoryboard}
                  </button>
                </div>
              ) : null}
              {project.shotLists.length > 0 ? (
                <div className="pipeline-sync-item">
                  {project.shotLists.length > 1 ? (
                    <select
                      className="ui-select-pill"
                      aria-label={copy.pipelineSelectShotList}
                      value={activeShotList?.id ?? ''}
                      onChange={(e) => setSyncShotListId(e.target.value)}
                    >
                      {project.shotLists.map((list) => (
                        <option key={list.id} value={list.id}>
                          {list.name}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  <button type="button" onClick={syncFromShotList}>
                    {copy.pipelineSyncShotList}
                  </button>
                </div>
              ) : null}
              {(project.previsSequences?.length ?? 0) > 0 ? (
                <div className="pipeline-sync-item">
                  {(project.previsSequences?.length ?? 0) > 1 ? (
                    <select
                      className="ui-select-pill"
                      aria-label={copy.pipelineSelectPrevis}
                      value={activePrevis?.id ?? ''}
                      onChange={(e) => setSyncPrevisId(e.target.value)}
                    >
                      {(project.previsSequences ?? []).map((seq) => (
                        <option key={seq.id} value={seq.id}>
                          {seq.name}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  <button type="button" onClick={syncFromPrevis}>
                    {copy.pipelineSyncPrevis}
                  </button>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              disabled={pipeline.shots.length === 0}
              onClick={() => void exportShotsCsv()}
            >
              {copy.pipelineExportShotsCsv}
            </button>
          </div>

          <form className="pipeline-add-form ui-quick-add" onSubmit={addManualShot}>
            <label>
              <span className="ui-inline-label-muted">{copy.pipelineShotCode}</span>
              <input
                type="text"
                value={newCode}
                placeholder={`SQ01_SH${String((pipeline.shots.length + 1) * 10).padStart(3, '0')}`}
                onChange={(e) => setNewCode(e.target.value)}
              />
            </label>
            <label>
              <span className="ui-inline-label-muted">{copy.pipelineSequence}</span>
              <input
                type="text"
                value={newSeq}
                placeholder="SQ01"
                onChange={(e) => setNewSeq(e.target.value)}
              />
            </label>
            <label className="pipeline-grow">
              <span className="ui-inline-label-muted">{copy.pipelineShotTitle}</span>
              <input
                type="text"
                value={newTitle}
                placeholder={copy.pipelineShotTitlePlaceholder}
                onChange={(e) => setNewTitle(e.target.value)}
              />
            </label>
            <label>
              <span className="ui-inline-label-muted">{copy.pipelineFrames}</span>
              <input
                type="number"
                className="ui-cell-num"
                min={1}
                max={100000}
                value={newFrames}
                onChange={(e) => setNewFrames(e.target.value)}
              />
            </label>
            <label>
              <span className="ui-inline-label-muted">{copy.pipelineComplexity}</span>
              <select
                className="ui-select-pill"
                value={newComplexity}
                onChange={(e) => setNewComplexity(e.target.value as ShotComplexity)}
              >
                {shotComplexities.map((level) => (
                  <option key={level} value={level}>
                    {SHOT_COMPLEXITY_LABELS[level]}
                  </option>
                ))}
              </select>
            </label>
            {activeScenes.length > 0 ? (
              <label>
                <span className="ui-inline-label-muted">{copy.pipelineLinkedScene}</span>
                <select
                  className="ui-select-pill"
                  value={newSceneId}
                  onChange={(e) => setNewSceneId(e.target.value)}
                >
                  <option value="">{copy.pipelineNone}</option>
                  {activeScenes.map((scene) => (
                    <option key={scene.id} value={scene.id}>
                      Sc {scene.number} · {scene.set}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <button type="submit" className="primary">
              {copy.pipelineAddShot}
            </button>
          </form>

          {pipeline.shots.length > 0 ? (
            <div className="pipeline-filters">
              <label className="ui-search-pill">
                <span className="sr-only">{copy.pipelineSearchShots}</span>
                <input
                  type="search"
                  value={shotQuery}
                  placeholder={copy.pipelineSearchShots}
                  onChange={(e) => setShotQuery(e.target.value)}
                />
              </label>
              <div className="ui-chip-bar" role="group" aria-label={copy.pipelineStatus}>
                <button
                  type="button"
                  className="ui-chip-btn"
                  aria-pressed={statusFilter === 'all'}
                  onClick={() => setStatusFilter('all')}
                >
                  {copy.pipelineAll}
                </button>
                {pipelineStatuses.map((status) => (
                  <button
                    key={status}
                    type="button"
                    className="ui-chip-btn"
                    aria-pressed={statusFilter === status}
                    onClick={() => setStatusFilter((cur) => (cur === status ? 'all' : status))}
                  >
                    {PIPELINE_STATUS_LABELS[status]}
                  </button>
                ))}
              </div>
              {sequences.length > 1 ? (
                <label>
                  <span className="ui-inline-label-muted">{copy.pipelineSequence}</span>
                  <select
                    className="ui-select-pill"
                    value={seqFilter}
                    onChange={(e) => setSeqFilter(e.target.value)}
                  >
                    <option value="">{copy.pipelineAll}</option>
                    {sequences.map((seq) => (
                      <option key={seq} value={seq}>
                        {seq}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {contacts.length > 0 ? (
                <label>
                  <span className="ui-inline-label-muted">{copy.pipelineArtist}</span>
                  <select
                    className="ui-select-pill"
                    value={artistFilter}
                    onChange={(e) => setArtistFilter(e.target.value)}
                  >
                    <option value="">{copy.pipelineAll}</option>
                    {contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
          ) : null}

          {filteredShots.length === 0 ? (
            <div className="guided-empty-card">
              <p>{pipeline.shots.length === 0 ? copy.pipelineShotsEmpty : copy.pipelineShotsNoMatch}</p>
            </div>
          ) : (
            <div className="pipeline-table-wrap">
              <table className="pipeline-matrix-table">
                <thead>
                  <tr>
                    <th scope="col">{copy.pipelineShotCode}</th>
                    <th scope="col">{copy.pipelineFrames}</th>
                    <th scope="col">{copy.pipelineComplexity}</th>
                    {pipeline.shotStages.map((stage) => (
                      <th key={stage.id} scope="col" title={stage.name}>
                        {stage.shortLabel}
                      </th>
                    ))}
                    <th scope="col">{copy.pipelineActions}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredShots.map((shot) => {
                    const isSelected = selectedShot?.id === shot.id
                    return (
                      <tr key={shot.id} className={isSelected ? 'selected' : undefined}>
                        <td className="pipeline-shot-cell">
                          <button
                            type="button"
                            className="pipeline-shot-select-btn"
                            aria-expanded={isSelected}
                            onClick={() => setSelectedShotId(isSelected ? null : shot.id)}
                          >
                            <strong>{shot.code}</strong>
                            <span className="pipeline-shot-sub">
                              {shot.title || shot.sequence}
                              {shot.assetElementIds.length > 0
                                ? ` · ${shot.assetElementIds.length} asset${shot.assetElementIds.length === 1 ? '' : 's'}`
                                : ''}
                            </span>
                          </button>
                        </td>
                        <td className="pipeline-num-cell">
                          <span>{shot.frames}f</span>
                          <span className="pipeline-shot-sub">
                            {framesToSeconds(shot.frames, pipeline.fps).toFixed(1)}s · {formatFeetFrames(shot.frames)}
                          </span>
                        </td>
                        <td>
                          <span className={`pipeline-complexity-badge complexity-${shot.complexity}`}>
                            {SHOT_COMPLEXITY_LABELS[shot.complexity]}
                          </span>
                        </td>
                        {pipeline.shotStages.map((stage) => {
                          const task = taskForStage(shot.tasks, stage.id)
                          const assignee = task.assigneeContactId
                            ? contactById.get(task.assigneeContactId)?.name
                            : undefined
                          return (
                            <td key={stage.id} className="pipeline-stage-cell">
                              <button
                                type="button"
                                className={`pipeline-status-pill status-${task.status}`}
                                title={`${shot.code} · ${stage.name}: ${PIPELINE_STATUS_LABELS[task.status]}${assignee ? ` (${assignee})` : ''} — click to cycle`}
                                aria-label={`${shot.code} ${stage.name}: ${PIPELINE_STATUS_SHORT[task.status]} (${PIPELINE_STATUS_LABELS[task.status]})`}
                                onClick={() => cycleShotStage(shot, stage.id)}
                              >
                                {PIPELINE_STATUS_SHORT[task.status]}
                              </button>
                            </td>
                          )
                        })}
                        <td className="pipeline-action-cell">
                          <button
                            type="button"
                            className="btn-ghost"
                            onClick={() => setSelectedShotId(isSelected ? null : shot.id)}
                          >
                            {isSelected ? copy.close : copy.pipelineInspect}
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {selectedShot ? (
            <div className="pipeline-inspector ui-card" aria-label={copy.pipelineShotInspector}>
              <div className="pipeline-inspector-header">
                <div className="ui-row-flex">
                  <h3>{selectedShot.code}</h3>
                  <InlineInput
                    className="ui-inline-title"
                    ariaLabel={copy.pipelineShotTitle}
                    placeholder={copy.pipelineShotTitlePlaceholder}
                    value={selectedShot.title}
                    onCommit={(raw) => {
                      const next = raw.trim()
                      if (next !== selectedShot.title) {
                        onCommand({
                          type: 'update-pipeline-shot',
                          shotId: selectedShot.id,
                          patch: { title: next || selectedShot.code },
                        })
                      }
                    }}
                  />
                </div>
                <div className="pipeline-inspector-actions">
                  <button
                    type="button"
                    className="danger"
                    onClick={() => {
                      onCommand({ type: 'remove-pipeline-shot', shotId: selectedShot.id })
                      setSelectedShotId(null)
                    }}
                  >
                    {copy.pipelineDeleteShot}
                  </button>
                  <button type="button" onClick={() => setSelectedShotId(null)}>
                    {copy.close}
                  </button>
                </div>
              </div>

              <div className="pipeline-inspector-grid">
                <label>
                  <span className="ui-prop-label">{copy.pipelineShotCode}</span>
                  <InlineInput
                    value={selectedShot.code}
                    ariaLabel={copy.pipelineShotCode}
                    onCommit={(raw) => {
                      const next = raw.trim()
                      if (next && next !== selectedShot.code) {
                        onCommand({
                          type: 'update-pipeline-shot',
                          shotId: selectedShot.id,
                          patch: { code: next },
                        })
                      }
                    }}
                  />
                </label>
                <label>
                  <span className="ui-prop-label">{copy.pipelineSequence}</span>
                  <InlineInput
                    value={selectedShot.sequence}
                    ariaLabel={copy.pipelineSequence}
                    onCommit={(raw) => {
                      const next = raw.trim()
                      if (next && next !== selectedShot.sequence) {
                        onCommand({
                          type: 'update-pipeline-shot',
                          shotId: selectedShot.id,
                          patch: { sequence: next },
                        })
                      }
                    }}
                  />
                </label>
                <div className="ui-prop-item">
                  <span className="ui-prop-label">{copy.pipelineFrames}</span>
                  <StepperInput
                    value={selectedShot.frames}
                    min={1}
                    max={100000}
                    step={1}
                    unit="f"
                    ariaLabel={copy.pipelineFrames}
                    onChange={(val) =>
                      onCommand({
                        type: 'update-pipeline-shot',
                        shotId: selectedShot.id,
                        patch: { frames: Math.max(1, Math.round(val)) },
                      })
                    }
                  />
                </div>
                <div className="ui-prop-item">
                  <span className="ui-prop-label">{copy.pipelineComplexity}</span>
                  <SegmentedControl
                    size="sm"
                    ariaLabel={copy.pipelineComplexity}
                    value={selectedShot.complexity}
                    options={shotComplexities.map((level) => ({
                      value: level,
                      label: SHOT_COMPLEXITY_LABELS[level],
                    }))}
                    onChange={(complexity) =>
                      onCommand({
                        type: 'update-pipeline-shot',
                        shotId: selectedShot.id,
                        patch: { complexity },
                      })
                    }
                  />
                </div>
              </div>

              <label className="pipeline-notes-field">
                <span className="ui-prop-label">{copy.pipelineNotes}</span>
                <InlineTextarea
                  rows={2}
                  ariaLabel={copy.pipelineNotes}
                  placeholder={copy.pipelineNotes}
                  value={selectedShot.notes}
                  onCommit={(notes) =>
                    onCommand({
                      type: 'update-pipeline-shot',
                      shotId: selectedShot.id,
                      patch: { notes },
                    })
                  }
                />
              </label>

              <div className="pipeline-stage-editors">
                <h4>{copy.pipelineStageAssignments}</h4>
                <div className="pipeline-stage-editor-grid">
                  {pipeline.shotStages.map((stage) => {
                    const task = taskForStage(selectedShot.tasks, stage.id)
                    return (
                      <div key={stage.id} className="pipeline-stage-editor-card">
                        <div className="ui-row-between">
                          <strong>{stage.name}</strong>
                          <button
                            type="button"
                            className={`pipeline-status-pill status-${task.status}`}
                            title={`${stage.name}: ${PIPELINE_STATUS_LABELS[task.status]} — click to cycle`}
                            aria-label={`${stage.name} ${copy.pipelineStatus}: ${PIPELINE_STATUS_LABELS[task.status]}`}
                            onClick={() => cycleShotStage(selectedShot, stage.id)}
                          >
                            {PIPELINE_STATUS_LABELS[task.status]}
                          </button>
                        </div>
                        <select
                          className="ui-select-pill"
                          aria-label={`${stage.name} ${copy.pipelineArtist}`}
                          value={task.assigneeContactId ?? ''}
                          onChange={(e) =>
                            setShotStageTask(selectedShot, stage.id, {
                              assigneeContactId: e.target.value || undefined,
                            })
                          }
                        >
                          <option value="">{copy.pipelineUnassigned}</option>
                          {contacts.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )
                  })}
                </div>
              </div>

              {acceptedElements.length > 0 ? (
                <div className="pipeline-asset-picker">
                  <h4>{copy.pipelineLinkedAssets}</h4>
                  <div className="pipeline-asset-chips">
                    {acceptedElements.map((el) => {
                      const active = selectedShot.assetElementIds.includes(el.id)
                      return (
                        <button
                          key={el.id}
                          type="button"
                          className={active ? 'pipeline-asset-chip active' : 'pipeline-asset-chip'}
                          aria-pressed={active}
                          onClick={() => toggleShotAsset(selectedShot, el.id)}
                        >
                          {el.name}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === 'assets' ? (
        <div className="pipeline-panel">
          <div className="pipeline-sync-bar ui-card">
            <div className="pipeline-sync-group">
              <button type="button" className="primary" onClick={importAssetsFromBreakdown}>
                {copy.pipelineImportBreakdownAssets}
              </button>
              <SegmentedControl
                size="sm"
                ariaLabel={copy.pipelineAssetType}
                value={assetTypeFilter}
                options={[
                  { value: 'all' as const, label: copy.pipelineAll },
                  ...pipelineAssetTypes.map((kind) => ({
                    value: kind,
                    label: PIPELINE_ASSET_TYPE_LABELS[kind],
                  })),
                ]}
                onChange={setAssetTypeFilter}
              />
            </div>
            <button
              type="button"
              disabled={pipeline.assets.length === 0}
              onClick={() => void exportAssetsCsv()}
            >
              {copy.pipelineExportAssetsCsv}
            </button>
          </div>

          {filteredAssets.length === 0 ? (
            <div className="guided-empty-card">
              <p>{pipeline.assets.length === 0 ? copy.pipelineAssetsEmpty : copy.pipelineAssetsNoMatch}</p>
            </div>
          ) : (
            <div className="pipeline-table-wrap">
              <table className="pipeline-matrix-table">
                <thead>
                  <tr>
                    <th scope="col">{copy.pipelineAssetName}</th>
                    <th scope="col">{copy.pipelineAssetType}</th>
                    <th scope="col">{copy.pipelineReuse}</th>
                    {pipeline.assetStages.map((stage) => (
                      <th key={stage.id} scope="col" title={stage.name}>
                        {stage.shortLabel}
                      </th>
                    ))}
                    <th scope="col">{copy.pipelineActions}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAssets.map((entry) => {
                    const el = elementById.get(entry.elementId)
                    const reuse = reuseMap.get(entry.elementId)
                    return (
                      <tr key={entry.elementId}>
                        <td className="pipeline-shot-cell">
                          <strong>{el?.name ?? entry.elementId}</strong>
                          {entry.notes ? <span className="pipeline-shot-sub">{entry.notes}</span> : null}
                        </td>
                        <td>
                          <select
                            className="ui-select-pill"
                            aria-label={`${el?.name ?? entry.elementId} ${copy.pipelineAssetType}`}
                            value={entry.assetType}
                            onChange={(e) =>
                              updateAssetEntry(entry, { assetType: e.target.value as PipelineAssetType })
                            }
                          >
                            {pipelineAssetTypes.map((kind) => (
                              <option key={kind} value={kind}>
                                {PIPELINE_ASSET_TYPE_LABELS[kind]}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="pipeline-num-cell">
                          <strong>{reuse ? `${reuse.shotCount} shot${reuse.shotCount === 1 ? '' : 's'}` : '0 shots'}</strong>
                          {reuse ? (
                            <span className="pipeline-shot-sub">
                              {reuse.totalFrames}f · {reuse.totalSec.toFixed(1)}s
                            </span>
                          ) : null}
                        </td>
                        {pipeline.assetStages.map((stage) => {
                          const task = taskForStage(entry.tasks, stage.id)
                          return (
                            <td key={stage.id} className="pipeline-stage-cell">
                              <button
                                type="button"
                                className={`pipeline-status-pill status-${task.status}`}
                                title={`${el?.name ?? entry.elementId} · ${stage.name}: ${PIPELINE_STATUS_LABELS[task.status]} — click to cycle`}
                                aria-label={`${el?.name ?? entry.elementId} ${stage.name}: ${PIPELINE_STATUS_SHORT[task.status]} (${PIPELINE_STATUS_LABELS[task.status]})`}
                                onClick={() => cycleAssetStage(entry, stage.id)}
                              >
                                {PIPELINE_STATUS_SHORT[task.status]}
                              </button>
                            </td>
                          )
                        })}
                        <td className="pipeline-action-cell">
                          <button
                            type="button"
                            className="btn-ghost"
                            onClick={() =>
                              onCommand({ type: 'remove-pipeline-asset', elementId: entry.elementId })
                            }
                          >
                            {copy.pipelineRemove}
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {tab === 'quota' ? (
        <div className="pipeline-panel pipeline-quota-grid">
          <div className="ui-card pipeline-settings-card">
            <h3>{copy.pipelineSettingsHeading}</h3>
            <div className="pipeline-settings-form">
              <div className="ui-prop-item">
                <span className="ui-prop-label">{copy.pipelineDiscipline}</span>
                <SegmentedControl
                  ariaLabel={copy.pipelineDiscipline}
                  value={pipeline.discipline}
                  options={pipelineDisciplines.map((disc) => ({
                    value: disc,
                    label: PIPELINE_DISCIPLINE_LABELS[disc],
                  }))}
                  onChange={applyDisciplineDefaults}
                />
              </div>
              <div className="ui-prop-item">
                <span className="ui-prop-label">{copy.previsSeqFps}</span>
                <SegmentedControl
                  size="sm"
                  ariaLabel={copy.previsSeqFps}
                  value={String(pipeline.fps)}
                  options={previsFramerates.map((rate) => ({
                    value: String(rate),
                    label: `${rate} fps`,
                  }))}
                  onChange={(raw) =>
                    onCommand({
                      type: 'set-pipeline-config',
                      patch: { fps: Number(raw) as PrevisFramerate },
                    })
                  }
                />
              </div>
              <div className="ui-prop-item">
                <span className="ui-prop-label">{copy.pipelineQuotaPerArtist}</span>
                <StepperInput
                  value={pipeline.weeklyQuotaSecPerArtist}
                  min={0.5}
                  max={120}
                  step={0.5}
                  unit="sec/wk"
                  ariaLabel={copy.pipelineQuotaPerArtist}
                  onChange={(val) =>
                    onCommand({
                      type: 'set-pipeline-config',
                      patch: { weeklyQuotaSecPerArtist: val },
                    })
                  }
                />
              </div>
              <div className="ui-prop-item">
                <span className="ui-prop-label">{copy.pipelineArtistCount}</span>
                <StepperInput
                  value={pipeline.artistCount}
                  min={1}
                  max={500}
                  step={1}
                  ariaLabel={copy.pipelineArtistCount}
                  onChange={(val) =>
                    onCommand({
                      type: 'set-pipeline-config',
                      patch: { artistCount: Math.max(1, Math.round(val)) },
                    })
                  }
                />
              </div>
              <label>
                <span className="ui-prop-label">{copy.pipelineStartDate}</span>
                <input
                  type="date"
                  value={pipeline.startDate ?? ''}
                  onChange={(e) =>
                    onCommand({
                      type: 'set-pipeline-config',
                      patch: { startDate: e.target.value || null },
                    })
                  }
                />
              </label>
            </div>
            <div className="pipeline-burndown-summary">
              <p>
                <strong>{copy.pipelineTeamCapacity}:</strong> {metrics.weeklyTeamCapacitySec.toFixed(1)} sec / week
              </p>
              <p>
                <strong>{copy.pipelineRemainingFootage}:</strong> {formatDurationFrames(metrics.remainingFrames, pipeline.fps)} ({formatFeetFrames(metrics.remainingFrames)} ft)
              </p>
              <p>
                <strong>{copy.pipelineWeightedEstimate}:</strong> {metrics.weightedWeeksRemaining.toFixed(1)} weeks
                {metrics.projectedEndDate ? ` · Est. finish ${metrics.projectedEndDate}` : ''}
              </p>
            </div>
          </div>

          <div className="ui-card pipeline-progress-card">
            <h3>{copy.pipelineShotStageProgress}</h3>
            <ul className="pipeline-progress-list">
              {metrics.shotStageProgress.map((row) => (
                <li key={row.stage.id} className="pipeline-progress-row">
                  <div className="pipeline-progress-meta">
                    <strong>{row.stage.name}</strong>
                    <span>
                      {row.approved}/{row.activeTotal} approved ({row.pct}%)
                      {row.retake > 0 ? ` · ${row.retake} retake` : ''}
                      {row.review > 0 ? ` · ${row.review} review` : ''}
                    </span>
                  </div>
                  <div className="pipeline-progress-track" aria-hidden="true">
                    <div className="pipeline-progress-fill" style={{ width: `${row.pct}%` }} />
                  </div>
                </li>
              ))}
            </ul>

            <h3>{copy.pipelineAssetStageProgress}</h3>
            <ul className="pipeline-progress-list">
              {metrics.assetStageProgress.map((row) => (
                <li key={row.stage.id} className="pipeline-progress-row">
                  <div className="pipeline-progress-meta">
                    <strong>{row.stage.name}</strong>
                    <span>
                      {row.approved}/{row.activeTotal} approved ({row.pct}%)
                    </span>
                  </div>
                  <div className="pipeline-progress-track" aria-hidden="true">
                    <div className="pipeline-progress-fill" style={{ width: `${row.pct}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {metrics.artistWorkloads.length > 0 ? (
            <div className="ui-card pipeline-workload-card">
              <h3>{copy.pipelineArtistWorkloads}</h3>
              <table className="pipeline-matrix-table">
                <thead>
                  <tr>
                    <th scope="col">{copy.pipelineArtist}</th>
                    <th scope="col">{copy.pipelineKpiShots}</th>
                    <th scope="col">{copy.pipelineTasks}</th>
                    <th scope="col">{copy.pipelineRemainingFootage}</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.artistWorkloads.map((row) => (
                    <tr key={row.contactId}>
                      <td>{contactById.get(row.contactId)?.name ?? row.contactId}</td>
                      <td>{row.shotCount}</td>
                      <td>
                        {row.approvedTaskCount} / {row.activeTaskCount}
                      </td>
                      <td>{formatDurationFrames(row.remainingFrames, pipeline.fps)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
