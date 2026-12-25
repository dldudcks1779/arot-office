// Free Solar's switch as the settings file keeps it: turning on selects it,
// turning off puts a selection of it back to auto, and nothing else moves.
import { describe, expect, it } from 'vitest'
import { FREE_PARTNER_ID, normalizeAiSettings } from '@genoffice/ai-provider'
import { FREE_PARTNER_CONSENT_VERSION } from '@genoffice/ai-provider/browser'
import {
  withFreePartnerDataConsent,
  withFreePartnerOn,
  withoutFreePartnerWithdrawal,
} from '../src/main/ai-run'

describe('withFreePartnerOn', () => {
  it('turning on stores the switch and makes it the AI in use', () => {
    const next = withFreePartnerOn({ provider: 'openai', providers: {} }, true)
    expect(next.freePartnerOn).toBe(true)
    expect(next.provider).toBe(FREE_PARTNER_ID)
  })

  it('turning off removes the switch and puts its selection back to auto', () => {
    const on = withFreePartnerOn({ providers: {} }, true)
    const off = withFreePartnerOn(on, false)
    expect(off.freePartnerOn).toBeUndefined()
    expect(off.provider).toBe('auto')
    expect(normalizeAiSettings(off).freePartnerOn).toBeUndefined()
  })

  it('turning off leaves another selection alone', () => {
    const off = withFreePartnerOn({ provider: 'openai', providers: {}, freePartnerOn: true }, false)
    expect(off.provider).toBe('openai')
  })

  it('never writes a token into the settings', () => {
    const on = withFreePartnerOn({ providers: {} }, true)
    expect(on.providers[FREE_PARTNER_ID]).toEqual({ apiKey: '', model: 'solar-free' })
  })
})

describe('withFreePartnerDataConsent', () => {
  const at = '2026-12-11T01:02:03.000Z'
  const later = '2026-12-12T00:00:00.000Z'

  it('a tick stores the boxes, the time, the wording version and when it was agreed', () => {
    const next = withFreePartnerDataConsent(
      { provider: 'openai', providers: {} },
      { personal: true, use: false },
      at,
    )
    const record = {
      personal: true,
      use: false,
      at,
      version: FREE_PARTNER_CONSENT_VERSION,
      agreedAt: at,
    }
    expect(next.freePartnerDataConsent).toEqual(record)
    expect(next.provider).toBe('openai')
    expect(normalizeAiSettings(next).freePartnerDataConsent).toEqual(record)
  })

  it('a withdrawal is kept as both off, with when it was withdrawn and what was agreed before', () => {
    const on = withFreePartnerDataConsent({ providers: {} }, { personal: true, use: true }, at)
    const off = withFreePartnerDataConsent(on, { personal: false, use: false }, later)
    expect(off.freePartnerDataConsent).toEqual({
      personal: false,
      use: false,
      at: later,
      version: FREE_PARTNER_CONSENT_VERSION,
      agreedAt: at,
      withdrawnAt: later,
      withdrawalPending: true,
    })
    // once the service took the notice, the file forgets it and keeps the rest
    expect(withoutFreePartnerWithdrawal(off).freePartnerDataConsent).toEqual({
      personal: false,
      use: false,
      at: later,
      version: FREE_PARTNER_CONSENT_VERSION,
      agreedAt: at,
      withdrawnAt: later,
    })
  })

  it('ticking the second box later moves the agreed time; the same boxes again move nothing but the time', () => {
    const one = withFreePartnerDataConsent({ providers: {} }, { personal: false, use: true }, at)
    const both = withFreePartnerDataConsent(one, { personal: true, use: true }, later)
    expect(both.freePartnerDataConsent?.agreedAt).toBe(later)
    expect(both.freePartnerDataConsent?.withdrawnAt).toBeUndefined()
    const again = withFreePartnerDataConsent(
      both,
      { personal: true, use: true },
      '2026-12-13T00:00:00Z',
    )
    expect(again.freePartnerDataConsent?.agreedAt).toBe(later)
  })

  it('a stored record that is malformed keeps only well-formed parts', () => {
    const read = normalizeAiSettings({
      providers: {},
      freePartnerDataConsent: { personal: true, use: true, version: 7, agreedAt: 'x'.repeat(41) },
    })
    expect(read.freePartnerDataConsent).toEqual({ personal: true, use: true })
  })
})
