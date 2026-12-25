// Types for tools/mobile-store-stats.mjs, consumed by tests via a relative import.
export declare const MOBILE_STORE_DAILY_FILE: string
export declare const DEFAULT_IOS_APPLE_ID: string
export declare const DEFAULT_IOS_START_DATE: string
export declare const DEFAULT_ANDROID_PACKAGE: string
export declare const DEFAULT_ANDROID_START_DATE: string

export interface MobileStoreDailyState {
  ios: {
    appleId: string
    startDate: string
    metric: 'first-time-downloads'
    lastCheckedUtc: string | null
    daily: Record<string, number>
  }
  android: {
    packageName: string
    startDate: string
    metric: 'daily-user-installs'
    lastCheckedUtc: string | null
    completedMonths: string[]
    daily: Record<string, number>
  }
}

export function createEmptyStoreState(): MobileStoreDailyState
export function normalizeStoreState(raw: unknown): MobileStoreDailyState
export function createAppStoreConnectJwt(input: {
  keyId: string
  issuerId: string
  privateKeyPem: string
  nowSec?: number
}): string
export function createGoogleServiceAccountJwt(input: {
  clientEmail: string
  privateKeyPem: string
  scope: string
  tokenUri?: string
  nowSec?: number
}): string
export function decodeGzipOrUtf8(buffer: Buffer | ArrayBuffer | Uint8Array): string
export function parseAppStoreSalesTsv(tsvText: string, appleId?: string): number
export function decodeGooglePlayCsvBuffer(buffer: Buffer | ArrayBuffer | Uint8Array): string
export function parseGooglePlayInstallsCsv(
  csvText: string,
  packageName?: string,
): Record<string, number>
export function sumStoreTotals(state: MobileStoreDailyState): { ios: number; android: number }
export function selectIosDatesToFetch(input: {
  startDate: string
  todayUtc: string
  daily: Record<string, number>
  lastCheckedUtc: string | null
  nowMs: number
  maxDays?: number
}): string[]
export function syncMobileStoreStats(input: {
  state: unknown
  env?: Record<string, string | undefined>
  fetchImpl?: typeof fetch
  now?: Date
  warn?: (message: string) => void
}): Promise<{ state: MobileStoreDailyState; totals: { ios: number; android: number } }>
