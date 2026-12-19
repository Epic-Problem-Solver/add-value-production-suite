import type { SyntheticEvent } from 'react'
import type { NavItemId, NavPhase } from './modules'

export type ContextMenuIconName =
  | 'add'
  | 'archive'
  | 'back'
  | 'calendar'
  | 'camera'
  | 'check'
  | 'copy'
  | 'cut'
  | 'duplicate'
  | 'edit'
  | 'export'
  | 'eye-off'
  | 'feedback'
  | 'film'
  | 'filter'
  | 'fit'
  | 'format'
  | 'frame'
  | 'front'
  | 'grid'
  | 'home'
  | 'info'
  | 'link'
  | 'lock'
  | 'moon'
  | 'move-down'
  | 'move-up'
  | 'nav'
  | 'note'
  | 'open'
  | 'paste'
  | 'play'
  | 'redo'
  | 'restore'
  | 'rotate-ccw'
  | 'rotate-cw'
  | 'save'
  | 'search'
  | 'select-all'
  | 'shortcuts'
  | 'sort'
  | 'sparkles'
  | 'split'
  | 'sun'
  | 'swatch'
  | 'system'
  | 'tag'
  | 'theme'
  | 'trash'
  | 'undo'
  | 'unlock'
  | 'zoom-in'
  | 'zoom-out'

export interface ContextMenuItem {
  id: string
  label: string
  icon?: ContextMenuIconName
  shortcut?: string
  badge?: string
  categoryColor?: string
  tintColor?: string
  checked?: boolean
  disabled?: boolean
  danger?: boolean
  prominent?: boolean
  onSelect?: () => void
  submenu?: readonly ContextMenuItem[]
}

export interface ContextMenuGroup {
  id: string
  label?: string
  items: readonly ContextMenuItem[]
}

export interface ContextMenuContribution {
  contextLabel?: string
  contextDetail?: string
  phase?: NavPhase['id']
  surface?: 'default' | 'whiteboard'
  feedbackSection?: 'home' | NavItemId
  groups: readonly ContextMenuGroup[]
  suppressSectionDefaults?: boolean
}

export interface ResolvedContextMenu {
  x: number
  y: number
  contextLabel: string
  contextDetail?: string
  phase?: NavPhase['id']
  surface: 'default' | 'whiteboard'
  groups: readonly ContextMenuGroup[]
  pinnedAction?: ContextMenuItem
  anchorDialog: HTMLDialogElement | null
}

export interface CursorInspection {
  selectedText: string
  editableEl: HTMLInputElement | HTMLTextAreaElement | HTMLElement | null
  isTextInput: boolean
  isReadOnly: boolean
  hasEditableSelection: boolean
  linkEl: HTMLAnchorElement | null
  imageEl: HTMLImageElement | null
  anchorDialog: HTMLDialogElement | null
}

const contributionsByEvent = new WeakMap<MouseEvent, ContextMenuContribution[]>()

function unwrapNativeEvent(event: SyntheticEvent<Element, MouseEvent> | MouseEvent): MouseEvent {
  return 'nativeEvent' in event ? event.nativeEvent : event
}

/**
 * Contributes context-specific menu groups to a bubbling `contextmenu` event.
 * Innermost DOM components call this first as React bubbles `onContextMenu` upward.
 */
export function contributeContextMenu(
  event: SyntheticEvent<Element, MouseEvent> | MouseEvent,
  contribution: ContextMenuContribution,
): void {
  const native = unwrapNativeEvent(event)
  const list = contributionsByEvent.get(native)
  if (list) list.push(contribution)
  else contributionsByEvent.set(native, [contribution])
}

/**
 * Reads and clears all contributions attached to a `contextmenu` event.
 */
export function consumeContextMenuContributions(
  event: SyntheticEvent<Element, MouseEvent> | MouseEvent,
): ContextMenuContribution[] {
  const native = unwrapNativeEvent(event)
  const list = contributionsByEvent.get(native) ?? []
  contributionsByEvent.delete(native)
  return list
}

const textInputTypes = new Set(['', 'text', 'search', 'url', 'tel', 'email', 'number', 'password'])

function isEditableTextInput(el: Element): el is HTMLInputElement | HTMLTextAreaElement {
  if (el instanceof HTMLTextAreaElement) return true
  if (el instanceof HTMLInputElement) {
    return textInputTypes.has((el.type || 'text').toLowerCase())
  }
  return false
}

/**
 * Inspects the DOM element under the cursor and any active text selection.
 */
