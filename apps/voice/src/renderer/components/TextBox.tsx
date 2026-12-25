import type { ComponentProps, ReactElement } from 'react'

const HANGUL = /[가-힣]/

/**
 * A field for text of any length and any language, as high as what is in it. The styles do
 * that alone (`.vn-text-box`), so it stays right when the window or the letters change their size.
 */
export function TextBox({
  value,
  ...rest
}: Omit<ComponentProps<'textarea'>, 'value' | 'rows' | 'dir'> & { value: string }): ReactElement {
  return (
    <span
      className="vn-text-box"
      data-written={value || rest.placeholder}
      data-korean={HANGUL.test(value) || undefined}
    >
      {/* Without a letter it goes the way of the page, and so does what it says until then. */}
      <textarea
        spellCheck={false}
        {...rest}
        dir={value.trim() === '' ? undefined : 'auto'}
        rows={1}
        value={value}
      />
    </span>
  )
}
