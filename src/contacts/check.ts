const invalidPhone = 'This phone number is not valid.'
const invalidEmail = 'This email is not valid.'

export function phoneProblem(value: string): string | null {
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  const compact = trimmed.replace(/[\s().-]/g, '')
  const digits = compact.startsWith('+') ? compact.slice(1) : compact
  if (!/^\+?[0-9]+$/.test(compact) || digits.length < 8 || digits.length > 15) return invalidPhone
  return null
}

export function emailProblem(value: string): string | null {
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return invalidEmail
  return null
}
