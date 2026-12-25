import { describe, expect, it } from 'vitest'
import { DocumentPassword } from '../src/document-password'

describe('document open password', () => {
  it('reports only protection and pending state', () => {
    const password = new DocumentPassword()
    expect(password.request('new')).toEqual({
      protected: false,
      pending: true,
      willProtect: true,
    })
    password.commit(password.snapshot(true))
    expect(password.status).toEqual({ protected: true, pending: false, willProtect: true })
  })

  it('keeps the disk password until a manual save succeeds', () => {
    const password = new DocumentPassword('original')
    password.request('new')
    const original = password.snapshot(false)
    expect(original.password).toBe('original')
    expect(password.snapshot(true).password).toBe('new')
    password.commit(original)
    expect(password.snapshot(false).password).toBe('original')
    expect(password.status.pending).toBe(true)
  })

  it('keeps a newer removal pending when an earlier change finishes', () => {
    const password = new DocumentPassword('original')
    password.request('new')
    const save = password.snapshot(true)
    password.request(null)
    password.commit(save)
    expect(password.snapshot(false).password).toBe('new')
    expect(password.status).toEqual({ protected: true, pending: true, willProtect: false })
    password.commit(password.snapshot(true))
    expect(password.snapshot(false).password).toBe(null)
    expect(password.status).toEqual({ protected: false, pending: false, willProtect: false })
  })
})
