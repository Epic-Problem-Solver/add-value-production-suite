import { useMemo, useState } from 'react'
import { newId } from '../../model'
import {
  buildStarterCostumeRack,
  buildStarterPropBin,
  buildStarterStopMotionKit,
  COSTUME_CATEGORY_LABELS,
  INVENTORY_STATUS_LABELS,
  PROP_CATEGORY_LABELS,
  STOP_MOTION_CATEGORY_LABELS,
  studioCostumeCategories,
  studioGearStatuses,
  studioPropCategories,
  studioStopMotionCategories,
  type StudioCostumeCategory,
  type StudioCostumeItem,
  type StudioGearStatus,
  type StudioInventoryGroup,
  type StudioPropCategory,
  type StudioPropItem,
  type StudioStopMotionCategory,
  type StudioStopMotionItem,
} from '../../studio'
import { InlineInput, SegmentedControl, StepperInput } from '../controls'
import { ConfirmActionButton } from '../studio-primitives'
import type { StudioStoreHandle } from '../studio-store'
import { InventoryPhoto } from './InventoryPhoto'

type InventoryKind = 'props' | 'costumes' | 'stop-motion'
type StatusFilter = 'all' | StudioGearStatus
type InventoryItem = StudioPropItem | StudioCostumeItem | StudioStopMotionItem

const STATUS_FILTER_OPTIONS = [
  { value: 'all' as const, label: 'All' },
  { value: 'ready' as const, label: 'Ready' },
  { value: 'out' as const, label: 'Out on Shoot' },
  { value: 'service' as const, label: 'Needs Repair' },
]

function formatCurrency(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value)
}

function nextStatus(current: StudioGearStatus): StudioGearStatus {
  const index = studioGearStatuses.indexOf(current)
  return studioGearStatuses[(index + 1) % studioGearStatuses.length]!
}

function totalInsuredValue(
  items: readonly { status: StudioGearStatus; replacementValue: number; quantity: number }[],
): number {
  return items
    .filter((item) => item.status !== 'retired')
    .reduce((sum, item) => sum + Math.max(0, item.replacementValue) * Math.max(1, item.quantity), 0)
}

