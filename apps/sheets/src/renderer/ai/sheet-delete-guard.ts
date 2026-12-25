import type { WorkbookOperation } from '@genoffice/xlsx-gateway/domain/workbook-dsl'

export interface SheetDeleteInspection {
  readonly sheetName: string
  readonly cellCount: number
  readonly visualCount: number
}

export interface NonEmptySheetDeleteTarget {
  readonly sheetId: string
  readonly sheetName: string
  readonly cellCount: number
  readonly visualCount: number
}

export interface DeleteSheetConfirmRequest {
  readonly id?: string | undefined
  readonly targets: readonly NonEmptySheetDeleteTarget[]
}

export type InspectSheetForDelete = (sheetId: string) => SheetDeleteInspection | null

export type AskDeleteSheetConfirm = (
  request: DeleteSheetConfirmRequest,
  signal?: AbortSignal,
) => Promise<boolean>

/**
 * Find every `delete_sheet` target in a batch that still holds at least one
 * non-empty cell or at least one visual object (chart, shape, image, pivot).
 * Completely empty sheets pass through without prompting.
 */
export function findNonEmptyDeleteTargets(
  operations: readonly WorkbookOperation[],
  inspectSheet: InspectSheetForDelete,
): NonEmptySheetDeleteTarget[] {
  const seen = new Set<string>()
  const targets: NonEmptySheetDeleteTarget[] = []
  for (const operation of operations) {
    if (operation.op !== 'delete_sheet') continue
    if (seen.has(operation.sheetId)) continue
    seen.add(operation.sheetId)
    const inspected = inspectSheet(operation.sheetId)
    if (!inspected) continue
    const cellCount = Math.max(0, inspected.cellCount)
    const visualCount = Math.max(0, inspected.visualCount)
    if (cellCount === 0 && visualCount === 0) continue
    targets.push({
      sheetId: operation.sheetId,
      sheetName: inspected.sheetName,
      cellCount,
      visualCount,
    })
  }
  return targets
}

/**
 * Request dedicated inline confirmation before deleting non-empty sheet(s).
 * Completely independent of `ask_questions`'s once-per-run quota; resolves to
 * `false` immediately if the run is aborted via `signal`.
 */
export function confirmNonEmptySheetDeletes(
  targets: readonly NonEmptySheetDeleteTarget[],
  askConfirm: AskDeleteSheetConfirm,
  signal?: AbortSignal,
): Promise<boolean> {
  if (targets.length === 0) return Promise.resolve(true)
  if (signal?.aborted) return Promise.resolve(false)
  return new Promise<boolean>((resolve) => {
    let settled = false
    const onAbort = (): void => finish(false)
    const finish = (approved: boolean): void => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', onAbort)
      resolve(approved)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    try {
      void Promise.resolve(askConfirm({ targets }, signal)).then(
        (approved) => finish(Boolean(approved)),
        () => finish(false),
      )
    } catch {
      finish(false)
    }
  })
}
