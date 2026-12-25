import { describe, expect, it, vi } from 'vitest'
import {
  INPUT_ACCESS_COMMAND,
  readInputAccess,
  UNKNOWN_INPUT_ACCESS,
} from '@genoffice/mobile-bridge/input-access'
import type { MobileClient } from '../src/transport'

function clientReturning(answer: () => Promise<unknown>) {
  const invoke = vi.fn((_command: string, _args?: Record<string, unknown>) => answer())
  return { client: { transport: { invoke } } as unknown as MobileClient, invoke }
}

describe('readInputAccess', () => {
  it('asks the one native command, without arguments', async () => {
    const { client, invoke } = clientReturning(async () => ({
      screenReader: true,
      hardwareKeyboard: false,
    }))
    await expect(readInputAccess(client)).resolves.toEqual({
      screenReader: true,
      hardwareKeyboard: false,
    })
    expect(INPUT_ACCESS_COMMAND).toBe('mobile_input_access')
    expect(invoke.mock.calls).toEqual([['mobile_input_access', undefined]])
  })

  it('keeps unknown apart from false', async () => {
    const answer = { screenReader: null, hardwareKeyboard: false }
    const { client } = clientReturning(async () => answer)
    await expect(readInputAccess(client)).resolves.toEqual(answer)
  })

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a string', 'true'],
    ['an empty object', {}],
    ['wrong value types', { screenReader: 1, hardwareKeyboard: 'yes' }],
  ])('reads %s as unknown', async (_name, answer) => {
    const { client } = clientReturning(async () => answer)
    await expect(readInputAccess(client)).resolves.toEqual(UNKNOWN_INPUT_ACCESS)
  })

  it('never throws: a rejection, a throwing transport, and no transport are unknown', async () => {
    const rejecting = clientReturning(async () => {
      throw new Error('command not found')
    })
    await expect(readInputAccess(rejecting.client)).resolves.toEqual(UNKNOWN_INPUT_ACCESS)
    const throwing = clientReturning(() => {
      throw new Error('sync')
    })
    await expect(readInputAccess(throwing.client)).resolves.toEqual(UNKNOWN_INPUT_ACCESS)
    await expect(readInputAccess({} as MobileClient)).resolves.toEqual(UNKNOWN_INPUT_ACCESS)
  })
})
