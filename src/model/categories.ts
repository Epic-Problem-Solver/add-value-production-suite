import type { Category, Element } from './types'

/**
 * Industry breakdown categories from spec section 6.
 * Each letter is unique. Colour is a token name, never a hex value.
 * Sound uses U and special effects uses X so the one-letter codes do not collide.
 */
export const builtinCategoryDefs = [
  { id: 'builtin-cast', name: 'Cast', color: 'color-cat-cast', letter: 'C' },
  { id: 'builtin-background', name: 'Background', color: 'color-cat-background', letter: 'B' },
  { id: 'builtin-stunts', name: 'Stunts', color: 'color-cat-stunts', letter: 'S' },
  { id: 'builtin-vehicles', name: 'Vehicles', color: 'color-cat-vehicles', letter: 'V' },
  { id: 'builtin-props', name: 'Props', color: 'color-cat-props', letter: 'P' },
  { id: 'builtin-effects', name: 'Special effects', color: 'color-cat-effects', letter: 'X' },
  { id: 'builtin-wardrobe', name: 'Wardrobe', color: 'color-cat-wardrobe', letter: 'W' },
  { id: 'builtin-makeup', name: 'Makeup and hair', color: 'color-cat-makeup', letter: 'M' },
  { id: 'builtin-animals', name: 'Animals', color: 'color-cat-animals', letter: 'A' },
  { id: 'builtin-sound', name: 'Sound and music', color: 'color-cat-sound', letter: 'U' },
  { id: 'builtin-dressing', name: 'Set dressing', color: 'color-cat-dressing', letter: 'D' },
  { id: 'builtin-equipment', name: 'Special equipment', color: 'color-cat-equipment', letter: 'E' },
  { id: 'builtin-notes', name: 'Notes', color: 'color-cat-notes', letter: 'N' },
] as const

export function builtinCategories(): Category[] {
  return builtinCategoryDefs.map((item) => ({ ...item, builtin: true }))
}

/**
 * Animation breakdown categories (2D / 3D CG).
 * Keeps `builtin-cast` so Casting, Sides, and Script Tagger stay seamlessly linked.
 */
export const animationCategoryDefs = [
  { id: 'builtin-cast', name: 'Voice cast', color: 'color-cat-cast', letter: 'C' },
  { id: 'builtin-characters', name: 'Characters & rigs', color: 'color-cat-wardrobe', letter: 'R' },
  { id: 'builtin-environments', name: 'Environments & sets', color: 'color-cat-dressing', letter: 'S' },
  { id: 'builtin-props', name: 'Props', color: 'color-cat-props', letter: 'P' },
  { id: 'builtin-effects', name: 'FX & simulations', color: 'color-cat-effects', letter: 'X' },
  { id: 'builtin-background', name: 'Matte & backgrounds', color: 'color-cat-background', letter: 'B' },
  { id: 'builtin-sound', name: 'Sound and music', color: 'color-cat-sound', letter: 'U' },
  { id: 'builtin-cycles', name: 'Cycles & stock', color: 'color-cat-vehicles', letter: 'Y' },
  { id: 'builtin-notes', name: 'Notes', color: 'color-cat-notes', letter: 'N' },
] as const

/** Stop-motion breakdown categories (puppets, armatures, miniature sets, rigs). */
export const stopMotionCategoryDefs = [
  { id: 'builtin-cast', name: 'Voice cast', color: 'color-cat-cast', letter: 'C' },
  { id: 'builtin-characters', name: 'Puppets & armatures', color: 'color-cat-wardrobe', letter: 'R' },
  { id: 'builtin-environments', name: 'Miniature sets', color: 'color-cat-dressing', letter: 'S' },
  { id: 'builtin-props', name: 'Props & costumes', color: 'color-cat-props', letter: 'P' },
  { id: 'builtin-equipment', name: 'Camera & stage rigs', color: 'color-cat-equipment', letter: 'E' },
  { id: 'builtin-effects', name: 'Practical & comp FX', color: 'color-cat-effects', letter: 'X' },
  { id: 'builtin-sound', name: 'Sound and music', color: 'color-cat-sound', letter: 'U' },
  { id: 'builtin-notes', name: 'Notes', color: 'color-cat-notes', letter: 'N' },
] as const

export function animationCategories(mode: 'animation' | 'stop-motion' = 'animation'): Category[] {
  const defs = mode === 'stop-motion' ? stopMotionCategoryDefs : animationCategoryDefs
  return defs.map((item) => ({ ...item, builtin: true }))
}

export function firstLetter(name: string): string {
  const match = /\p{L}/u.exec(name)
  return (match?.[0] ?? 'X').toUpperCase()
}

/** First letter of the name, or the next free A–Z letter. */
export function unusedLetter(name: string, used: readonly string[]): string {
  const taken = new Set(used.map((letter) => letter.toUpperCase()))
  const first = firstLetter(name)
  if (!taken.has(first)) return first
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    if (!taken.has(letter)) return letter
  }
  return first
}

/** Next unused built-in pastel. Repeats the last pastel once every colour is in use. */
export function unusedColor(used: readonly string[]): string {
  const taken = new Set(used)
  const free = builtinCategoryDefs.find((item) => !taken.has(item.color))
  return free?.color ?? 'color-cat-notes'
}

/**
 * Fold imported categories into ones the project already has, matching on name.
 * Elements keep every category, including several at once.
 */
export function adoptImported(
  existing: readonly Category[],
  incoming: readonly Category[],
  elements: readonly Element[],
): { categories: Category[]; elements: Element[] } {
  const byName = new Map(existing.map((category) => [category.name.trim().toLowerCase(), category.id]))
  const remap = new Map<string, string>()
  const categories: Category[] = []
  for (const category of incoming) {
    const key = category.name.trim().toLowerCase()
    const match = byName.get(key)
    if (match) {
      remap.set(category.id, match)
      continue
    }
    categories.push(category)
    byName.set(key, category.id)
  }
  return {
    categories,
    elements: elements.map((element) => ({
      ...element,
      categoryIds: element.categoryIds.map((categoryId) => remap.get(categoryId) ?? categoryId),
    })),
  }
}