export function inspectCursorTarget(target: EventTarget | null): CursorInspection {
  const element = target instanceof Element ? target : null
  const anchorDialog = element?.closest<HTMLDialogElement>('dialog[open]') ?? null
  const linkEl = element?.closest<HTMLAnchorElement>('a[href]') ?? null
  const imageEl = element?.closest<HTMLImageElement>('img') ?? null

  let editableEl: HTMLInputElement | HTMLTextAreaElement | HTMLElement | null = null
  let isTextInput = false
  let isReadOnly = false
  let selectedText = ''
  let hasEditableSelection = false

  if (element) {
    const inputCandidate = element.closest('input, textarea')
    if (inputCandidate && isEditableTextInput(inputCandidate)) {
      editableEl = inputCandidate
      isTextInput = true
      isReadOnly = inputCandidate.readOnly || inputCandidate.disabled
      const start = inputCandidate.selectionStart ?? 0
      const end = inputCandidate.selectionEnd ?? 0
      if (end > start) {
        selectedText = inputCandidate.value.slice(start, end)
        hasEditableSelection = true
      }
    } else {
      const contentEditable = element.closest<HTMLElement>('[contenteditable="true"], [contenteditable=""]')
      if (contentEditable) {
        editableEl = contentEditable
        isReadOnly = contentEditable.getAttribute('aria-readonly') === 'true'
      }
    }
  }

  if (!selectedText) {
    const winSel = window.getSelection()?.toString() ?? ''
    if (winSel.trim().length > 0) {
      selectedText = winSel.trim()
      if (editableEl) hasEditableSelection = true
    }
  }

  return {
    selectedText,
    editableEl,
    isTextInput,
    isReadOnly,
    hasEditableSelection,
    linkEl,
    imageEl,
    anchorDialog,
  }
}

/**
 * Clamps a context menu rectangle cleanly within the viewport.
 */
export function computeMenuPosition(
  x: number,
  y: number,
  menuWidth: number,
  menuHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 10,
): { left: number; top: number } {
  const maxLeft = Math.max(margin, viewportWidth - menuWidth - margin)
  const maxTop = Math.max(margin, viewportHeight - menuHeight - margin)
  const flipLeft = x + menuWidth + margin > viewportWidth && x - menuWidth >= margin
  const flipUp = y + menuHeight + margin > viewportHeight && y - menuHeight >= margin
  const rawLeft = flipLeft ? x - menuWidth : x
  const rawTop = flipUp ? y - menuHeight : y
  return {
    left: Math.round(Math.max(margin, Math.min(maxLeft, rawLeft))),
    top: Math.round(Math.max(margin, Math.min(maxTop, rawTop))),
  }
}

/**
 * Positions a flyout submenu next to its parent trigger item, flipping left or up when needed.
 */
export function computeSubmenuPosition(
  triggerRect: { left: number; right: number; top: number; bottom: number },
  submenuWidth: number,
  submenuHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 10,
  overlap = 4,
): { left: number; top: number; side: 'right' | 'left' } {
  const rightCandidate = triggerRect.right - overlap
  const leftCandidate = triggerRect.left - submenuWidth + overlap
  const fitsRight = rightCandidate + submenuWidth + margin <= viewportWidth
  const fitsLeft = leftCandidate >= margin
  const side: 'right' | 'left' = fitsRight || !fitsLeft ? 'right' : 'left'
  const rawLeft = side === 'right' ? rightCandidate : leftCandidate
  const maxLeft = Math.max(margin, viewportWidth - submenuWidth - margin)
  const left = Math.round(Math.max(margin, Math.min(maxLeft, rawLeft)))

  const maxTop = Math.max(margin, viewportHeight - submenuHeight - margin)
  const rawTop = triggerRect.top - 4
  const top = Math.round(Math.max(margin, Math.min(maxTop, rawTop)))
  return { left, top, side }
}

/**
 * Filters out empty groups and deduplicates group IDs while preserving order.
 */
export function mergeContextMenuGroups(
  groupLists: readonly (readonly ContextMenuGroup[])[],
): ContextMenuGroup[] {
  const result: ContextMenuGroup[] = []
  const seenIds = new Set<string>()
  for (const list of groupLists) {
    for (const group of list) {
      if (group.items.length === 0) continue
      const uniqueId = seenIds.has(group.id) ? `${group.id}-${result.length}` : group.id
      seenIds.add(uniqueId)
      result.push({ ...group, id: uniqueId })
    }
  }
  return result
}

export function truncateLabel(text: string, maxLen = 28): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= maxLen) return clean
  return `${clean.slice(0, Math.max(1, maxLen - 1))}…`
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall back to execCommand below
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

export async function readTextFromClipboard(): Promise<string | null> {
  try {
    if (navigator.clipboard?.readText) {
      return await navigator.clipboard.readText()
    }
  } catch {
    // Clipboard read permission may be denied
  }
  return null
}

/**
 * Inserts text into a standard input or textarea while triggering React's onChange.
 */
export function insertTextIntoInput(
  input: HTMLInputElement | HTMLTextAreaElement,
  text: string,
): void {
  const start = input.selectionStart ?? input.value.length
  const end = input.selectionEnd ?? input.value.length
  const nextValue = `${input.value.slice(0, start)}${text}${input.value.slice(end)}`
  const proto =
    input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  if (setter) setter.call(input, nextValue)
  else input.value = nextValue
  const caret = start + text.length
  input.focus()
  input.setSelectionRange(caret, caret)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

export function cutSelectionFromInput(input: HTMLInputElement | HTMLTextAreaElement): string {
  const start = input.selectionStart ?? 0
  const end = input.selectionEnd ?? 0
  if (end <= start) return ''
  const cut = input.value.slice(start, end)
  void copyTextToClipboard(cut)
  insertTextIntoInput(input, '')
  return cut
}

export const OPEN_PROJECT_SEARCH_EVENT = 'avps:open-search'

export function dispatchOpenProjectSearch(query?: string): void {
  window.dispatchEvent(new CustomEvent<{ query?: string }>(OPEN_PROJECT_SEARCH_EVENT, { detail: { query } }))
}
