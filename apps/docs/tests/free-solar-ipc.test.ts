// Solar Free's IPC under the app's AI switch: with AI features off, a window
// learns it is kept off by policy and turning on asks the service nothing.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  FREE_PARTNER_CONSENT_VERSION,
  FREE_PARTNER_IPC_CHANNELS,
  UPSTAGE_PRIVACY_URL,
  UPSTAGE_TERMS_URL,
} from '@genoffice/ai-provider/browser'
import { defaultAiSettings } from '@genoffice/ai-provider'
import { registerFreeSolarIpc } from '../src/main/free-solar-ipc'
import { withFreePartnerDataConsent } from '../src/main/ai-run'

const { handle, aiOn, enable, setDataConsent, setWithdrawalPending, clientDeps } = vi.hoisted(
  () => ({
    handle: vi.fn(),
    aiOn: { value: true },
    enable: vi.fn(),
    setDataConsent: vi.fn(),
    setWithdrawalPending: vi.fn(async (_pending: boolean) => undefined),
    clientDeps: { last: null as { onWithdrawalSettled?: () => void } | null },
  }),
)
const { openExternal } = vi.hoisted(() => ({
  openExternal: vi.fn(async (_url: string) => undefined),
}))
vi.mock('electron', () => ({
  ipcMain: { handle },
  shell: { openExternal },
  webContents: { getAllWebContents: () => [] },
}))
vi.mock('@genoffice/electron-utils', () => ({ safeExternalUrl: (url: string) => url }))
vi.mock('@genoffice/electron-utils/app-choice', () => ({ aiFeaturesOn: () => aiOn.value }))
vi.mock('@genoffice/ai-provider/free-partner', () => ({
  FreePartnerClient: class {
    constructor(deps: { onWithdrawalSettled?: () => void }) {
      clientDeps.last = deps
    }
    enable = enable
    setEnabled = async () => undefined
    refreshQuota = async () => undefined
    isEnabled = () => false
    disable = () => undefined
    setDataConsent = setDataConsent
    setWithdrawalPending = setWithdrawalPending
    status = () => ({ on: false, ready: false, busy: false })
  },
  checkUpstageKey: vi.fn(),
  createFreePartnerTokenFileStore: () => ({}),
  setFreePartnerClient: () => undefined,
}))

const call = (channel: string, input?: unknown) => {
  const found = handle.mock.calls.find(([name]) => name === channel)
  return found![1]({ sender: {} }, input)
}

const setOn = vi.fn()
const saveConsent = vi.fn()
const clearWithdrawal = vi.fn()
let stored = defaultAiSettings()

function register() {
  registerFreeSolarIpc({
    dataDir: 'unused',
    readSettings: () => stored,
    setOn,
    setDataConsent: saveConsent,
    clearWithdrawalPending: clearWithdrawal,
    writeSettings: () => true,
  })
}

describe('Solar Free IPC and the AI switch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    aiOn.value = true
    stored = defaultAiSettings()
    enable.mockResolvedValue({ ok: true })
    register()
  })

  it('with AI features off: the status says policy, and turning on asks the service nothing', async () => {
    aiOn.value = false
    await expect(call(FREE_PARTNER_IPC_CHANNELS.status, { refresh: false })).resolves.toEqual({
      on: false,
      ready: false,
      busy: false,
      policyOff: true,
    })
    const result = await call(FREE_PARTNER_IPC_CHANNELS.enable)
    expect(result).toMatchObject({ ok: false, code: 'unavailable', status: { policyOff: true } })
    expect(enable).not.toHaveBeenCalled()
    expect(setOn).not.toHaveBeenCalled()
  })

  it('with AI features on: no policy flag, and turning on stores the switch', async () => {
    const status = await call(FREE_PARTNER_IPC_CHANNELS.status, { refresh: false })
    expect(status).not.toHaveProperty('policyOff')
    const result = await call(FREE_PARTNER_IPC_CHANNELS.enable)
    expect(result.ok).toBe(true)
    expect(enable).toHaveBeenCalledOnce()
    expect(setOn).toHaveBeenCalledWith(true)
  })
})

