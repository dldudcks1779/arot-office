// The "checking" notice with Stop goes when the wait ends, and only when it is the toast shown.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useToast, type ToastRequest } from '../src/renderer/components/Toast'
import { showRuleWait } from '../src/renderer/editors/sheets/grid/ruleWaitToast'

afterEach(() => {
  vi.useRealTimers()
})

describe('the "checking" notice', () => {
  it('is shown with Stop, again while the wait lasts, and taken down when it ends', () => {
    vi.useFakeTimers()
    const shown: ToastRequest[] = []
    const dismissed: string[] = []
    const stop = vi.fn()
    const hide = showRuleWait(
      {
        showToast: (input) => shown.push(input as ToastRequest),
        dismissToast: (id) => dismissed.push(id),
        translate: (key) => key,
      },
      'Checking',
      stop,
    )
    expect(shown).toHaveLength(1)
    expect(shown[0]!.action!.label).toBe('sheetsValidationStopWaiting')
    shown[0]!.action!.onPress()
    expect(stop).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(7_000)
    expect(shown).toHaveLength(2)
    hide()
    expect(dismissed).toEqual([shown[0]!.id])
    vi.advanceTimersByTime(30_000)
    expect(shown).toHaveLength(2)
  })

  it('is taken down only while it is the toast shown', () => {
    let toast: ReturnType<typeof useToast> | null = null
    function Probe() {
      toast = useToast()
      return null
    }
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    act(() => root.render(<Probe />))
    act(() => toast!.showToast({ id: 'wait', message: 'Checking' }))
    act(() => toast!.showToast({ message: 'Something else' }))
    act(() => toast!.dismissToast('wait'))
    expect(toast!.toast?.message).toBe('Something else')
    act(() => toast!.showToast({ id: 'wait', message: 'Checking' }))
    act(() => toast!.dismissToast('wait'))
    expect(toast!.toast).toBe(null)
    act(() => root.unmount())
  })
})
