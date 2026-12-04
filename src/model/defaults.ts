export const FORMAT_VERSION = 1 as const

/**
 * Letter body length from the afterwriting letter print profile (55).
 * The A4 profile uses 57. Step 2.6 ports both profiles. New projects use the
 * letter number because US Letter is the spec default.
 */
export const DEFAULT_LINES_PER_PAGE = 55

/**
 * Documented default. The spec names this field and does not give a number.
 * Twelve hours is one shoot day.
 */
export const DEFAULT_DAY_LENGTH_HOURS = 12

/**
 * Documented default. The estimator copy describes a pace of 6 to 8 pages a
 * day. This is 8 pages, the top of that range. One page is 8 eighths.
 */
export const DEFAULT_EIGHTHS_PER_DAY = 64

export function deviceTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    return zone || 'UTC'
  } catch {
    return 'UTC'
  }
}
