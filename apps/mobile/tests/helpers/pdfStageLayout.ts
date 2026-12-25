// Structural checks for the PDF stage layout (invariant I1) in jsdom.
//
// jsdom does no layout, so these helpers look at structure instead of pixels:
// - `stageItemsAbovePages` reports what the stage renders before the page scroll
//   area (`.m-pdf-scroll`) in the stage's column. The stage is a flex column, so an
//   item placed after the pages in the DOM can still show above them through CSS
//   `order`; callers that load the CSS pass `orderOf` to account for it.
// - `spyScrollTop` records every write to the scroll area's `scrollTop`, so a test can
//   check that an action did not move the pages.
// The helpers assert nothing themselves; each test decides what is allowed.

export const PDF_STAGE_SELECTOR = '[data-testid="pdf-stage"], .m-pdf-stage'
export const PDF_SCROLL_SELECTOR = '.m-pdf-scroll'

export interface StageItem {
  readonly element: HTMLElement
  readonly testId: string | null
  readonly className: string
  /** Where the item sits in the DOM relative to the branch holding the pages. */
  readonly domPosition: 'before' | 'after'
  /** The CSS `order` used to place it (see `orderOf`). */
  readonly order: number
}

export interface StageLayoutOptions {
  /**
   * The flex `order` of a stage item. Defaults to the inline/computed style, which is
   * 0 in jsdom unless the test injected the stylesheet.
   */
  readonly orderOf?: (element: HTMLElement) => number
}

const defaultOrderOf = (element: HTMLElement): number => {
  const raw =
    element.style.order || element.ownerDocument.defaultView?.getComputedStyle(element).order
  const n = Number.parseInt(raw ?? '', 10)
  return Number.isFinite(n) ? n : 0
}

/** The stage and the page scroll area inside `container`; throws when either is missing. */
export function pdfStageParts(container: ParentNode): { stage: HTMLElement; scroll: HTMLElement } {
  const stage = container.querySelector<HTMLElement>(PDF_STAGE_SELECTOR)
  if (!stage) throw new Error('no PDF stage rendered')
  const scroll = stage.querySelector<HTMLElement>(PDF_SCROLL_SELECTOR)
  if (!scroll) throw new Error('no page scroll area (.m-pdf-scroll) in the PDF stage')
  return { stage, scroll }
}

/** Every direct child of the stage except the one holding the pages, in DOM order. */
export function stageItems(container: ParentNode, options: StageLayoutOptions = {}): StageItem[] {
  const { stage, scroll } = pdfStageParts(container)
  const orderOf = options.orderOf ?? defaultOrderOf
  const children = Array.from(stage.children) as HTMLElement[]
  const pagesBranch = children.find((child) => child.contains(scroll))!
  const pagesIndex = children.indexOf(pagesBranch)
  return children
    .filter((child) => child !== pagesBranch)
    .map((element) => ({
      element,
      testId: element.getAttribute('data-testid'),
      className: element.className,
      domPosition: children.indexOf(element) < pagesIndex ? 'before' : 'after',
      order: orderOf(element),
    }))
}

/**
 * The stage items shown above the pages in the stage's column: by CSS `order` first,
 * then by DOM position (the flex rule). Items taken out of the flow (overlays) are not
 * distinguishable here; pass `orderOf` or filter the result when that matters.
 */
export function stageItemsAbovePages(
  container: ParentNode,
  options: StageLayoutOptions = {},
): StageItem[] {
  const { stage, scroll } = pdfStageParts(container)
  const pagesBranch = (Array.from(stage.children) as HTMLElement[]).find((child) =>
    child.contains(scroll),
  )!
  const pagesOrder = (options.orderOf ?? defaultOrderOf)(pagesBranch)
  return stageItems(container, options).filter(
    (item) =>
      item.order < pagesOrder || (item.order === pagesOrder && item.domPosition === 'before'),
  )
}

export interface ScrollTopSpy {
  /** Values written to `scrollTop` since the spy started (or was last cleared). */
  readonly writes: number[]
  clear(): void
  /** Puts the element's own `scrollTop` behaviour back. */
  restore(): void
}

/**
 * Records writes to the page scroll area's `scrollTop`. The write still happens
 * (through the prototype setter), so the viewer keeps working while spied.
 */
export function spyScrollTop(container: ParentNode): ScrollTopSpy {
  const { scroll } = pdfStageParts(container)
  return spyElementScrollTop(scroll)
}

/** `spyScrollTop` for any element. */
export function spyElementScrollTop(element: HTMLElement): ScrollTopSpy {
  let proto: object | null = Object.getPrototypeOf(element)
  let inherited: PropertyDescriptor | undefined
  while (proto && !inherited) {
    inherited = Object.getOwnPropertyDescriptor(proto, 'scrollTop')
    proto = Object.getPrototypeOf(proto)
  }
  if (!inherited?.get || !inherited.set) throw new Error('scrollTop has no accessor to spy on')
  const { get, set } = inherited
  const writes: number[] = []
  Object.defineProperty(element, 'scrollTop', {
    configurable: true,
    get() {
      return get.call(element)
    },
    set(value: number) {
      writes.push(value)
      set.call(element, value)
    },
  })
  return {
    writes,
    clear: () => {
      writes.length = 0
    },
    restore: () => {
      delete (element as { scrollTop?: number }).scrollTop
    },
  }
}
