import { LANGS } from '@genoffice/i18n'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import {
  BUNDLED_DOCUMENT_FONT_NAMES,
  documentFontChoices,
  fontChoiceStrings,
} from '../src/renderer/assets/fonts/fontChoices'
import { FontChoices } from '../src/renderer/ds/FontChoices'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('mobile font choices', () => {
  it('lists a current document name, bundled names and existing choices without exact duplicates', () => {
    const current = 'Custom Face'
    const bundled = BUNDLED_DOCUMENT_FONT_NAMES[0]
    const choices = documentFontChoices(current, [current, 'Georgia', bundled])
    expect(choices.map(({ value }) => value)).toEqual([
      current,
      ...BUNDLED_DOCUMENT_FONT_NAMES,
      'Georgia',
    ])
    expect(choices[0]).toMatchObject({ label: current, previewFamily: '"Custom Face", sans-serif' })
  })

  it('keeps punctuation inside a quoted CSS font name', () => {
    const name = 'A"B\\C'
    expect(documentFontChoices(name)[0]).toMatchObject({
      value: name,
      previewFamily: '"A\\"B\\\\C", sans-serif',
    })
  })

  it('provides a nonempty set of choice labels in every mobile language', () => {
    for (const lang of LANGS) {
      expect(Object.keys(fontChoiceStrings(lang))).toEqual([
        'font',
        'defaultFont',
        'mixed',
        'displayFont',
      ])
      expect(Object.values(fontChoiceStrings(lang)).every(Boolean)).toBe(true)
    }
  })

  it('moves keyboard focus without changing the chosen font until the user presses a choice', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    const onChange = vi.fn()
    try {
      act(() =>
        root.render(
          <FontChoices
            label="Font"
            options={[
              { value: 'inherit', label: 'Default' },
              { value: 'arial', label: 'Arial', previewFamily: 'Arial, sans-serif' },
            ]}
            value="inherit"
            onChange={onChange}
          />,
        ),
      )
      const [first, second] = host.querySelectorAll<HTMLButtonElement>('button')
      expect(host.querySelector('[role="radiogroup"]')?.getAttribute('aria-label')).toBe('Font')
      expect(first.getAttribute('aria-checked')).toBe('true')
      expect(first.querySelector('[aria-hidden="true"]')).toBeNull()
      expect(second.querySelector('[aria-hidden="true"]')?.textContent).toBe('가나다 Aa')
      act(() => {
        first.focus()
        first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
      })
      expect(document.activeElement).toBe(second)
      expect(onChange).not.toHaveBeenCalled()
      act(() => second.click())
      expect(onChange).toHaveBeenCalledWith('arial')
    } finally {
      act(() => root.unmount())
      host.remove()
    }
  })
})
