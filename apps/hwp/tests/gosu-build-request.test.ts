import { describe, expect, it } from 'vitest'

import { parseGosuBuildRequest } from '../src/shared/gosu-build'

describe('parseGosuBuildRequest', () => {
  it('takes a token, spec text and a picture map', () => {
    expect(
      parseGosuBuildRequest({ token: 'run-1', spec: '{}', images: { a: 'C:\\a.png' } }),
    ).toEqual({ ok: true, request: { token: 'run-1', spec: '{}', images: { a: 'C:\\a.png' } } })
  })

  it('defaults the picture map to empty', () => {
    expect(parseGosuBuildRequest({ token: 't', spec: '{}' })).toEqual({
      ok: true,
      request: { token: 't', spec: '{}', images: {} },
    })
  })

  it.each([
    null,
    'x',
    [],
    { spec: '{}' },
    { token: '', spec: '{}' },
    { token: 'x'.repeat(201), spec: '{}' },
    { token: 't', spec: {} },
    { token: 't', spec: '{}', images: [] },
    { token: 't', spec: '{}', images: { a: 3 } },
    { token: 't', spec: '{}', images: { a: '' } },
  ])('refuses %j', (raw) => {
    expect(parseGosuBuildRequest(raw).ok).toBe(false)
  })
})
