// Modified for arot-office from IeumOffice / GenOffice (Apache-2.0).
export function checkedHwpx(doc: unknown): { bytes: Uint8Array; contentLoss: boolean }

export function hwpReadbackValid(
  verify: { recovered?: boolean; pageCountBefore?: number; pageCountAfter?: number },
  compare?: () => boolean | Promise<boolean>,
): Promise<boolean>

export function savedCopiesAgree(
  doc: unknown,
  HwpDocumentCtor?: new (bytes: Uint8Array) => unknown,
): boolean