const KIND_COPY = {
  props: {
    heading: 'Props Inventory',
    subtitle: 'Click any item to edit inline, group bins, and attach a photo of each prop.',
    addItem: '+ Add Prop',
    addGroup: '+ New Bin',
    searchPlaceholder: 'Filter props…',
    searchLabel: 'Search props',
    emptyTitle: 'Your Props Inventory is ready.',
    emptyHelp: 'Click + Add Prop to start inline, or load a Starter Hero Props Bin.',
    starterLabel: 'Load Starter Prop Bin',
    starterReady: 'Bin Ready',
    looseTitle: 'Individual / Loose Props',
    addLoose: '+ Add loose prop',
    groupNamePlaceholder: 'Bin name (e.g. Hero Props)',
    groupLocationPlaceholder: 'Shelf (e.g. Art Dept A)',
    groupNameAria: 'Prop bin name',
    groupLocationAria: 'Prop bin location',
    groupNoun: 'Bin',
    untitledGroup: 'Untitled Bin',
    thisGroup: 'this bin',
    ungroup: 'Ungroup',
    itemNamePlaceholder: 'Item name (e.g. Antique Pocket Watch)',
    itemNameAria: 'Prop name',
    categoryAria: 'Prop category',
    groupAria: 'Assigned bin',
    looseOption: 'Loose props',
    addedMessage: 'Added prop',
    groupCreatedMessage: 'Created new prop bin',
    starterMessage: 'Loaded Starter Hero Props Bin',
    removeNoun: 'prop',
    removeAria: (name: string) => `Remove ${name || 'prop'}`,
    quantityAria: (name: string) => `Quantity for ${name || 'prop'}`,
  },
  costumes: {
    heading: 'Costume Inventory',
    subtitle: 'Click any look to edit inline, group racks, and attach a photo of each costume.',
    addItem: '+ Add Costume',
    addGroup: '+ New Rack',
    searchPlaceholder: 'Filter costumes or characters…',
    searchLabel: 'Search costumes',
    emptyTitle: 'Your Costume Inventory is ready.',
    emptyHelp: 'Click + Add Costume to start inline, or load a Starter Principal Looks Rack.',
    starterLabel: 'Load Starter Costume Rack',
    starterReady: 'Rack Ready',
    looseTitle: 'Individual / Loose Costumes',
    addLoose: '+ Add loose costume',
    groupNamePlaceholder: 'Rack name (e.g. Principal Looks)',
    groupLocationPlaceholder: 'Bay (e.g. Wardrobe 1)',
    groupNameAria: 'Costume rack name',
    groupLocationAria: 'Costume rack location',
    groupNoun: 'Rack',
    untitledGroup: 'Untitled Rack',
    thisGroup: 'this rack',
    ungroup: 'Ungroup',
    itemNamePlaceholder: 'Look name (e.g. Detective Wool Overcoat)',
    itemNameAria: 'Costume name',
    categoryAria: 'Costume category',
    groupAria: 'Assigned rack',
    looseOption: 'Loose costumes',
    addedMessage: 'Added costume',
    groupCreatedMessage: 'Created new costume rack',
    starterMessage: 'Loaded Starter Principal Looks Rack',
    removeNoun: 'costume',
    removeAria: (name: string) => `Remove ${name || 'costume'}`,
    quantityAria: (name: string) => `Quantity for ${name || 'costume'}`,
  },
  'stop-motion': {
    heading: 'Stop Motion Inventory',
    subtitle:
      'Track puppets, mouth presets, replacement faces, set pieces, and anything else unique to stop motion.',
    addItem: '+ Add Item',
    addGroup: '+ New Case',
    searchPlaceholder: 'Filter characters, mouths, or set pieces…',
    searchLabel: 'Search stop motion inventory',
    emptyTitle: 'Your Stop Motion Inventory is ready.',
    emptyHelp: 'Click + Add Item to start inline, or load a Starter Lead Puppet Case.',
    starterLabel: 'Load Starter Puppet Case',
    starterReady: 'Case Ready',
    looseTitle: 'Individual / Loose Stop Motion Items',
    addLoose: '+ Add loose stop motion item',
    groupNamePlaceholder: 'Case name (e.g. Lead Puppet Case)',
    groupLocationPlaceholder: 'Shelf (e.g. Animation Stage 1)',
    groupNameAria: 'Stop motion case name',
    groupLocationAria: 'Stop motion case location',
    groupNoun: 'Case',
    untitledGroup: 'Untitled Case',
    thisGroup: 'this case',
    ungroup: 'Ungroup',
    itemNamePlaceholder: 'Item name (e.g. Moss Mouth Kit — Dialogue)',
    itemNameAria: 'Stop motion item name',
    categoryAria: 'Stop motion category',
    groupAria: 'Assigned case',
    looseOption: 'Loose items',
    addedMessage: 'Added stop motion item',
    groupCreatedMessage: 'Created new stop motion case',
    starterMessage: 'Loaded Starter Lead Puppet Case',
    removeNoun: 'stop motion item',
    removeAria: (name: string) => `Remove ${name || 'stop motion item'}`,
    quantityAria: (name: string) => `Quantity for ${name || 'stop motion item'}`,
  },
} as const

export function StudioProps({ studio }: { studio: StudioStoreHandle }) {
  return <StudioInventory studio={studio} kind="props" />
}

export function StudioCostumes({ studio }: { studio: StudioStoreHandle }) {
  return <StudioInventory studio={studio} kind="costumes" />
}

export function StudioStopMotion({ studio }: { studio: StudioStoreHandle }) {
  return <StudioInventory studio={studio} kind="stop-motion" />
}

function groupsFor(kind: InventoryKind, workspace: StudioStoreHandle['workspace']): StudioInventoryGroup[] {
  if (kind === 'props') return workspace.propGroups
  if (kind === 'costumes') return workspace.costumeGroups
  return workspace.stopMotionGroups
}

