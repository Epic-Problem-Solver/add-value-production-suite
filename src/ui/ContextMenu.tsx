import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import {
  computeMenuPosition,
  computeSubmenuPosition,
  type ContextMenuIconName,
  type ContextMenuItem,
  type ResolvedContextMenu,
} from './context-menu'

interface FlatMenuEntry {
  item: ContextMenuItem
  groupIndex: number
  flatIndex: number
}

interface IndexedGroup {
  id: string
  label?: string
  entries: readonly FlatMenuEntry[]
}

export function ContextMenuLayer({
  menu,
  onClose,
}: {
  menu: ResolvedContextMenu | null
  onClose: () => void
}) {
  if (!menu) return null
  const instanceKey = `${menu.x}:${menu.y}:${menu.contextLabel}:${menu.groups.length}`
  return <ContextMenuPortal key={instanceKey} menu={menu} onClose={onClose} />
}

function ContextMenuPortal({
  menu,
  onClose,
}: {
  menu: ResolvedContextMenu
  onClose: () => void
}) {
  const menuRef = useRef<HTMLDivElement>(null)
  const submenuRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const submenuItemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const closeSubmenuTimerRef = useRef<number | null>(null)

  const [activeIndex, setActiveIndex] = useState<number>(-1)
  const [openSubmenuIndex, setOpenSubmenuIndex] = useState<number | null>(null)
  const [activeSubIndex, setActiveSubIndex] = useState<number>(-1)

  const { indexedGroups, flatEntries, pinnedEntry } = useMemo(() => {
    const flat: FlatMenuEntry[] = []
    const groups: IndexedGroup[] = menu.groups.map((group, groupIndex) => {
      const entries: FlatMenuEntry[] = group.items.map((item) => {
        const entry: FlatMenuEntry = { item, groupIndex, flatIndex: flat.length }
        flat.push(entry)
        return entry
      })
      return { id: group.id, label: group.label, entries }
    })
    let pinned: FlatMenuEntry | null = null
    if (menu.pinnedAction) {
      pinned = { item: menu.pinnedAction, groupIndex: groups.length, flatIndex: flat.length }
      flat.push(pinned)
    }
    return { indexedGroups: groups, flatEntries: flat, pinnedEntry: pinned }
  }, [menu])

  const activeSubmenuItems = useMemo(() => {
    if (openSubmenuIndex === null) return null
    return flatEntries[openSubmenuIndex]?.item.submenu ?? null
  }, [flatEntries, openSubmenuIndex])

  const clearSubmenuTimer = useCallback(() => {
    if (closeSubmenuTimerRef.current !== null) {
      window.clearTimeout(closeSubmenuTimerRef.current)
      closeSubmenuTimerRef.current = null
    }
  }, [])

  const closeAndRestoreFocus = useCallback(() => {
    clearSubmenuTimer()
    const prev = previousFocusRef.current
    previousFocusRef.current = null
    onClose()
    if (prev && prev.isConnected) {
      window.requestAnimationFrame(() => prev.focus())
    }
  }, [clearSubmenuTimer, onClose])

  // Measure and clamp main menu position into the viewport on mount
  useLayoutEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const node = menuRef.current
    if (!node) return
    const rect = node.getBoundingClientRect()
    const next = computeMenuPosition(
      menu.x,
      menu.y,
      rect.width || 240,
      rect.height || 260,
      window.innerWidth,
      window.innerHeight,
    )
    node.style.left = `${next.left}px`
    node.style.top = `${next.top}px`
    node.classList.add('ctx-menu-ready')
    node.focus({ preventScroll: true })
  }, [menu])

  // Measure and clamp flyout submenu position whenever it opens
  useLayoutEffect(() => {
    if (openSubmenuIndex === null || !activeSubmenuItems) return
    const trigger = itemRefs.current[openSubmenuIndex]
    const sub = submenuRef.current
    if (!trigger || !sub) return
    const triggerRect = trigger.getBoundingClientRect()
    const subRect = sub.getBoundingClientRect()
    const next = computeSubmenuPosition(
      triggerRect,
      subRect.width || 210,
      subRect.height || 220,
      window.innerWidth,
      window.innerHeight,
    )
    sub.style.left = `${next.left}px`
    sub.style.top = `${next.top}px`
    sub.dataset.side = next.side
    sub.classList.add('ctx-menu-ready')
  }, [activeSubmenuItems, openSubmenuIndex])

  // Global dismissal listeners
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Node) {
        if (menuRef.current?.contains(target)) return
        if (submenuRef.current?.contains(target)) return
      }
      onClose()
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeAndRestoreFocus()
      }
    }

    const onScroll = (event: Event) => {
      const target = event.target
      if (target instanceof Node) {
        if (menuRef.current?.contains(target) || submenuRef.current?.contains(target)) return
      }
      onClose()
    }

    const onDismiss = () => onClose()

    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onDismiss)
    window.addEventListener('blur', onDismiss)
    window.addEventListener('hashchange', onDismiss)

    return () => {
      clearSubmenuTimer()
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onDismiss)
      window.removeEventListener('blur', onDismiss)
      window.removeEventListener('hashchange', onDismiss)
    }
  }, [clearSubmenuTimer, closeAndRestoreFocus, onClose])

  function findNextEnabled(items: readonly ContextMenuItem[], from: number, step: 1 | -1): number {
    if (items.length === 0) return -1
    for (let offset = 1; offset <= items.length; offset += 1) {
      const idx = (from + offset * step + items.length) % items.length
      if (!items[idx]?.disabled) return idx
    }
    return -1
  }

  function invokeItem(item: ContextMenuItem) {
    if (item.disabled) return
    if (item.submenu && item.submenu.length > 0) return
    clearSubmenuTimer()
    onClose()
    item.onSelect?.()
  }

  function focusMainItem(index: number) {
    setActiveIndex(index)
    itemRefs.current[index]?.focus({ preventScroll: true })
  }

  function focusSubItem(index: number) {
    setActiveSubIndex(index)
    submenuItemRefs.current[index]?.focus({ preventScroll: true })
  }

  function openSubmenu(index: number, focusFirst: boolean) {
    const entry = flatEntries[index]
    if (!entry?.item.submenu || entry.item.submenu.length === 0 || entry.item.disabled) return
    clearSubmenuTimer()
    setOpenSubmenuIndex(index)
    if (focusFirst) {
      const firstEnabled = entry.item.submenu.findIndex((sub) => !sub.disabled)
      setActiveSubIndex(firstEnabled)
      window.requestAnimationFrame(() => {
        if (firstEnabled >= 0) submenuItemRefs.current[firstEnabled]?.focus({ preventScroll: true })
      })
    } else {
      setActiveSubIndex(-1)
    }
  }

  function scheduleCloseSubmenu() {
    clearSubmenuTimer()
    closeSubmenuTimerRef.current = window.setTimeout(() => {
      setOpenSubmenuIndex(null)
      setActiveSubIndex(-1)
    }, 150)
  }

  function onMainKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const items = flatEntries.map((entry) => entry.item)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      const next = findNextEnabled(items, activeIndex, 1)
      if (next >= 0) focusMainItem(next)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      const next = findNextEnabled(items, activeIndex < 0 ? 0 : activeIndex, -1)
      if (next >= 0) focusMainItem(next)
      return
    }
    if (event.key === 'Home') {
      event.preventDefault()
      const first = items.findIndex((item) => !item.disabled)
      if (first >= 0) focusMainItem(first)
      return
    }
    if (event.key === 'End') {
      event.preventDefault()
      for (let i = items.length - 1; i >= 0; i -= 1) {
        if (!items[i]?.disabled) {
          focusMainItem(i)
          break
        }
      }
      return
    }
    if (event.key === 'ArrowRight') {
      const current = activeIndex >= 0 ? items[activeIndex] : undefined
      if (current?.submenu && current.submenu.length > 0 && !current.disabled) {
        event.preventDefault()
        openSubmenu(activeIndex, true)
      }
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      const current = activeIndex >= 0 ? items[activeIndex] : undefined
      if (!current) return
      event.preventDefault()
      if (current.submenu && current.submenu.length > 0) {
        openSubmenu(activeIndex, true)
      } else {
        invokeItem(current)
      }
      return
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const ch = event.key.toLowerCase()
      for (let offset = 1; offset <= items.length; offset += 1) {
        const idx = (Math.max(-1, activeIndex) + offset) % items.length
        const item = items[idx]
        if (item && !item.disabled && item.label.trim().toLowerCase().startsWith(ch)) {
          event.preventDefault()
          focusMainItem(idx)
          break
        }
      }
    }
  }

  function onSubmenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!activeSubmenuItems) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      const next = findNextEnabled(activeSubmenuItems, activeSubIndex, 1)
      if (next >= 0) focusSubItem(next)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      const next = findNextEnabled(activeSubmenuItems, activeSubIndex < 0 ? 0 : activeSubIndex, -1)
      if (next >= 0) focusSubItem(next)
      return
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      const parentIdx = openSubmenuIndex
      setOpenSubmenuIndex(null)
      setActiveSubIndex(-1)
      if (parentIdx !== null) focusMainItem(parentIdx)
      return
    }
    if (event.key === 'Home') {
      event.preventDefault()
      const first = activeSubmenuItems.findIndex((item) => !item.disabled)
      if (first >= 0) focusSubItem(first)
      return
    }
    if (event.key === 'End') {
      event.preventDefault()
      for (let i = activeSubmenuItems.length - 1; i >= 0; i -= 1) {
        if (!activeSubmenuItems[i]?.disabled) {
          focusSubItem(i)
          break
        }
      }
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      const current = activeSubIndex >= 0 ? activeSubmenuItems[activeSubIndex] : undefined
      if (!current) return
      event.preventDefault()
      invokeItem(current)
    }
  }

  const portalTarget = menu.anchorDialog ?? document.body

  return createPortal(
    <div
      className="ctx-menu-layer"
      data-surface={menu.surface}
      onContextMenu={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      <div
        ref={menuRef}
        className="ctx-menu"
        role="menu"
        tabIndex={-1}
        aria-label={`${menu.contextLabel} context menu`}
        data-phase={menu.phase}
        data-testid="custom-context-menu"
        style={{ left: menu.x, top: menu.y }}
        onKeyDown={onMainKeyDown}
        onMouseEnter={clearSubmenuTimer}
      >
        <div className="ctx-menu-header">
          <span className="ctx-menu-phase-dot" aria-hidden="true" />
          <span className="ctx-menu-title" title={menu.contextLabel}>
            {menu.contextLabel}
          </span>
          {menu.contextDetail ? <span className="ctx-menu-detail">{menu.contextDetail}</span> : null}
        </div>

        <div className="ctx-menu-body">
          {indexedGroups.map((group, groupIdx) => (
            <div key={group.id} className="ctx-menu-group" role="group" aria-label={group.label}>
              {groupIdx > 0 ? <div className="ctx-menu-sep" role="separator" /> : null}
              {group.label ? <div className="ctx-menu-group-label">{group.label}</div> : null}
              {group.entries.map(({ item, flatIndex: idx }) => {
                const hasSubmenu = Boolean(item.submenu && item.submenu.length > 0)
                const isSubOpen = openSubmenuIndex === idx
                return (
                  <button
                    key={item.id}
                    ref={(el) => {
                      itemRefs.current[idx] = el
                    }}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    disabled={item.disabled}
                    aria-disabled={item.disabled || undefined}
                    aria-haspopup={hasSubmenu ? 'menu' : undefined}
                    aria-expanded={hasSubmenu ? isSubOpen : undefined}
                    className={
                      item.prominent
                        ? 'ctx-menu-item ctx-menu-item-prominent'
                        : item.danger
                          ? 'ctx-menu-item ctx-menu-item-danger'
                          : isSubOpen
                            ? 'ctx-menu-item ctx-menu-item-subopen'
                            : 'ctx-menu-item'
                    }
                    onMouseEnter={() => {
                      setActiveIndex(idx)
                      if (hasSubmenu && !item.disabled) {
                        openSubmenu(idx, false)
                      } else {
                        scheduleCloseSubmenu()
                      }
                    }}
                    onFocus={() => setActiveIndex(idx)}
                    onClick={() => {
                      if (hasSubmenu) openSubmenu(idx, true)
                      else invokeItem(item)
                    }}
                  >
                    <span className="ctx-menu-item-lead" aria-hidden="true">
                      {item.categoryColor ? (
                        <span className="ctx-menu-swatch" data-color={item.categoryColor} />
                      ) : item.tintColor ? (
                        <span className="ctx-menu-tint" data-color={item.tintColor} />
                      ) : item.checked ? (
                        <MenuIcon name="check" />
                      ) : item.icon ? (
                        <MenuIcon name={item.icon} />
                      ) : null}
                    </span>
                    <span className="ctx-menu-item-label">{item.label}</span>
                    {item.badge ? <span className="ctx-menu-badge">{item.badge}</span> : null}
                    {item.shortcut ? <kbd className="menu-kbd ctx-menu-kbd">{item.shortcut}</kbd> : null}
                    {hasSubmenu ? (
                      <span className="ctx-menu-chevron" aria-hidden="true">
                        ›
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          ))}
        </div>

        {pinnedEntry ? (
          <div className="ctx-menu-pinned" role="group" aria-label={pinnedEntry.item.label}>
            <button
              ref={(el) => {
                itemRefs.current[pinnedEntry.flatIndex] = el
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={pinnedEntry.item.disabled}
              aria-disabled={pinnedEntry.item.disabled || undefined}
              data-testid="ctx-menu-feedback-btn"
              className="ctx-menu-item ctx-menu-item-prominent"
              onMouseEnter={() => {
                setActiveIndex(pinnedEntry.flatIndex)
                scheduleCloseSubmenu()
              }}
              onFocus={() => setActiveIndex(pinnedEntry.flatIndex)}
              onClick={() => invokeItem(pinnedEntry.item)}
            >
              <span className="ctx-menu-item-lead" aria-hidden="true">
                {pinnedEntry.item.icon ? <MenuIcon name={pinnedEntry.item.icon} /> : null}
              </span>
              <span className="ctx-menu-item-label">{pinnedEntry.item.label}</span>
              {pinnedEntry.item.badge ? <span className="ctx-menu-badge">{pinnedEntry.item.badge}</span> : null}
            </button>
          </div>
        ) : null}

        <div className="ctx-menu-footer" aria-hidden="true">
          <span>Shift + Right-click</span>
          <span>Browser menu</span>
        </div>
      </div>

      {activeSubmenuItems && openSubmenuIndex !== null ? (
        <div
          ref={submenuRef}
          className="ctx-menu ctx-submenu"
          role="menu"
          tabIndex={-1}
          aria-label={flatEntries[openSubmenuIndex]?.item.label ?? 'Submenu'}
          data-phase={menu.phase}
          data-testid="custom-context-submenu"
          onMouseEnter={clearSubmenuTimer}
          onKeyDown={onSubmenuKeyDown}
        >
          <div className="ctx-menu-body">
            {activeSubmenuItems.map((subItem, subIdx) => (
              <button
                key={subItem.id}
                ref={(el) => {
                  submenuItemRefs.current[subIdx] = el
                }}
                type="button"
                role="menuitem"
                tabIndex={-1}
                disabled={subItem.disabled}
                aria-disabled={subItem.disabled || undefined}
                className={subItem.danger ? 'ctx-menu-item ctx-menu-item-danger' : 'ctx-menu-item'}
                onMouseEnter={() => setActiveSubIndex(subIdx)}
                onFocus={() => setActiveSubIndex(subIdx)}
                onClick={() => invokeItem(subItem)}
              >
                <span className="ctx-menu-item-lead" aria-hidden="true">
                  {subItem.categoryColor ? (
                    <span className="ctx-menu-swatch" data-color={subItem.categoryColor} />
                  ) : subItem.tintColor ? (
                    <span className="ctx-menu-tint" data-color={subItem.tintColor} />
                  ) : subItem.checked ? (
                    <MenuIcon name="check" />
                  ) : subItem.icon ? (
                    <MenuIcon name={subItem.icon} />
                  ) : null}
                </span>
                <span className="ctx-menu-item-label">{subItem.label}</span>
                {subItem.shortcut ? <kbd className="menu-kbd ctx-menu-kbd">{subItem.shortcut}</kbd> : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>,
    portalTarget,
  )
}

function MenuIcon({ name }: { name: ContextMenuIconName }) {
  const common = {
    className: 'ctx-menu-icon',
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: '1.5',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  }

  switch (name) {
    case 'add':
      return (
        <svg {...common}>
          <path d="M8 3.2V12.8M3.2 8H12.8" />
        </svg>
      )
    case 'archive':
      return (
        <svg {...common}>
          <rect x="2.2" y="3" width="11.6" height="2.8" rx="0.8" />
          <path d="M3.2 5.8V12.2C3.2 12.7 3.6 13 4.1 13H11.9C12.4 13 12.8 12.7 12.8 12.2V5.8" />
          <path d="M6.4 8.6H9.6" />
        </svg>
      )
    case 'back':
      return (
        <svg {...common}>
          <rect x="5.5" y="5.5" width="8" height="8" rx="1.2" />
          <path d="M10.5 5.5V3.5C10.5 2.9 10.1 2.5 9.5 2.5H3.5C2.9 2.5 2.5 2.9 2.5 3.5V9.5C2.5 10.1 2.9 10.5 3.5 10.5H5.5" />
        </svg>
      )
    case 'calendar':
      return (
        <svg {...common}>
          <rect x="2.2" y="3.2" width="11.6" height="10.4" rx="1.4" />
          <path d="M2.2 6.4H13.8M5.4 2V4.2M10.6 2V4.2" />
        </svg>
      )
    case 'camera':
      return (
        <svg {...common}>
          <rect x="2" y="4.5" width="8.5" height="7" rx="1.2" />
          <path d="M10.5 6.8L14 5V11L10.5 9.2" />
        </svg>
      )
    case 'check':
      return (
        <svg {...common}>
          <path d="M3.2 8.4L6.5 11.5L12.8 4.6" />
        </svg>
      )
    case 'copy':
      return (
        <svg {...common}>
          <rect x="5.5" y="5.5" width="8" height="8" rx="1.2" />
          <path d="M10.5 5.5V3.5C10.5 2.9 10.1 2.5 9.5 2.5H3.5C2.9 2.5 2.5 2.9 2.5 3.5V9.5C2.5 10.1 2.9 10.5 3.5 10.5H5.5" />
        </svg>
      )
    case 'cut':
      return (
        <svg {...common}>
          <circle cx="4.5" cy="11.5" r="1.8" />
          <circle cx="11.5" cy="11.5" r="1.8" />
          <path d="M5.7 10.2L11.5 3M10.3 10.2L4.5 3" />
        </svg>
      )
    case 'duplicate':
      return (
        <svg {...common}>
          <rect x="5.2" y="5.2" width="8.3" height="8.3" rx="1.2" />
          <path d="M9.4 7.5V11.2M7.5 9.4H11.2" />
          <path d="M10.5 5.2V3.5C10.5 2.9 10.1 2.5 9.5 2.5H3.5C2.9 2.5 2.5 2.9 2.5 3.5V9.5C2.5 10.1 2.9 10.5 3.5 10.5H5.2" />
        </svg>
      )
    case 'edit':
      return (
        <svg {...common}>
          <path d="M3 13L3.9 9.7L10.7 2.9L13.1 5.3L6.3 12.1L3 13Z" />
          <path d="M9.1 4.5L11.5 6.9" />
        </svg>
      )
    case 'export':
      return (
        <svg {...common}>
          <path d="M8 2.5V9.8M5.2 5.3L8 2.5L10.8 5.3" />
          <path d="M2.8 10.2V12.5C2.8 13 3.2 13.4 3.7 13.4H12.3C12.8 13.4 13.2 13 13.2 12.5V10.2" />
        </svg>
      )
    case 'eye-off':
      return (
        <svg {...common}>
          <path d="M2.5 2.5L13.5 13.5" />
          <path d="M6.4 4.2C6.9 4.1 7.4 4 8 4C11.1 4 13.5 6.8 14 8C13.7 8.7 13 9.7 12 10.5M9.8 11.7C9.2 11.9 8.6 12 8 12C4.9 12 2.5 9.2 2 8C2.4 7 3.5 5.6 5 4.8" />
        </svg>
      )
    case 'feedback':
      return (
        <svg {...common}>
          <path d="M2.5 3.4C2.5 2.9 2.9 2.5 3.4 2.5H12.6C13.1 2.5 13.5 2.9 13.5 3.4V10.1C13.5 10.6 13.1 11 12.6 11H6.6L3.4 13.4V11H3.4C2.9 11 2.5 10.6 2.5 10.1V3.4Z" />
          <path d="M5.4 5.8H10.6M5.4 8.2H8.8" />
        </svg>
      )
    case 'film':
      return (
        <svg {...common}>
          <rect x="2.2" y="3" width="11.6" height="10" rx="1.2" />
          <path d="M5 3V13M11 3V13M2.2 6.5H5M2.2 9.5H5M11 6.5H13.8M11 9.5H13.8" />
        </svg>
      )
    case 'filter':
      return (
        <svg {...common}>
          <path d="M2.5 3.5H13.5L9.4 8.4V12.8L6.6 11.4V8.4L2.5 3.5Z" />
        </svg>
      )
    case 'fit':
      return (
        <svg {...common}>
          <path d="M2.5 5.5V2.5H5.5M10.5 2.5H13.5V5.5M13.5 10.5V13.5H10.5M5.5 13.5H2.5V10.5" />
        </svg>
      )
    case 'format':
      return (
        <svg {...common}>
          <path d="M3 4H13M3 8H10.5M3 12H12" />
        </svg>
      )
    case 'frame':
      return (
        <svg {...common}>
          <rect x="2.4" y="3.2" width="11.2" height="9.6" rx="1.2" strokeDasharray="2.5 1.8" />
        </svg>
      )
    case 'front':
      return (
        <svg {...common}>
          <rect x="2.5" y="2.5" width="8" height="8" rx="1.2" />
          <path d="M10.5 5.5H12.5C13.1 5.5 13.5 5.9 13.5 6.5V12.5C13.5 13.1 13.1 13.5 12.5 13.5H6.5C5.9 13.5 5.5 13.1 5.5 12.5V10.5" />
        </svg>
      )
    case 'grid':
      return (
        <svg {...common}>
          <rect x="2.5" y="2.5" width="4.4" height="4.4" rx="0.8" />
          <rect x="9.1" y="2.5" width="4.4" height="4.4" rx="0.8" />
          <rect x="2.5" y="9.1" width="4.4" height="4.4" rx="0.8" />
          <rect x="9.1" y="9.1" width="4.4" height="4.4" rx="0.8" />
        </svg>
      )
    case 'home':
      return (
        <svg {...common}>
          <path d="M2.4 7.6L8 2.8L13.6 7.6" />
          <path d="M4 6.6V13H12V6.6" />
        </svg>
      )
    case 'info':
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="5.6" />
          <path d="M8 7.4V11M8 5.2H8.01" />
        </svg>
      )
    case 'link':
      return (
        <svg {...common}>
          <path d="M6.6 9.4L9.4 6.6" />
          <path d="M8.8 10.6L7.4 12C6.3 13.1 4.6 13.1 3.5 12C2.4 10.9 2.4 9.2 3.5 8.1L4.9 6.7" />
          <path d="M7.2 5.4L8.6 4C9.7 2.9 11.4 2.9 12.5 4C13.6 5.1 13.6 6.8 12.5 7.9L11.1 9.3" />
        </svg>
      )
    case 'lock':
      return (
        <svg {...common}>
          <rect x="3.5" y="7.2" width="9" height="6.2" rx="1.2" />
          <path d="M5.5 7.2V5.3C5.5 3.8 6.6 2.6 8 2.6C9.4 2.6 10.5 3.8 10.5 5.3V7.2" />
        </svg>
      )
    case 'moon':
      return (
        <svg {...common}>
          <path d="M12.6 10A5.2 5.2 0 1 1 6 3.4A4.2 4.2 0 0 0 12.6 10Z" />
        </svg>
      )
    case 'move-down':
      return (
        <svg {...common}>
          <path d="M8 3V12.8M4.5 9.5L8 13L11.5 9.5" />
        </svg>
      )
    case 'move-up':
      return (
        <svg {...common}>
          <path d="M8 13V3.2M4.5 6.5L8 3L11.5 6.5" />
        </svg>
      )
    case 'nav':
      return (
        <svg {...common}>
          <path d="M3 8H12.8M9.2 4.5L12.8 8L9.2 11.5" />
        </svg>
      )
    case 'note':
      return (
        <svg {...common}>
          <path d="M3 2.8H13V10L9.8 13.2H3V2.8Z" />
          <path d="M9.8 13.2V10H13" />
        </svg>
      )
    case 'open':
      return (
        <svg {...common}>
          <path d="M6.5 3.2H3.5C2.9 3.2 2.5 3.6 2.5 4.2V12.5C2.5 13.1 2.9 13.5 3.5 13.5H11.8C12.4 13.5 12.8 13.1 12.8 12.5V9.5" />
          <path d="M9.2 2.5H13.5V6.8M13.5 2.5L7.6 8.4" />
        </svg>
      )
    case 'paste':
      return (
        <svg {...common}>
          <rect x="3.2" y="4" width="9.6" height="9.6" rx="1.2" />
          <path d="M5.8 4V3C5.8 2.6 6.1 2.3 6.5 2.3H9.5C9.9 2.3 10.2 2.6 10.2 3V4" />
        </svg>
      )
    case 'play':
      return (
        <svg {...common}>
          <path d="M4.5 3.2L12.6 8L4.5 12.8V3.2Z" />
        </svg>
      )
    case 'redo':
      return (
        <svg {...common}>
          <path d="M12.5 6.2H6.4C4.4 6.2 2.8 7.7 2.8 9.6C2.8 11.5 4.4 13 6.4 13H10" />
          <path d="M10.2 3.8L12.7 6.2L10.2 8.6" />
        </svg>
      )
    case 'restore':
      return (
        <svg {...common}>
          <path d="M3.5 8A4.8 4.8 0 1 1 5 11.5" />
          <path d="M3.2 4.6V8.2H6.8" />
        </svg>
      )
    case 'rotate-ccw':
      return (
        <svg {...common}>
          <path d="M3.4 6.6A5 5 0 1 1 4.2 11.4" />
          <path d="M3.2 3.5V6.8H6.5" />
        </svg>
      )
    case 'rotate-cw':
      return (
        <svg {...common}>
          <path d="M12.6 6.6A5 5 0 1 0 11.8 11.4" />
          <path d="M12.8 3.5V6.8H9.5" />
        </svg>
      )
    case 'save':
      return (
        <svg {...common}>
          <path d="M3 2.8H10.8L13.2 5.2V13.2H3V2.8Z" />
          <path d="M5.4 2.8V6.2H10.2V2.8M5.2 13.2V9.2H10.8V13.2" />
        </svg>
      )
    case 'search':
      return (
        <svg {...common}>
          <circle cx="7.2" cy="7.2" r="4.4" />
          <path d="M10.5 10.5L13.6 13.6" />
        </svg>
      )
    case 'select-all':
      return (
        <svg {...common}>
          <rect x="2.6" y="2.6" width="10.8" height="10.8" rx="1.2" strokeDasharray="2.2 1.6" />
          <rect x="5.2" y="5.2" width="5.6" height="5.6" rx="0.6" />
        </svg>
      )
    case 'shortcuts':
      return (
        <svg {...common}>
          <rect x="2" y="4" width="12" height="8" rx="1.4" />
          <path d="M4.5 6.8H5.5M7.5 6.8H8.5M10.5 6.8H11.5M5 9.5H11" />
        </svg>
      )
    case 'sort':
      return (
        <svg {...common}>
          <path d="M3 4.5H13M3 8H10M3 11.5H7" />
        </svg>
      )
    case 'sparkles':
      return (
        <svg {...common}>
          <path d="M8 2.2L9.2 6.8L13.8 8L9.2 9.2L8 13.8L6.8 9.2L2.2 8L6.8 6.8L8 2.2Z" />
        </svg>
      )
    case 'split':
      return (
        <svg {...common}>
          <rect x="2.2" y="3" width="11.6" height="10" rx="1.2" />
          <path d="M8 3V13" />
        </svg>
      )
    case 'sun':
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="2.6" />
          <path d="M8 2V3.4M8 12.6V14M2 8H3.4M12.6 8H14M3.8 3.8L4.8 4.8M11.2 11.2L12.2 12.2M12.2 3.8L11.2 4.8M4.8 11.2L3.8 12.2" />
        </svg>
      )
    case 'swatch':
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="5.2" />
          <circle cx="8" cy="8" r="2.2" />
        </svg>
      )
    case 'system':
      return (
        <svg {...common}>
          <rect x="2.2" y="3" width="11.6" height="8" rx="1.2" />
          <path d="M5.5 13.2H10.5M8 11V13.2" />
        </svg>
      )
    case 'tag':
      return (
        <svg {...common}>
          <path d="M2.8 8.2V3.2H7.8L13.2 8.6L8.2 13.6L2.8 8.2Z" />
          <circle cx="5.6" cy="5.8" r="0.8" />
        </svg>
      )
    case 'theme':
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="5.4" />
          <path d="M8 2.6V13.4" />
        </svg>
      )
    case 'trash':
      return (
        <svg {...common}>
          <path d="M3 4.5H13M6 4.5V3.1C6 2.8 6.3 2.5 6.6 2.5H9.4C9.7 2.5 10 2.8 10 3.1V4.5" />
          <path d="M4.2 4.5L4.8 12.6C4.8 13.1 5.2 13.5 5.7 13.5H10.3C10.8 13.5 11.2 13.1 11.2 12.6L11.8 4.5" />
        </svg>
      )
    case 'undo':
      return (
        <svg {...common}>
          <path d="M3.5 6.2H9.6C11.6 6.2 13.2 7.7 13.2 9.6C13.2 11.5 11.6 13 9.6 13H6" />
          <path d="M5.8 3.8L3.3 6.2L5.8 8.6" />
        </svg>
      )
    case 'unlock':
      return (
        <svg {...common}>
          <rect x="3.5" y="7.2" width="9" height="6.2" rx="1.2" />
          <path d="M5.5 7.2V5.3C5.5 3.8 6.6 2.6 8 2.6C9.1 2.6 10 3.3 10.3 4.2" />
        </svg>
      )
    case 'zoom-in':
      return (
        <svg {...common}>
          <circle cx="7.2" cy="7.2" r="4.4" />
          <path d="M10.5 10.5L13.6 13.6M5.2 7.2H9.2M7.2 5.2V9.2" />
        </svg>
      )
    case 'zoom-out':
      return (
        <svg {...common}>
          <circle cx="7.2" cy="7.2" r="4.4" />
          <path d="M10.5 10.5L13.6 13.6M5.2 7.2H9.2" />
        </svg>
      )
  }
}
