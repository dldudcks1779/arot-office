import { describe, expect, it } from 'vitest'
import { failureOf } from '../src/main/voice-tool'

describe('what the sound tool says when it fails', () => {
  it('is its last line, also after a warning of its own', () => {
    expect(failureOf('{"error":"in-use","message":"held"}\n')).toBe('in-use')
    expect(failureOf('session: a part was cut short\r\n{"error":"locked"}\r\n')).toBe('locked')
  })

  it('that is not an answer is no failure with a name', () => {
    expect(() => failureOf('it broke\n')).toThrow()
    expect(() => failureOf('')).toThrow()
  })
})
