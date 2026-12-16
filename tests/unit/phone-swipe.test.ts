import { describe, expect, it } from 'vitest'
import {
  PHONE_SWIPE_EDGE_GUARD_PX,
  PHONE_SWIPE_MIN_DISTANCE_PX,
  resolvePhoneDrawerSwipe,
} from '../../src/ui/phone-swipe'

const VIEWPORT = 390

describe('resolvePhoneDrawerSwipe', () => {
  it('opens the left nav drawer when swiping right from the center of the screen', () => {
    expect(
      resolvePhoneDrawerSwipe({
        startX: 195,
        startY: 400,
        endX: 195 + PHONE_SWIPE_MIN_DISTANCE_PX + 20,
        endY: 408,
        viewportWidth: VIEWPORT,
        currentDrawer: 'none',
      }),
    ).toBe('nav')
  })

  it('opens the right details drawer when swiping left from the center of the screen', () => {
    expect(
      resolvePhoneDrawerSwipe({
        startX: 195,
        startY: 400,
        endX: 195 - PHONE_SWIPE_MIN_DISTANCE_PX - 20,
        endY: 394,
        viewportWidth: VIEWPORT,
        currentDrawer: 'none',
      }),
    ).toBe('details')
  })

  it('ignores edge-originated swipes when opening drawers so OS/browser nav is never intercepted', () => {
    // Left edge swipe right (iOS/Android back gesture zone)
    expect(
      resolvePhoneDrawerSwipe({
        startX: PHONE_SWIPE_EDGE_GUARD_PX - 8,
        startY: 400,
        endX: 180,
        endY: 400,
        viewportWidth: VIEWPORT,
        currentDrawer: 'none',
      }),
    ).toBeNull()

    // Right edge swipe left (iOS/Android forward/back gesture zone)
    expect(
      resolvePhoneDrawerSwipe({
        startX: VIEWPORT - PHONE_SWIPE_EDGE_GUARD_PX + 8,
        startY: 400,
        endX: 210,
        endY: 400,
        viewportWidth: VIEWPORT,
        currentDrawer: 'none',
      }),
    ).toBeNull()
  })

  it('closes an open drawer when swiping in the opposite direction from anywhere', () => {
    expect(
      resolvePhoneDrawerSwipe({
        startX: 220,
        startY: 350,
        endX: 120,
        endY: 355,
        viewportWidth: VIEWPORT,
        currentDrawer: 'nav',
      }),
    ).toBe('none')

    expect(
      resolvePhoneDrawerSwipe({
        startX: 170,
        startY: 350,
        endX: 270,
        endY: 355,
        viewportWidth: VIEWPORT,
        currentDrawer: 'details',
      }),
    ).toBe('none')
  })

  it('rejects short nudges and vertical/diagonal scrolls', () => {
    // Too short
    expect(
      resolvePhoneDrawerSwipe({
        startX: 195,
        startY: 400,
        endX: 195 + PHONE_SWIPE_MIN_DISTANCE_PX - 10,
        endY: 400,
        viewportWidth: VIEWPORT,
        currentDrawer: 'none',
      }),
    ).toBeNull()

    // Mostly vertical scroll
    expect(
      resolvePhoneDrawerSwipe({
        startX: 195,
        startY: 400,
        endX: 260,
        endY: 465,
        viewportWidth: VIEWPORT,
        currentDrawer: 'none',
      }),
    ).toBeNull()
  })
})
