import { describe, expect, it } from 'vitest'
import { emailProblem, phoneProblem } from '../../src/contacts/check'
import { copy } from '../../src/ui/copy'

describe('contact fields', () => {
  it('accepts an international number and rejects a short or lettered one', () => {
    expect(phoneProblem('')).toBeNull()
    expect(phoneProblem('   ')).toBeNull()
    expect(phoneProblem('+44 20 7946 0958')).toBeNull()
    expect(phoneProblem('+81 3-1234-5678')).toBeNull()
    expect(phoneProblem('(555) 010-1234')).toBeNull()
    expect(phoneProblem('555.010.1234')).toBeNull()
    expect(phoneProblem('00442079460958')).toBeNull()
    expect(phoneProblem('+123456789012345')).toBeNull()
    expect(phoneProblem('call me')).toBe(copy.invalidPhone)
    expect(phoneProblem('123')).toBe(copy.invalidPhone)
    expect(phoneProblem('+1234567')).toBe(copy.invalidPhone)
    expect(phoneProblem('1234567890123456')).toBe(copy.invalidPhone)
  })

  it('accepts an email and rejects one without a domain', () => {
    expect(emailProblem('')).toBeNull()
    expect(emailProblem(' ada@example.com ')).toBeNull()
    expect(emailProblem('a@b.c')).toBeNull()
    expect(emailProblem('not-an-email')).toBe(copy.invalidEmail)
    expect(emailProblem('a@b')).toBe(copy.invalidEmail)
    expect(emailProblem('a@@b.c')).toBe(copy.invalidEmail)
  })
})
