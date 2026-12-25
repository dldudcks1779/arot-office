/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FREE_PARTNER_ID, defaultAiSettings } from '@genoffice/ai-provider'
import type { AiSettings } from '@genoffice/ai-provider'
import { AiModelPicker, type AiModelPickerBridge } from '../src/AiModelPicker'

const settings = (): AiSettings => ({
  ...defaultAiSettings(),
  provider: FREE_PARTNER_ID,
  freePartnerOn: true,
})

describe('the model chip on free Solar', () => {
  let host: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  })

  it('names free Solar in the screen language, not its wire model name', async () => {
    const bridge: AiModelPickerBridge = {
      getSettings: async () => settings(),
      setSettings: async () => undefined,
    }
    await act(async () => {
      root.render(createElement(AiModelPicker, { bridge, lang: 'ko', subscriptionStatuses: {} }))
    })
    const chip = host.querySelector<HTMLButtonElement>('.ai-model-chip')!
    expect(chip.textContent).toContain('Solar Free')
    expect(chip.textContent).not.toContain('solar-free')
    act(() => chip.click())
    const rows = [...host.querySelectorAll('.ai-model-item-text')].map((el) => el.textContent)
    expect(rows).toContain('Solar Free')
    expect(rows).not.toContain('solar-free')
  })
})
