/**
 * Above this length, inline Markdown view mode renders as plain text (`<pre>`) instead of building
 * tens of thousands of formatted DOM nodes synchronously on mobile WebView.
 */
export const LARGE_MARKDOWN_PREVIEW_CHARS = 256 * 1024

/**
 * Whether `text` has no visible characters (empty, whitespace-only, or NUL/invisible control bytes
 * such as a zero-filled `.txt` file). Prevents showing a blank canvas that looks like a broken view.
 */
export function isVisuallyEmptyText(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (
      code > 0x20 &&
      code !== 0x7f &&
      code !== 0xa0 &&
      code !== 0xfeff &&
      code !== 0x200b &&
      code !== 0x200c &&
      code !== 0x200d
    ) {
      return false
    }
  }
  return true
}
