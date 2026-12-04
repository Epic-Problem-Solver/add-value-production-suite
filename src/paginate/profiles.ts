// Adapted from ifrost/afterwriting-labs/js/utils/print-profiles.js at 9ce868c8d047eccfab6d88333af1ed3148569687. MIT. Copyright (c) 2015-2020 Piotr Jamróz.
// Line widths and lines per page only. Profile colours are not copied.

export interface PrintProfile {
  id: 'letter' | 'a4'
  linesPerPage: number
  sceneHeading: number
  action: number
  character: number
  parenthetical: number
  dialogue: number
  transition: number
}

/** US Letter. 55 lines, action width 61. */
export const letterProfile: PrintProfile = {
  id: 'letter',
  linesPerPage: 55,
  sceneHeading: 61,
  action: 61,
  character: 33,
  parenthetical: 26,
  dialogue: 36,
  transition: 61,
}

/** A4. 57 lines, action width 58. */
export const a4Profile: PrintProfile = {
  id: 'a4',
  linesPerPage: 57,
  sceneHeading: 58,
  action: 58,
  character: 33,
  parenthetical: 26,
  dialogue: 36,
  transition: 58,
}

export function profileForPaper(paper: 'letter' | 'a4'): PrintProfile {
  return paper === 'a4' ? a4Profile : letterProfile
}
