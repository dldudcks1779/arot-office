/** The text selected inside `root`, as the page shows it; empty when the selection is elsewhere. */
export function selectedTextIn(root: Element): string {
  const selection = root.ownerDocument.defaultView?.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return ''
  return root.contains(selection.getRangeAt(0).commonAncestorContainer)
    ? selection.toString().trim()
    : ''
}
