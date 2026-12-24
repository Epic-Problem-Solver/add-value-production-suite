import { useMemo, useRef, useState, type ChangeEvent } from 'react'
import { newId, type Command, type Project } from '../../model'
import { saveGearSchedulePdf, totalInsuredValue } from '../../pdf/gear-schedule'
import { loadScriptFont } from '../../pdf/script'
import {
  buildStarterIndieGearKit,
  GEAR_CATEGORY_LABELS,
  GEAR_STATUS_LABELS,
  inferGearCategory,
  parseGearCsv,
  studioGearCategories,
  studioGearStatuses,
  type StudioGearCategory,
  type StudioGearItem,
  type StudioGearKit,
  type StudioGearStatus,
} from '../../studio'
import { InlineInput, SegmentedControl, StepperInput } from '../controls'
import { ConfirmActionButton } from '../studio-primitives'
import type { StudioStoreHandle } from '../studio-store'
import { InventoryPhoto } from './InventoryPhoto'

type StatusFilter = 'all' | StudioGearStatus

const STATUS_FILTER_OPTIONS = [
  { value: 'all' as const, label: 'All' },
  { value: 'ready' as const, label: 'Ready' },
  { value: 'out' as const, label: 'Out on Shoot' },
  { value: 'service' as const, label: 'Needs Service' },
]

function formatCurrency(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value)
}

function nextGearStatus(current: StudioGearStatus): StudioGearStatus {
  const index = studioGearStatuses.indexOf(current)
  return studioGearStatuses[(index + 1) % studioGearStatuses.length]!
}

function categoryToDepartment(cat: StudioGearCategory): string {
  switch (cat) {
    case 'camera':
    case 'lens':
    case 'monitoring':
    case 'media':
    case 'support':
      return 'Camera'
    case 'lighting':
      return 'Lighting'
    case 'grip':
      return 'Grip'
    case 'audio':
      return 'Sound'
    default:
      return 'Production'
  }
}

