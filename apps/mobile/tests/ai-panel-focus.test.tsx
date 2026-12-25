import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { Sheet } from '../src/renderer/components/Sheet'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'

// Found on a device: opened from the text being edited, the AI panel gave the focus back to it
// when it made way for a change, so the keyboard came up over the change and typing replaced it.

let root: Root | null = null
afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

function closing(returnFocus: boolean): HTMLTextAreaElement {
  document.body.innerHTML = '<textarea></textarea><div id="app"></div>'
  const text = document.querySelector('textarea')!
  text.focus()
  root = createRoot(document.getElementById('app')!)
  const draw = (open: boolean, back: boolean) =>
    act(() =>
      root!.render(
        <MobileLocaleProvider lang="ko">
          <BackStackProvider>
            <Sheet open={open} title="AI" closeLabel="x" onClose={() => {}} returnFocus={back}>
              <p>answer</p>
            </Sheet>
          </BackStackProvider>
        </MobileLocaleProvider>,
      ),
    )
  draw(true, true)
  expect(document.activeElement).not.toBe(text)
  draw(false, returnFocus)
  return text
}

describe('the focus when the AI panel closes', () => {
  it('goes back to the text when the person closes the panel', () => {
    const text = closing(true)
    expect(document.activeElement).toBe(text)
  })

  it('stays out of the text when the panel closes to show a change', () => {
    const text = closing(false)
    expect(document.activeElement).not.toBe(text)
  })
})
