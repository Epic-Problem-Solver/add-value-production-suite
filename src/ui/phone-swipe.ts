export type PhoneDrawerState = 'none' | 'nav' | 'details'

/**
 * Margin along the left and right edges of the viewport reserved for
 * OS / browser edge-swipe navigation (iOS Safari back/forward, Android
 * system gesture nav). Swipes that open a drawer must begin in the
 * center region inside these margins.
 */
export const PHONE_SWIPE_EDGE_GUARD_PX = 32

/** Minimum horizontal travel (px) required to trigger a drawer swipe. */
export const PHONE_SWIPE_MIN_DISTANCE_PX = 56

/** Maximum vertical drift (px) allowed during a horizontal drawer swipe. */
export const PHONE_SWIPE_MAX_VERTICAL_PX = 72

/** Required ratio of horizontal to vertical movement so vertical scrolls never trigger drawers. */
export const PHONE_SWIPE_HORIZONTAL_RATIO = 1.5

export interface PhoneSwipeInput {
  startX: number
  startY: number
  endX: number
  endY: number
  viewportWidth: number
  currentDrawer: PhoneDrawerState
}

/**
 * Resolves the next phone drawer state for a completed single-finger touch gesture,
 * or returns `null` when the gesture should not change the drawer state.
 *
 * - Opening a drawer works from the center of the screen (excluding the left/right
 *   edge-navigation guard zones) so it never competes with browser/OS back-forward swipes.
 * - Closing an open drawer works from anywhere on screen.
 */
export function resolvePhoneDrawerSwipe(input: PhoneSwipeInput): PhoneDrawerState | null {
  const { startX, startY, endX, endY, viewportWidth, currentDrawer } = input
  const dx = endX - startX
  const absDx = Math.abs(dx)
  const absDy = Math.abs(endY - startY)

  if (absDx < PHONE_SWIPE_MIN_DISTANCE_PX) return null
  if (absDy > PHONE_SWIPE_MAX_VERTICAL_PX) return null
  if (absDy > 0 && absDx < absDy * PHONE_SWIPE_HORIZONTAL_RATIO) return null

  const inCenterZone =
    startX >= PHONE_SWIPE_EDGE_GUARD_PX && startX <= viewportWidth - PHONE_SWIPE_EDGE_GUARD_PX

  if (dx > 0) {
    if (currentDrawer === 'details') return 'none'
    if (currentDrawer === 'none' && inCenterZone) return 'nav'
    return null
  }

  if (currentDrawer === 'nav') return 'none'
  if (currentDrawer === 'none' && inCenterZone) return 'details'
  return null
}

/**
 * Returns true if the touch started on an interactive drag/draw surface, slider,
 * open modal dialog, or element that explicitly owns touch gestures (`touch-action: none`).
 */
export function shouldIgnorePhoneSwipeTarget(target: EventTarget | null, boundary: HTMLElement | null): boolean {
  if (!(target instanceof Element)) return false
  if (document.querySelector('dialog[open]')) return true
  if (target.closest('dialog, canvas, input[type="range"], [data-swipe-ignore]')) return true

  let node: Element | null = target
  while (node && node !== boundary) {
    if (node instanceof HTMLElement) {
      const touchAction = window.getComputedStyle(node).touchAction
      if (touchAction === 'none' || touchAction === 'pan-x') return true
    }
    node = node.parentElement
  }
  return false
}

export interface HorizontalScrollSnapshot {
  element: HTMLElement
  scrollLeft: number
}

/**
 * Captures the initial `scrollLeft` of any horizontally scrollable ancestors so we can
 * cancel the drawer swipe if the user actually scrolled a wide table, strip, or timeline.
 */
export function captureHorizontalScrollAncestors(
  target: EventTarget | null,
  boundary: HTMLElement | null,
): HorizontalScrollSnapshot[] {
  if (!(target instanceof Element)) return []
  const snapshots: HorizontalScrollSnapshot[] = []
  let node: Element | null = target
  while (node && node !== boundary) {
    if (node instanceof HTMLElement && node.scrollWidth > node.clientWidth + 2) {
      const overflowX = window.getComputedStyle(node).overflowX
      if (overflowX === 'auto' || overflowX === 'scroll') {
        snapshots.push({ element: node, scrollLeft: node.scrollLeft })
      }
    }
    node = node.parentElement
  }
  return snapshots
}

export function didHorizontalScrollChange(snapshots: HorizontalScrollSnapshot[]): boolean {
  return snapshots.some(({ element, scrollLeft }) => Math.abs(element.scrollLeft - scrollLeft) > 2)
}
