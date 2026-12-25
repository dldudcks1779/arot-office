import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import type { HomeHost } from '../src/renderer/home/homeHost'
import { HomeCreateSheet } from '../src/renderer/home/frame/HomeCreateSheet'
import { ToolsTab } from '../src/renderer/home/ToolsTab'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { ScanEnvProvider } from '../src/renderer/tools/scan'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<{ root: Root; el: HTMLElement }> = []

function mount(node: React.ReactNode) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  roots.push({ root, el })
  act(() => {
    root.render(<MobileLocaleProvider lang="ko">{node}</MobileLocaleProvider>)
  })
  return el
}

afterEach(() => {
  for (const { root, el } of roots.splice(0)) {
    act(() => root.unmount())
    el.remove()
  }
})

describe('V2 document scan entry points', () => {
  it('shows Document Scan at the top of the [Tools] tab and opens ScanFlow', async () => {
    const client = {
      transport: { invoke: vi.fn(async () => ({ ok: true })), listen: async () => () => {} },
    } as unknown as MobileClient
    const host = {
      client,
      openSession: vi.fn(async () => {}),
      createNew: vi.fn(async () => {}),
      openSettings: vi.fn(),
      refreshHome: vi.fn(async () => {}),
      showToast: vi.fn(),
    } as unknown as HomeHost

    mount(
      <ScanEnvProvider
        value={{
          initialPhase: 'unavailable',
          initialFallback: 'noCamera',
        }}
      >
        <ToolsTab host={host} />
      </ScanEnvProvider>,
    )

    const scanBtn = document.querySelector<HTMLButtonElement>('[data-testid="pdf-tool-scan"]')
    expect(scanBtn).not.toBeNull()
    expect(scanBtn?.textContent).toContain('문서 스캔')

    // First group in the Tools list is the scan group.
    const groups = document.querySelectorAll('.pdf-tools-group')
    expect(groups[0]?.getAttribute('data-testid')).toBe('pdf-tools-scan-group')

    act(() => {
      scanBtn!.click()
    })
    const deadline = Date.now() + 5000
    while (!document.querySelector('[data-testid="scan-flow"]') && Date.now() < deadline) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 25))
      })
    }
    expect(document.querySelector('[data-testid="scan-flow"]')).not.toBeNull()
  })

  it('shows Document Scan in HomeCreateSheet only when pdfToolsReady is true', () => {
    const onOpenScan = vi.fn()
    const onClose = vi.fn()
    mount(
      <HomeCreateSheet
        open
        cards={[]}
        hwpFormat="hwpx"
        pdfToolsReady
        onClose={onClose}
        onCreate={vi.fn()}
        onOpenFile={vi.fn()}
        onOpenPdfTools={vi.fn()}
        onOpenScan={onOpenScan}
      />,
    )
    const scanAction = document.querySelector<HTMLButtonElement>('[data-testid="home-create-scan"]')
    expect(scanAction).not.toBeNull()
    act(() => {
      scanAction!.click()
    })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onOpenScan).toHaveBeenCalledTimes(1)

    // Unmount and render with pdfToolsReady=false (PDF tools hidden in Settings)
    for (const { root, el } of roots.splice(0)) {
      act(() => root.unmount())
      el.remove()
    }
    mount(
      <HomeCreateSheet
        open
        cards={[]}
        hwpFormat="hwpx"
        pdfToolsReady={false}
        onClose={vi.fn()}
        onCreate={vi.fn()}
        onOpenFile={vi.fn()}
        onOpenPdfTools={vi.fn()}
        onOpenScan={vi.fn()}
      />,
    )
    expect(document.querySelector('[data-testid="home-create-scan"]')).toBeNull()
  })
})
