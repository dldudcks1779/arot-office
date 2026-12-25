// Types for tools/ms-store-stats.mjs, consumed by tests via a relative import.
export declare const MS_STORE_DAILY_FILE: string
export declare const DEFAULT_MS_STORE_APP_ID: string
export declare const DEFAULT_MS_STORE_START_DATE: string

export interface MsStoreDailyState {
  appId: string
  startDate: string
  metric: 'acquisitions'
  lastCheckedUtc: string | null
  daily: Record<string, number>
}

export function createEmptyMsStoreState(): MsStoreDailyState
export function normalizeMsStoreState(raw: unknown): MsStoreDailyState
export function sumMsStoreTotal(state: MsStoreDailyState): number
export function selectMsStoreDateRange(input: {
  startDate: string
  todayUtc: string
  daily: Record<string, number>
  lastCheckedUtc: string | null
  nowMs: number
  lookbackDays?: number
}): { startDate: string; endDate: string } | null
export function parseMsStoreAcquisitions(
  payload: unknown,
  appId?: string,
): { daily: Record<string, number>; nextLink: string | null }
export function resolveMsStoreNextLink(rawNextLink: string | null): string | null
export function syncMsStoreStats(input: {
  state: unknown
  env?: Record<string, string | undefined>
  fetchImpl?: typeof fetch
  now?: Date
  warn?: (message: string) => void
}): Promise<{
  state: MsStoreDailyState
  total: number
  fetchedDays: number
  skippedReason?: string
  errorStatus?: number
}>