describe('Solar Free IPC and the consent boxes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    handle.mockReset()
    aiOn.value = true
    stored = defaultAiSettings()
  })

  const at = '2026-12-11T00:00:00.000Z'
  /** the consent saver as docs-main has it, on a settings file kept in `stored` */
  const fileSaver = () => {
    saveConsent.mockImplementation((consent: { personal: boolean; use: boolean }) => {
      stored = withFreePartnerDataConsent(stored, consent, at)
      return stored.freePartnerDataConsent
    })
  }
  const withdrawalsAsked = () => setWithdrawalPending.mock.calls.filter(([on]) => on).length

  it('starts with both off when the file has none, the stored boxes under the current wording, and off under another', () => {
    register()
    expect(setDataConsent).toHaveBeenLastCalledWith({ personal: false, use: false }, undefined)
    handle.mockReset()
    stored = {
      ...defaultAiSettings(),
      freePartnerDataConsent: {
        personal: true,
        use: true,
        at,
        version: FREE_PARTNER_CONSENT_VERSION,
        agreedAt: at,
      },
    }
    register()
    expect(setDataConsent).toHaveBeenLastCalledWith({ personal: true, use: true }, at)
    handle.mockReset()
    stored = {
      ...defaultAiSettings(),
      freePartnerDataConsent: {
        personal: true,
        use: true,
        at,
        version: '2026-01-01',
        agreedAt: at,
      },
    }
    register()
    expect(setDataConsent).toHaveBeenLastCalledWith({ personal: false, use: false }, at)
    expect(withdrawalsAsked()).toBe(0)
  })

  it('saves the ticks and hands them to the client at once; anything odd reads as off', () => {
    fileSaver()
    register()
    call(FREE_PARTNER_IPC_CHANNELS.dataConsent, { personal: true, use: true })
    expect(saveConsent).toHaveBeenLastCalledWith({ personal: true, use: true })
    expect(setDataConsent).toHaveBeenLastCalledWith({ personal: true, use: true }, at)
    call(FREE_PARTNER_IPC_CHANNELS.dataConsent, { personal: 'yes', use: true })
    expect(saveConsent).toHaveBeenLastCalledWith({ personal: false, use: true })
    expect(setDataConsent).toHaveBeenLastCalledWith({ personal: false, use: true }, at)
  })

  it('asks for the withdrawal notice only when both were ticked and one goes off', () => {
    fileSaver()
    register()
    // never both: no notice
    call(FREE_PARTNER_IPC_CHANNELS.dataConsent, { personal: true, use: false })
    call(FREE_PARTNER_IPC_CHANNELS.dataConsent, { personal: false, use: false })
    expect(withdrawalsAsked()).toBe(0)
    // both, then one off: once
    call(FREE_PARTNER_IPC_CHANNELS.dataConsent, { personal: true, use: true })
    expect(withdrawalsAsked()).toBe(0)
    call(FREE_PARTNER_IPC_CHANNELS.dataConsent, { personal: true, use: false })
    expect(withdrawalsAsked()).toBe(1)
    expect(stored.freePartnerDataConsent?.withdrawalPending).toBe(true)
    // the client says the service took it: the file forgets it
    clientDeps.last!.onWithdrawalSettled!()
    expect(clearWithdrawal).toHaveBeenCalledOnce()
  })

  it('a pending withdrawal goes at start, but not while AI features are off', () => {
    stored = {
      ...defaultAiSettings(),
      freePartnerDataConsent: {
        personal: false,
        use: false,
        at,
        version: FREE_PARTNER_CONSENT_VERSION,
        withdrawnAt: at,
        withdrawalPending: true,
      },
    }
    register()
    expect(withdrawalsAsked()).toBe(1)
    handle.mockReset()
    setWithdrawalPending.mockClear()
    aiOn.value = false
    register()
    expect(withdrawalsAsked()).toBe(0)
  })

  it("opens Upstage's terms, or its privacy policy when asked, and nothing else", async () => {
    register()
    await call(FREE_PARTNER_IPC_CHANNELS.termsPage)
    await call(FREE_PARTNER_IPC_CHANNELS.termsPage, { page: 'privacy' })
    await call(FREE_PARTNER_IPC_CHANNELS.termsPage, { page: 'https://elsewhere.test/' })
    expect(openExternal.mock.calls.map(([url]) => url)).toEqual([
      UPSTAGE_TERMS_URL,
      UPSTAGE_PRIVACY_URL,
      UPSTAGE_TERMS_URL,
    ])
  })
})