function itemsFor(kind: InventoryKind, workspace: StudioStoreHandle['workspace']): InventoryItem[] {
  if (kind === 'props') return workspace.propItems
  if (kind === 'costumes') return workspace.costumeItems
  return workspace.stopMotionItems
}

function StudioInventory({ studio, kind }: { studio: StudioStoreHandle; kind: InventoryKind }) {
  const { workspace, dispatch } = studio
  const copy = KIND_COPY[kind]
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [search, setSearch] = useState('')
  const [focusId, setFocusId] = useState<string | null>(null)

  const groups = groupsFor(kind, workspace)
  const items = itemsFor(kind, workspace)

  const insuredTotal = useMemo(() => totalInsuredValue(items), [items])
  const totalUnits = useMemo(
    () => items.filter((item) => item.status !== 'retired').reduce((sum, item) => sum + Math.max(1, item.quantity), 0),
    [items],
  )
  const repairCount = useMemo(() => items.filter((item) => item.status === 'service').length, [items])

  const query = search.trim().toLowerCase()
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false
      if (!query) return true
      let categoryLabel = ''
      let extra = ''
      if (kind === 'props') {
        const prop = item as StudioPropItem
        categoryLabel = PROP_CATEGORY_LABELS[prop.category]
        extra = prop.storage
      } else if (kind === 'costumes') {
        const costume = item as StudioCostumeItem
        categoryLabel = COSTUME_CATEGORY_LABELS[costume.category]
        extra = `${costume.character} ${costume.size}`
      } else {
        const stopMotion = item as StudioStopMotionItem
        categoryLabel = STOP_MOTION_CATEGORY_LABELS[stopMotion.category]
        extra = `${stopMotion.character} ${stopMotion.scale} ${stopMotion.replacementSet} ${stopMotion.storage}`
      }
      return (
        item.name.toLowerCase().includes(query) ||
        categoryLabel.toLowerCase().includes(query) ||
        extra.toLowerCase().includes(query) ||
        item.notes.toLowerCase().includes(query)
      )
    })
  }, [items, kind, query, statusFilter])

  function addBlankItem(groupId?: string) {
    const id = newId()
    setStatusFilter('all')
    setSearch('')
    if (kind === 'props') {
      const item: StudioPropItem = {
        id,
        name: '',
        category: 'hero',
        ...(groupId ? { groupId } : {}),
        storage: '',
        replacementValue: 0,
        dayRate: 0,
        quantity: 1,
        status: 'ready',
        notes: '',
      }
      dispatch({ type: 'add-prop-item', item }, copy.addedMessage)
    } else if (kind === 'costumes') {
      const item: StudioCostumeItem = {
        id,
        name: '',
        category: 'principal',
        ...(groupId ? { groupId } : {}),
        character: '',
        size: '',
        replacementValue: 0,
        dayRate: 0,
        quantity: 1,
        status: 'ready',
        notes: '',
      }
      dispatch({ type: 'add-costume-item', item }, copy.addedMessage)
    } else {
      const item: StudioStopMotionItem = {
        id,
        name: '',
        category: 'character',
        ...(groupId ? { groupId } : {}),
        character: '',
        scale: '',
        replacementSet: '',
        storage: '',
        replacementValue: 0,
        dayRate: 0,
        quantity: 1,
        status: 'ready',
        notes: '',
      }
      dispatch({ type: 'add-stop-motion-item', item }, copy.addedMessage)
    }
    setFocusId(id)
  }

  function addBlankGroup() {
    const id = newId()
    const group: StudioInventoryGroup = {
      id,
      name: '',
      locationLabel: '',
      notes: '',
    }
    if (kind === 'props') dispatch({ type: 'add-prop-group', group }, copy.groupCreatedMessage)
    else if (kind === 'costumes') dispatch({ type: 'add-costume-group', group }, copy.groupCreatedMessage)
    else dispatch({ type: 'add-stop-motion-group', group }, copy.groupCreatedMessage)
    setFocusId(id)
  }

  function loadStarter() {
    if (kind === 'props') {
      const { group, items: starterItems } = buildStarterPropBin()
      dispatch({ type: 'add-prop-items', items: starterItems, groups: [group] }, copy.starterMessage)
      return
    }
    if (kind === 'costumes') {
      const { group, items: starterItems } = buildStarterCostumeRack()
      dispatch({ type: 'add-costume-items', items: starterItems, groups: [group] }, copy.starterMessage)
      return
    }
    const { group, items: starterItems } = buildStarterStopMotionKit()
    dispatch({ type: 'add-stop-motion-items', items: starterItems, groups: [group] }, copy.starterMessage)
  }

  function patchGroup(groupId: string, patch: Partial<Omit<StudioInventoryGroup, 'id'>>) {
    if (kind === 'props') dispatch({ type: 'update-prop-group', groupId, patch })
    else if (kind === 'costumes') dispatch({ type: 'update-costume-group', groupId, patch })
    else dispatch({ type: 'update-stop-motion-group', groupId, patch })
  }

  function removeGroup(group: StudioInventoryGroup) {
    const message = `Ungrouped ${group.name || copy.groupNoun.toLowerCase()}`
    if (kind === 'props') dispatch({ type: 'remove-prop-group', groupId: group.id }, message)
    else if (kind === 'costumes') dispatch({ type: 'remove-costume-group', groupId: group.id }, message)
    else dispatch({ type: 'remove-stop-motion-group', groupId: group.id }, message)
  }

  function patchItem(itemId: string, patch: Partial<InventoryItem>) {
    if (kind === 'props') {
      dispatch({ type: 'update-prop-item', itemId, patch: patch as Partial<Omit<StudioPropItem, 'id'>> })
      return
    }
    if (kind === 'costumes') {
      dispatch({ type: 'update-costume-item', itemId, patch: patch as Partial<Omit<StudioCostumeItem, 'id'>> })
      return
    }
    dispatch({
      type: 'update-stop-motion-item',
      itemId,
      patch: patch as Partial<Omit<StudioStopMotionItem, 'id'>>,
    })
  }

  function removeItem(item: { id: string; name: string }) {
    const message = `Removed ${item.name || copy.removeNoun}`
    if (kind === 'props') dispatch({ type: 'remove-prop-item', itemId: item.id }, message)
    else if (kind === 'costumes') dispatch({ type: 'remove-costume-item', itemId: item.id }, message)
    else dispatch({ type: 'remove-stop-motion-item', itemId: item.id }, message)
  }

  const looseItems = filteredItems.filter(
    (item) => !item.groupId || !groups.some((group) => group.id === item.groupId),
  )

  return (
    <div className="studio-section-stack">
      <div className="studio-section-bar">
        <div>
          <h2 className="studio-section-heading">{copy.heading}</h2>
          <p className="studio-section-sub">{copy.subtitle}</p>
        </div>
        <div className="studio-bar-actions">
          <button type="button" className="primary studio-tactile-btn" onClick={() => addBlankItem()}>
            {copy.addItem}
          </button>
          <button type="button" className="studio-tactile-btn" onClick={addBlankGroup}>
            {copy.addGroup}
          </button>
        </div>
      </div>

      <div className="studio-toolbar-row">
        <div className="studio-metric-strip">
          <span className="meta-pill meta-pill-accent">Insured: {formatCurrency(insuredTotal)}</span>
          <span className="meta-pill">{totalUnits} units</span>
          {repairCount > 0 ? <span className="meta-pill studio-pill-warn">{repairCount} needs repair</span> : null}
        </div>
        <SegmentedControl<StatusFilter>
          value={statusFilter}
          options={STATUS_FILTER_OPTIONS}
          ariaLabel={`Filter ${kind} by status`}
          size="sm"
          onChange={setStatusFilter}
        />
        <input
          type="search"
          className="studio-search-input"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={copy.searchPlaceholder}
          aria-label={copy.searchLabel}
        />
      </div>

      {items.length === 0 && groups.length === 0 ? (
        <div className="guided-empty-card studio-empty-card">
          <p>{copy.emptyTitle}</p>
          <p className="help">{copy.emptyHelp}</p>
          <div className="studio-empty-actions">
            <ConfirmActionButton
              label={copy.starterLabel}
              confirmedLabel={copy.starterReady}
              className="primary"
              onAction={loadStarter}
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
          {groups.map((group) => {
            const groupItems = filteredItems.filter((item) => item.groupId === group.id)
            const groupValue = totalInsuredValue(items.filter((item) => item.groupId === group.id))
            return (
              <section
                key={group.id}
                className="studio-kit-card"
                aria-label={`${copy.groupNoun} ${group.name || 'Untitled'}`}
              >
                <header className="studio-kit-head">
                  <div className="studio-kit-title-group">
                    <InlineInput
                      value={group.name}
                      autoFocus={focusId === group.id}
                      onCommit={(name) => {
                        if (focusId === group.id) setFocusId(null)
                        patchGroup(group.id, { name })
                      }}
                      placeholder={copy.groupNamePlaceholder}
                      ariaLabel={copy.groupNameAria}
                      className="studio-kit-name"
                    />
                    <InlineInput
                      value={group.locationLabel}
                      onCommit={(locationLabel) => patchGroup(group.id, { locationLabel })}
                      placeholder={copy.groupLocationPlaceholder}
                      ariaLabel={copy.groupLocationAria}
                      className="studio-kit-case"
                    />
                  </div>
                  <div className="studio-kit-meta">
                    <span className="meta-pill">{formatCurrency(groupValue)}</span>
                    <button
                      type="button"
                      className="studio-mini-btn studio-mini-danger"
                      onClick={() => removeGroup(group)}
                    >
                      {copy.ungroup}
                    </button>
                  </div>
                </header>

                {groupItems.length > 0 ? (
                  <div className="studio-gear-list">
                    {groupItems.map((item) => (
                      <InventoryRow
                        key={item.id}
                        kind={kind}
                        item={item}
                        autoFocus={focusId === item.id}
                        groups={groups}
                        onPatch={(patch) => {
                          if (focusId === item.id) setFocusId(null)
                          patchItem(item.id, patch)
                        }}
                        onRemove={() => removeItem(item)}
                      />
                    ))}
                  </div>
                ) : null}

                <button type="button" className="studio-kit-add-row" onClick={() => addBlankItem(group.id)}>
                  + Add item to {group.name.trim() || copy.thisGroup}
                </button>
              </section>
            )
          })}

          {looseItems.length > 0 ? (
            <section className="studio-kit-card" aria-label={copy.looseTitle}>
              <header className="studio-kit-head">
                <div className="studio-kit-title-group">
                  <h3 className="studio-kit-static-title">{copy.looseTitle}</h3>
                </div>
                <div className="studio-kit-meta">
                  <span className="meta-pill">{formatCurrency(totalInsuredValue(looseItems))}</span>
                </div>
              </header>
              <div className="studio-gear-list">
                {looseItems.map((item) => (
                  <InventoryRow
                    key={item.id}
                    kind={kind}
                    item={item}
                    autoFocus={focusId === item.id}
                    groups={groups}
                    onPatch={(patch) => {
                      if (focusId === item.id) setFocusId(null)
                      patchItem(item.id, patch)
                    }}
                    onRemove={() => removeItem(item)}
                  />
                ))}
              </div>
              <button type="button" className="studio-kit-add-row" onClick={() => addBlankItem()}>
                {copy.addLoose}
              </button>
            </section>
          ) : null}
        </div>
      )}
    </div>
  )
}