export function StudioGear({
  studio,
  projects,
  onProjectCommand,
}: {
  studio: StudioStoreHandle
  projects: readonly Project[]
  onProjectCommand: (projectId: string, command: Command) => Promise<unknown>
}) {
  const { workspace, dispatch } = studio
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [search, setSearch] = useState('')
  const [focusId, setFocusId] = useState<string | null>(null)
  const [targetProjectId, setTargetProjectId] = useState<string>(() => projects[0]?.id ?? '')
  const csvRef = useRef<HTMLInputElement>(null)

  const activeProjects = useMemo(() => projects.filter((p) => !p.archived), [projects])
  const effectiveProjectId =
    activeProjects.some((p) => p.id === targetProjectId) ? targetProjectId : (activeProjects[0]?.id ?? '')

  const insuredTotal = useMemo(() => totalInsuredValue(workspace.gearItems), [workspace.gearItems])
  const totalUnits = useMemo(
    () =>
      workspace.gearItems
        .filter((i) => i.status !== 'retired')
        .reduce((sum, i) => sum + Math.max(1, i.quantity), 0),
    [workspace.gearItems],
  )
  const serviceCount = useMemo(
    () => workspace.gearItems.filter((i) => i.status === 'service').length,
    [workspace.gearItems],
  )

  const query = search.trim().toLowerCase()
  const filteredItems = useMemo(() => {
    return workspace.gearItems.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false
      if (!query) return true
      return (
        item.name.toLowerCase().includes(query) ||
        item.serialNumber.toLowerCase().includes(query) ||
        GEAR_CATEGORY_LABELS[item.category].toLowerCase().includes(query) ||
        item.notes.toLowerCase().includes(query)
      )
    })
  }, [query, statusFilter, workspace.gearItems])

  function addBlankGear(kitId?: string) {
    const id = newId()
    const item: StudioGearItem = {
      id,
      name: '',
      category: 'camera',
      ...(kitId ? { kitId } : {}),
      serialNumber: '',
      replacementValue: 0,
      dayRate: 0,
      quantity: 1,
      status: 'ready',
      notes: '',
      maintenanceNotes: '',
    }
    setStatusFilter('all')
    setSearch('')
    dispatch({ type: 'add-gear-item', item }, 'Added gear item')
    setFocusId(id)
  }

  function addBlankKit() {
    const id = newId()
    const kit: StudioGearKit = {
      id,
      name: '',
      caseLabel: '',
      dayRate: 0,
      notes: '',
    }
    dispatch({ type: 'add-gear-kit', kit }, 'Created new kit')
    setFocusId(id)
  }

  function loadStarterKit() {
    const { kit, items } = buildStarterIndieGearKit()
    dispatch({ type: 'add-gear-items', items, kits: [kit] }, 'Loaded Starter Indie Camera Kit')
  }

  async function handleImportCsv(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const text = await file.text()
    const result = parseGearCsv(text, workspace.gearKits)
    if (result.items.length === 0) return
    dispatch(
      {
        type: 'add-gear-items',
        items: result.items,
        ...(result.newKits.length > 0 ? { kits: result.newKits } : {}),
      },
      `Imported ${result.items.length} gear items from CSV`,
    )
  }

  async function handleExportInsurancePdf(): Promise<boolean> {
    const fontBytes = await loadScriptFont()
    const result = await saveGearSchedulePdf(
      workspace.profile,
      workspace.gearKits,
      workspace.gearItems,
      fontBytes,
    )
    return result === 'saved'
  }

  async function sendItemsToProject(items: readonly StudioGearItem[], label: string): Promise<boolean> {
    const proj = activeProjects.find((p) => p.id === effectiveProjectId)
    if (!proj || items.length === 0) return false
    for (const item of items) {
      await onProjectCommand(proj.id, {
        type: 'add-gear-item',
        item: {
          id: newId(),
          name: item.name.trim() || 'Untitled Gear',
          department: categoryToDepartment(item.category),
          ownership: 'owned',
          vendor: workspace.profile.name.trim() || 'Studio Owned',
          quantity: Math.max(1, item.quantity),
          dayIds: [],
          packed: false,
          returned: false,
          notes: [item.serialNumber ? `S/N: ${item.serialNumber}` : '', item.notes]
            .filter(Boolean)
            .join(' · '),
        },
      })
    }
    studio.notifyQuiet(`Sent ${label} to ${proj.title}`, false)
    return true
  }

  const looseItems = filteredItems.filter(
    (item) => !item.kitId || !workspace.gearKits.some((k) => k.id === item.kitId),
  )

  return (
    <div className="studio-section-stack">
      <div className="studio-section-bar">
        <div>
          <h2 className="studio-section-heading">Gear Locker</h2>
          <p className="studio-section-sub">
            Click any item to edit inline, organize kits, and export a broker-ready insurance schedule.
          </p>
        </div>
        <div className="studio-bar-actions">
          <button type="button" className="primary studio-tactile-btn" onClick={() => addBlankGear()}>
            + Add Gear
          </button>
          <button type="button" className="studio-tactile-btn" onClick={addBlankKit}>
            + New Kit
          </button>
          <ConfirmActionButton
            label="Export Insurance PDF"
            confirmedLabel="PDF Saved"
            busyLabel="Building PDF…"
            disabled={workspace.gearItems.length === 0}
            onAction={handleExportInsurancePdf}
          />
        </div>
      </div>

      {/* Summary & Calm Filter Toolbar */}
      <div className="studio-toolbar-row">
        <div className="studio-metric-strip">
          <span className="meta-pill meta-pill-accent">
            Insured: {formatCurrency(insuredTotal)}
          </span>
          <span className="meta-pill">{totalUnits} units</span>
          {serviceCount > 0 ? (
            <span className="meta-pill studio-pill-warn">{serviceCount} needs service</span>
          ) : null}
        </div>
        <SegmentedControl<StatusFilter>
          value={statusFilter}
          options={STATUS_FILTER_OPTIONS}
          ariaLabel="Filter gear by status"
          size="sm"
          onChange={setStatusFilter}
        />
        <input
          type="search"
          className="studio-search-input"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter gear or serial #…"
          aria-label="Search gear"
        />
        {activeProjects.length > 0 ? (
          <label className="studio-target-select-wrap">
            <span className="studio-target-label">Pack to:</span>
            <select
              className="studio-target-select"
              value={effectiveProjectId}
              onChange={(e) => setTargetProjectId(e.target.value)}
            >
              {activeProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <input
          ref={csvRef}
          type="file"
          accept=".csv,text/csv"
          className="file-input"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => void handleImportCsv(e)}
        />
        <button type="button" className="studio-tactile-btn" onClick={() => csvRef.current?.click()}>
          Import CSV
        </button>
      </div>

      {workspace.gearItems.length === 0 && workspace.gearKits.length === 0 ? (
        <div className="guided-empty-card studio-empty-card">
          <p>Your Gear Locker is ready.</p>
          <p className="help">
            Click + Add Gear to start inline, import an existing CSV, or load a Starter Indie Camera Kit.
          </p>
          <div className="studio-empty-actions">
            <ConfirmActionButton
              label="Load Starter Indie Kit"
              confirmedLabel="Kit Ready"
              className="primary"
              onAction={loadStarterKit}
            />
            <ConfirmActionButton
              label="Explore Sample Studio"
              confirmedLabel="Loaded"
              onAction={async () => {
                await studio.loadSampleStudio()
              }}
            />
          </div>
        </div>
      ) : (
        <div className="studio-kit-stack">
          {/* Nested Kit Cards */}
          {workspace.gearKits.map((kit) => {
            const kitItems = filteredItems.filter((item) => item.kitId === kit.id)
            const kitValue = totalInsuredValue(workspace.gearItems.filter((i) => i.kitId === kit.id))
            return (
              <section
                key={kit.id}
                className="studio-kit-card"
                aria-label={`Kit ${kit.name || 'Untitled Kit'}`}
              >
                <header className="studio-kit-head">
                  <div className="studio-kit-title-group">
                    <InlineInput
                      value={kit.name}
                      autoFocus={focusId === kit.id}
                      onCommit={(name) => {
                        if (focusId === kit.id) setFocusId(null)
                        dispatch({ type: 'update-gear-kit', kitId: kit.id, patch: { name } })
                      }}
                      placeholder="Kit name (e.g. A-Cam Package)"
                      ariaLabel="Kit name"
                      className="studio-kit-name"
                    />
                    <InlineInput
                      value={kit.caseLabel}
                      onCommit={(caseLabel) =>
                        dispatch({ type: 'update-gear-kit', kitId: kit.id, patch: { caseLabel } })
                      }
                      placeholder="Case (e.g. Pelican 1510)"
                      ariaLabel="Kit case label"
                      className="studio-kit-case"
                    />
                  </div>
                  <div className="studio-kit-meta">
                    <span className="meta-pill">{formatCurrency(kitValue)}</span>
                    {activeProjects.length > 0 && kitItems.length > 0 ? (
                      <ConfirmActionButton
                        label="Pack Kit to Project"
                        confirmedLabel="Packed"
                        className="studio-mini-btn"
                        onAction={() => sendItemsToProject(kitItems, kit.name || 'Kit')}
                      />
                    ) : null}
                    <button
                      type="button"
                      className="studio-mini-btn studio-mini-danger"
                      onClick={() =>
                        dispatch(
                          { type: 'remove-gear-kit', kitId: kit.id },
                          `Ungrouped ${kit.name || 'kit'}`,
                        )
                      }
                    >
                      Ungroup
                    </button>
                  </div>
                </header>

                {kitItems.length > 0 ? (
                  <div className="studio-gear-list">
                    {kitItems.map((item) => (
                      <GearRow
                        key={item.id}
                        item={item}
                        autoFocus={focusId === item.id}
                        kits={workspace.gearKits}
                        onPatch={(patch) => {
                          if (focusId === item.id) setFocusId(null)
                          dispatch({ type: 'update-gear-item', itemId: item.id, patch })
                        }}
                        onRemove={() =>
                          dispatch(
                            { type: 'remove-gear-item', itemId: item.id },
                            `Removed ${item.name || 'item'}`,
                          )
                        }
                        canPack={activeProjects.length > 0}
                        onPack={() => sendItemsToProject([item], item.name || 'Item')}
                      />
                    ))}
                  </div>
                ) : null}

                <button
                  type="button"
                  className="studio-kit-add-row"
                  onClick={() => addBlankGear(kit.id)}
                >
                  + Add item to {kit.name.trim() || 'this kit'}
                </button>
              </section>
            )
          })}

          {/* Loose / Individual Gear */}
          {looseItems.length > 0 ? (
            <section className="studio-kit-card" aria-label="Individual gear">
              <header className="studio-kit-head">
                <div className="studio-kit-title-group">
                  <h3 className="studio-kit-static-title">Individual / Loose Gear</h3>
                </div>
                <div className="studio-kit-meta">
                  <span className="meta-pill">{formatCurrency(totalInsuredValue(looseItems))}</span>
                </div>
              </header>
              <div className="studio-gear-list">
                {looseItems.map((item) => (
                  <GearRow
                    key={item.id}
                    item={item}
                    autoFocus={focusId === item.id}
                    kits={workspace.gearKits}
                    onPatch={(patch) => {
                      if (focusId === item.id) setFocusId(null)
                      dispatch({ type: 'update-gear-item', itemId: item.id, patch })
                    }}
                    onRemove={() =>
                      dispatch(
                        { type: 'remove-gear-item', itemId: item.id },
                        `Removed ${item.name || 'item'}`,
                      )
                    }
                    canPack={activeProjects.length > 0}
                    onPack={() => sendItemsToProject([item], item.name || 'Item')}
                  />
                ))}
              </div>
              <button
                type="button"
                className="studio-kit-add-row"
                onClick={() => addBlankGear()}
              >
                + Add loose gear item
              </button>
            </section>
          ) : null}
        </div>
      )}
    </div>
  )
}

function GearRow({
  item,
  autoFocus,
  kits,
  onPatch,
  onRemove,
  canPack,
  onPack,
}: {
  item: StudioGearItem
  autoFocus?: boolean
  kits: readonly StudioGearKit[]
  onPatch: (patch: Partial<Omit<StudioGearItem, 'id'>>) => void
  onRemove: () => void
  canPack: boolean
  onPack: () => Promise<boolean>
}) {
  return (
    <div className="studio-gear-row">
      <div className="studio-gear-main">
        <InventoryPhoto
          hash={item.photoMediaId}
          alt={item.name}
          onChange={(photoMediaId) => onPatch({ photoMediaId })}
        />
        <button
          type="button"
          className={`studio-status-pill studio-status-${item.status}`}
          title="Click to cycle status"
          onClick={() => onPatch({ status: nextGearStatus(item.status) })}
        >
          <span className="studio-status-dot" aria-hidden="true" />
          {GEAR_STATUS_LABELS[item.status]}
        </button>
        <InlineInput
          value={item.name}
          autoFocus={autoFocus}
          onCommit={(name) => {
            const trimmed = name.trim()
            if (!trimmed) return
            const inferred = inferGearCategory(trimmed)
            onPatch({
              name: trimmed,
              ...(item.name === '' && inferred !== 'other' ? { category: inferred } : {}),
            })
          }}
          placeholder="Item name (e.g. Sony FX6, 24-70mm GM II)"
          ariaLabel="Gear name"
          className="studio-gear-name"
        />
        <select
          className="studio-inline-select"
          value={item.category}
          aria-label="Gear category"
          onChange={(e) => onPatch({ category: e.target.value as StudioGearCategory })}
        >
          {studioGearCategories.map((cat) => (
            <option key={cat} value={cat}>
              {GEAR_CATEGORY_LABELS[cat]}
            </option>
          ))}
        </select>
        {kits.length > 0 ? (
          <select
            className="studio-inline-select"
            value={item.kitId ?? ''}
            aria-label="Assigned kit"
            onChange={(e) => onPatch({ kitId: e.target.value || undefined })}
          >
            <option value="">Loose gear</option>
            {kits.map((kit) => (
              <option key={kit.id} value={kit.id}>
                {kit.name || 'Untitled Kit'}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      <div className="studio-gear-specs">
        <InlineInput
          value={item.serialNumber}
          onCommit={(serialNumber) => onPatch({ serialNumber })}
          placeholder="Serial #"
          ariaLabel="Serial number"
          className="studio-serial-input"
        />
        <div className="studio-money-cell">
          <span className="studio-money-label">Insured $</span>
          <InlineInput
            value={item.replacementValue ? String(item.replacementValue) : ''}
            onCommit={(raw) => onPatch({ replacementValue: Math.max(0, Number.parseFloat(raw) || 0) })}
            placeholder="0"
            type="number"
            inputMode="decimal"
            ariaLabel="Replacement value"
            className="studio-money-input"
          />
        </div>
        <div className="studio-money-cell">
          <span className="studio-money-label">Rate $</span>
          <InlineInput
            value={item.dayRate ? String(item.dayRate) : ''}
            onCommit={(raw) => onPatch({ dayRate: Math.max(0, Number.parseFloat(raw) || 0) })}
            placeholder="0"
            type="number"
            inputMode="decimal"
            ariaLabel="Day rate"
            className="studio-money-input"
          />
        </div>
        <StepperInput
          value={item.quantity}
          min={1}
          max={99}
          ariaLabel={`Quantity for ${item.name || 'gear item'}`}
          onChange={(quantity) => onPatch({ quantity })}
        />
        {canPack ? (
          <ConfirmActionButton
            label="+ Pack"
            confirmedLabel="Packed"
            className="studio-mini-btn"
            onAction={onPack}
          />
        ) : null}
        <button
          type="button"
          className="studio-mini-btn studio-mini-danger"
          aria-label={`Remove ${item.name || 'gear item'}`}
          onClick={onRemove}
        >
          ×
        </button>
      </div>
    </div>
  )
}
