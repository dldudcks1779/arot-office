/**
 * The home has one way in per task (apps/mobile/DESIGN.md): new documents and Open file sit in the
 * create sheet behind [+]. The empty recent tab has no [+]; its [Create new] opens the same sheet
 * and its [Open file] opens the picker directly. These helpers press whichever the home shows.
 */
type Press = (element: Element | null) => unknown

const byId = (root: ParentNode, id: string): Element | null =>
  root.querySelector(`[data-testid="${id}"]`) ?? document.querySelector(`[data-testid="${id}"]`)

/** The element that opens the create sheet on this home: [+] or the empty state's [Create new]. */
export function createEntry(root: ParentNode): Element | null {
  return byId(root, 'home-fab') ?? byId(root, 'home-empty-create')
}

/** New document of the given card id (hwp, md, docx, …) through the create sheet. */
export async function pressNewDocument(root: ParentNode, id: string, press: Press): Promise<void> {
  await press(createEntry(root))
  await press(byId(root, `home-create-${id}`))
}

/** Open file: the empty state's own button, or the create sheet's row. */
export async function pressOpenFile(root: ParentNode, press: Press): Promise<void> {
  const direct = byId(root, 'home-empty-open')
  if (direct) {
    await press(direct)
    return
  }
  await press(createEntry(root))
  await press(byId(root, 'home-create-open-file'))
}
