import { useMemo, useRef, useState, type ChangeEvent } from 'react'
import { newId, type Command, type Project } from '../../model'
import { saveGearSchedulePdf, totalInsuredValue } from '../../pdf/gear-schedule'
import { loadScriptFont } from '../../pdf/script'
import {
  buildStarterIndieGearKit,
  GEAR_CATEGORY_LABELS,
  GEAR_STATUS_LABELS,
  parseGearCsv,
  parseGearQuickInput,
  studioGearCategories,
  studioGearStatuses,
  type StudioGearCategory,
  type StudioGearItem,
  type StudioGearKit,
  type StudioGearStatus,
} from '../../studio'
import { InlineInput, SegmentedControl, StepperInput } from '../controls'
import { ConfirmActionButton, QuickCaptureBar } from '../studio-primitives'
import type { StudioStoreHandle } from '../studio-store'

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
  const [newKitName, setNewKitName] = useState('')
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

  function handleQuickAdd(raw: string): boolean {
    const parsed = parseGearQuickInput(raw)
    if (!parsed) return false
    let kitId: string | undefined
    let newKit: StudioGearKit | undefined
    if (parsed.kitName) {
      const existing = workspace.gearKits.find(
        (k) => k.name.toLowerCase() === parsed.kitName!.toLowerCase(),
      )
      if (existing) {
        kitId = existing.id
      } else {
        kitId = newId()
        newKit = {
          id: kitId,
          name: parsed.kitName,
          caseLabel: '',
          dayRate: 0,
          notes: '',
        }
      }
    }
    const item: StudioGearItem = {
      id: newId(),
      name: parsed.name,
      category: parsed.category,
      ...(kitId ? { kitId } : {}),
      serialNumber: parsed.serialNumber,
      replacementValue: parsed.replacementValue,
      dayRate: parsed.dayRate,
      quantity: parsed.quantity,
      status: 'ready',
      notes: '',
      maintenanceNotes: '',
    }
    if (newKit) {
      dispatch({ type: 'add-gear-items', items: [item], kits: [newKit] }, `Added ${item.name} to ${newKit.name}`)
    } else {
      dispatch({ type: 'add-gear-item', item }, `Added ${item.name}`)
    }
    return true
  }

  function addKit() {
    const name = newKitName.trim()
    if (!name) return
    const kit: StudioGearKit = {
      id: newId(),
      name,
      caseLabel: '',
      dayRate: 0,
      notes: '',
    }
    dispatch({ type: 'add-gear-kit', kit }, `Created kit ${name}`)
    setNewKitName('')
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
          name: item.name,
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
            Organize owned kits, track insured replacement value, and export a broker-ready equipment schedule in one click.
          </p>
        </div>
        <div className="studio-bar-actions">
          <div className="studio-metric-strip">
            <span className="meta-pill meta-pill-accent">
              Insured: {formatCurrency(insuredTotal)}
            </span>
            <span className="meta-pill">{totalUnits} units</span>
            {serviceCount > 0 ? (
              <span className="meta-pill studio-pill-warn">{serviceCount} needs service</span>
            ) : null}
          </div>
          <ConfirmActionButton
            label="Export Insurance PDF"
            confirmedLabel="PDF Saved"
            busyLabel="Building PDF…"
            className="primary"
            disabled={workspace.gearItems.length === 0}
            onAction={handleExportInsurancePdf}
          />
        </div>
      </div>

      {/* 1-Line Quick Add Bar */}
      <QuickCaptureBar
        placeholder="Quick add gear: Sony FX6 #SN042 $6000 $250/d @A-Cam"
        ariaLabel="Quick add gear item"
        submitLabel="Add Gear"
        hint="Use #serial, $value, $rate/d, xQty, @KitName — or tap a starter:"
        chips={[
          { label: '+ Camera Body', fillText: 'Sony FX6 #SN042 $6000 $250/d @A-Cam' },
          { label: '+ Key Light', fillText: 'Aputure 600d Pro #AP600 $1890 $120/d @Lighting' },
          { label: '+ Shotgun Mic', fillText: 'Sennheiser MKH 416 #MK416 $1000 $55/d @Audio' },
          ...(workspace.gearItems.length === 0
            ? [{ label: 'Load Starter Indie Kit', onClick: loadStarterKit }]
            : []),
        ]}
        onSubmit={handleQuickAdd}
      />

      {/* Filter + Kit Creation + CSV Strip */}
      <div className="studio-toolbar-row">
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
          placeholder="Search gear or serial #…"
          aria-label="Search gear"
        />
        <div className="studio-inline-create">
          <input
            type="text"
            className="studio-mini-input"
            value={newKitName}
            onChange={(e) => setNewKitName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                addKit()
              }
            }}
            placeholder="New Kit / Case…"
            aria-label="New kit name"
          />
          <button
            type="button"
            className="studio-tactile-btn"
            disabled={newKitName.trim().length === 0}
            onClick={addKit}
          >
            + Kit
          </button>
        </div>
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
            Type your first camera above, import a spreadsheet CSV, or drop in a ready-made Starter Indie Camera Kit.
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
          {/* Nested Kit Groups */}
          {workspace.gearKits.map((kit) => {
            const kitItems = filteredItems.filter((item) => item.kitId === kit.id)
            const kitValue = totalInsuredValue(workspace.gearItems.filter((i) => i.kitId === kit.id))
            return (
              <section key={kit.id} className="studio-kit-card" aria-label={`Kit ${kit.name}`}>
                <header className="studio-kit-head">
                  <div className="studio-kit-title-group">
                    <InlineInput
                      value={kit.name}
                      onCommit={(name) =>
                        dispatch({ type: 'update-gear-kit', kitId: kit.id, patch: { name } })
                      }
                      ariaLabel="Kit name"
                      className="studio-kit-name"
                    />
                    <InlineInput
                      value={kit.caseLabel}
                      onCommit={(caseLabel) =>
                        dispatch({ type: 'update-gear-kit', kitId: kit.id, patch: { caseLabel } })
                      }
                      placeholder="Case label (e.g. Pelican 1510)"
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
                        onAction={() => sendItemsToProject(kitItems, kit.name)}
                      />
                    ) : null}
                    <button
                      type="button"
                      className="studio-mini-btn studio-mini-danger"
                      onClick={() =>
                        dispatch({ type: 'remove-gear-kit', kitId: kit.id }, `Ungrouped kit ${kit.name}`)
                      }
                    >
                      Ungroup
                    </button>
                  </div>
                </header>

                {kitItems.length === 0 ? (
                  <p className="studio-kit-empty">
                    No matching items in this kit. Add one above with <code>@{kit.name}</code>.
                  </p>
                ) : (
                  <div className="studio-gear-list">
                    {kitItems.map((item) => (
                      <GearRow
                        key={item.id}
                        item={item}
                        kits={workspace.gearKits}
                        onPatch={(patch) =>
                          dispatch({ type: 'update-gear-item', itemId: item.id, patch })
                        }
                        onRemove={() =>
                          dispatch({ type: 'remove-gear-item', itemId: item.id }, `Removed ${item.name}`)
                        }
                        canPack={activeProjects.length > 0}
                        onPack={() => sendItemsToProject([item], item.name)}
                      />
                    ))}
                  </div>
                )}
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
                    kits={workspace.gearKits}
                    onPatch={(patch) =>
                      dispatch({ type: 'update-gear-item', itemId: item.id, patch })
                    }
                    onRemove={() =>
                      dispatch({ type: 'remove-gear-item', itemId: item.id }, `Removed ${item.name}`)
                    }
                    canPack={activeProjects.length > 0}
                    onPack={() => sendItemsToProject([item], item.name)}
                  />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}
    </div>
  )
}

function GearRow({
  item,
  kits,
  onPatch,
  onRemove,
  canPack,
  onPack,
}: {
  item: StudioGearItem
  kits: readonly StudioGearKit[]
  onPatch: (patch: Partial<Omit<StudioGearItem, 'id'>>) => void
  onRemove: () => void
  canPack: boolean
  onPack: () => Promise<boolean>
}) {
  return (
    <div className="studio-gear-row">
      <div className="studio-gear-main">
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
          onCommit={(name) => {
            if (name.trim()) onPatch({ name: name.trim() })
          }}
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
                {kit.name}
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
          ariaLabel={`Quantity for ${item.name}`}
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
          aria-label={`Remove ${item.name}`}
          onClick={onRemove}
        >
          ×
        </button>
      </div>
    </div>
  )
}