function InventoryRow({
  kind,
  item,
  autoFocus,
  groups,
  onPatch,
  onRemove,
}: {
  kind: InventoryKind
  item: InventoryItem
  autoFocus?: boolean
  groups: readonly StudioInventoryGroup[]
  onPatch: (patch: Partial<InventoryItem>) => void
  onRemove: () => void
}) {
  const copy = KIND_COPY[kind]
  const prop = kind === 'props' ? (item as StudioPropItem) : null
  const costume = kind === 'costumes' ? (item as StudioCostumeItem) : null
  const stopMotion = kind === 'stop-motion' ? (item as StudioStopMotionItem) : null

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
          onClick={() => onPatch({ status: nextStatus(item.status) })}
        >
          <span className="studio-status-dot" aria-hidden="true" />
          {INVENTORY_STATUS_LABELS[item.status]}
        </button>
        <InlineInput
          value={item.name}
          autoFocus={autoFocus}
          onCommit={(name) => {
            const trimmed = name.trim()
            if (!trimmed) return
            onPatch({ name: trimmed })
          }}
          placeholder={copy.itemNamePlaceholder}
          ariaLabel={copy.itemNameAria}
          className="studio-gear-name"
        />
        {prop ? (
          <select
            className="studio-inline-select"
            value={prop.category}
            aria-label={copy.categoryAria}
            onChange={(e) => onPatch({ category: e.target.value as StudioPropCategory })}
          >
            {studioPropCategories.map((cat) => (
              <option key={cat} value={cat}>
                {PROP_CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
        ) : null}
        {costume ? (
          <select
            className="studio-inline-select"
            value={costume.category}
            aria-label={copy.categoryAria}
            onChange={(e) => onPatch({ category: e.target.value as StudioCostumeCategory })}
          >
            {studioCostumeCategories.map((cat) => (
              <option key={cat} value={cat}>
                {COSTUME_CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
        ) : null}
        {stopMotion ? (
          <select
            className="studio-inline-select"
            value={stopMotion.category}
            aria-label={copy.categoryAria}
            onChange={(e) => onPatch({ category: e.target.value as StudioStopMotionCategory })}
          >
            {studioStopMotionCategories.map((cat) => (
              <option key={cat} value={cat}>
                {STOP_MOTION_CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
        ) : null}
        {groups.length > 0 ? (
          <select
            className="studio-inline-select"
            value={item.groupId ?? ''}
            aria-label={copy.groupAria}
            onChange={(e) => onPatch({ groupId: e.target.value || undefined })}
          >
            <option value="">{copy.looseOption}</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name || copy.untitledGroup}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      <div className="studio-gear-specs">
        {prop ? (
          <InlineInput
            value={prop.storage}
            onCommit={(storage) => onPatch({ storage })}
            placeholder="Storage"
            ariaLabel="Prop storage"
            className="studio-serial-input"
          />
        ) : null}
        {costume ? (
          <>
            <InlineInput
              value={costume.character}
              onCommit={(character) => onPatch({ character })}
              placeholder="Character"
              ariaLabel="Costume character"
              className="studio-serial-input"
            />
            <InlineInput
              value={costume.size}
              onCommit={(size) => onPatch({ size })}
              placeholder="Size"
              ariaLabel="Costume size"
              className="studio-size-input"
            />
          </>
        ) : null}
        {stopMotion ? (
          <>
            <InlineInput
              value={stopMotion.character}
              onCommit={(character) => onPatch({ character })}
              placeholder="Character"
              ariaLabel="Stop motion character"
              className="studio-serial-input"
            />
            <InlineInput
              value={stopMotion.scale}
              onCommit={(scale) => onPatch({ scale })}
              placeholder="Scale"
              ariaLabel="Stop motion scale"
              className="studio-size-input"
            />
            <InlineInput
              value={stopMotion.replacementSet}
              onCommit={(replacementSet) => onPatch({ replacementSet })}
              placeholder="Mouth / face set"
              ariaLabel="Replacement set"
              className="studio-serial-input"
            />
            <InlineInput
              value={stopMotion.storage}
              onCommit={(storage) => onPatch({ storage })}
              placeholder="Storage"
              ariaLabel="Stop motion storage"
              className="studio-serial-input"
            />
          </>
        ) : null}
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
          ariaLabel={copy.quantityAria(item.name)}
          onChange={(quantity) => onPatch({ quantity })}
        />
        <button type="button" className="studio-mini-btn studio-mini-danger" aria-label={copy.removeAria(item.name)} onClick={onRemove}>
          ×
        </button>
      </div>
    </div>
  )
}
