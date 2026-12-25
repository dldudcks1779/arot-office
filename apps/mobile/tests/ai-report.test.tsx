// Reporting an AI answer (Google Play's AI-Generated Content policy): the sheet
// sends only on [Send], and the answer itself only when its box is ticked.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MobileAiReport } from '@genoffice/mobile-bridge/ai-bridge'
import { reportModelLabel } from '../src/renderer/ai/AiReportHost'
import { AiReportSheet } from '../src/renderer/ai/AiReportSheet'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { ko as aiKo } from '../src/renderer/i18n/ai/ko'
import { BackStackProvider } from '../src/renderer/shell/backStack'

const roots: Root[] = []
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount())
  document.body.innerHTML = ''
})

const byTestId = <T extends HTMLElement>(id: string) =>
  document.querySelector<T>(`[data-testid="${id}"]`)
const click = async (id: string) => {
  await act(async () => byTestId(id)!.click())
}

async function mount(onSend: (report: MobileAiReport) => Promise<void>) {
  const div = document.createElement('div')
  document.body.appendChild(div)
  const root = createRoot(div)
  roots.push(root)
  await act(async () => {
    root.render(
      <MobileLocaleProvider lang="ko">
        <BackStackProvider>
          <AiReportSheet
            answer="the answer"
            appVersion="0.1.0"
            os="Android 16"
            model="openrouter / some:free"
            onSend={onSend}
            onClose={() => {}}
          />
        </BackStackProvider>
      </MobileLocaleProvider>,
    )
  })
}

describe('reporting an AI answer', () => {
  it('sends nothing before Send, and leaves the answer out by default', async () => {
    const onSend = vi.fn(async (_report: MobileAiReport) => {})
    await mount(onSend)
    expect(byTestId('ai-report-sends')!.textContent).not.toContain('the answer')
    await click('ai-report-reason-harmful')
    expect(onSend).not.toHaveBeenCalled()
    await click('ai-report-send')
    expect(onSend).toHaveBeenCalledTimes(1)
    expect(onSend.mock.calls[0]![0]).toEqual({
      reason: 'harmful',
      appVersion: '0.1.0',
      os: 'Android 16',
      model: 'openrouter / some:free',
    })
    expect(byTestId('ai-report-sent')!.textContent).toBe(aiKo.aiReportSent)
  })

  it('shows and sends the answer only when its box is ticked', async () => {
    const onSend = vi.fn(async (_report: MobileAiReport) => {})
    await mount(onSend)
    await click('ai-report-attach')
    expect(byTestId('ai-report-sends')!.textContent).toContain('the answer')
    await click('ai-report-send')
    expect(onSend.mock.calls[0]![0].answer).toBe('the answer')
  })

  it('keeps the sheet open and says so when sending fails', async () => {
    const onSend = vi.fn(async () => {
      throw new Error('offline')
    })
    await mount(onSend)
    await click('ai-report-send')
    expect(byTestId('ai-report-failed')!.textContent).toBe(aiKo.aiReportFailed)
    expect(byTestId('ai-report-sent')).toBeNull()
    expect(byTestId<HTMLButtonElement>('ai-report-send')!.disabled).toBe(false)
  })

  it('does not name the model of a self-hosted server', () => {
    expect(reportModelLabel({ provider: 'custom', model: 'private-name' })).toBe('custom')
    expect(reportModelLabel({ provider: 'openai', model: 'm' })).toBe('openai / m')
    expect(reportModelLabel(null)).toBe('')
  })
})
