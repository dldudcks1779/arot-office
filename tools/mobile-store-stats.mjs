/**
 * Collect cumulative first-time mobile app download counts from official store
 * reports without any in-app telemetry (PRIVACY.md):
 *
 * - iOS (App Store Connect): GET /v1/salesReports (DAILY SUMMARY SALES TSV),
 *   counting first-time downloads only (Product Type Identifier 1, 1F, 1T;
 *   excluding redownloads 3/3F and updates 7/7F/7T).
 * - Android (Google Play Console): monthly overview CSVs from the Play Console
 *   Google Cloud Storage statistics bucket (stats/installs/installs_<pkg>_<YYYYMM>_overview.csv),
 *   counting Daily User Installs (first-time unique user installs).
 *
 * Daily counts are cached in docs/tracking/mobile-store-daily.json so hourly
 * growth runs only fetch missing or recent days and preserve prior counts when
 * credentials are unset or a store API is temporarily unavailable.
 *
 * Uses only Node 22 built-ins (node:crypto, node:zlib, fetch) — zero extra deps.
 */
import { sign as cryptoSign } from 'node:crypto'
import { gunzipSync } from 'node:zlib'

export const MOBILE_STORE_DAILY_FILE = 'docs/tracking/mobile-store-daily.json'
export const DEFAULT_IOS_APPLE_ID = '6840882729'
export const DEFAULT_IOS_START_DATE = '2026-12-08'
export const DEFAULT_ANDROID_PACKAGE = 'com.ieumoffice.mobile'
export const DEFAULT_ANDROID_START_DATE = '2026-12-01'

/** App Store Sales Report codes for first-time iOS/iPadOS/Universal app downloads. */
const IOS_FIRST_TIME_PRODUCT_TYPES = new Set(['1', '1F', '1T'])

const REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000
const MISSING_RECENT_RETRY_MS = 3 * 60 * 60 * 1000
const MAX_IOS_DAYS_PER_RUN = 60

export function createEmptyStoreState() {
  return {
    ios: {
      appleId: DEFAULT_IOS_APPLE_ID,
      startDate: DEFAULT_IOS_START_DATE,
      metric: 'first-time-downloads',
      lastCheckedUtc: null,
      daily: {},
    },
    android: {
      packageName: DEFAULT_ANDROID_PACKAGE,
      startDate: DEFAULT_ANDROID_START_DATE,
      metric: 'daily-user-installs',
      lastCheckedUtc: null,
      completedMonths: [],
      daily: {},
    },
  }
}

export function normalizeStoreState(raw) {
  const empty = createEmptyStoreState()
  if (!raw || typeof raw !== 'object') return empty
  const iosDaily = cleanDailyMap(raw.ios?.daily)
  const androidDaily = cleanDailyMap(raw.android?.daily)
  const completedMonths = Array.isArray(raw.android?.completedMonths)
    ? [...new Set(raw.android.completedMonths.filter((m) => /^\d{6}$/.test(String(m))))].sort()
    : []
  return {
    ios: {
      appleId: String(raw.ios?.appleId || empty.ios.appleId),
      startDate: isIsoDate(raw.ios?.startDate) ? raw.ios.startDate : empty.ios.startDate,
      metric: 'first-time-downloads',
      lastCheckedUtc: typeof raw.ios?.lastCheckedUtc === 'string' ? raw.ios.lastCheckedUtc : null,
      daily: iosDaily,
    },
    android: {
      packageName: String(raw.android?.packageName || empty.android.packageName),
      startDate: isIsoDate(raw.android?.startDate)
        ? raw.android.startDate
        : empty.android.startDate,
      metric: 'daily-user-installs',
      lastCheckedUtc:
        typeof raw.android?.lastCheckedUtc === 'string' ? raw.android.lastCheckedUtc : null,
      completedMonths,
      daily: androidDaily,
    },
  }
}

function cleanDailyMap(map) {
  const out = {}
  if (!map || typeof map !== 'object') return out
  for (const date of Object.keys(map).sort()) {
    if (!isIsoDate(date)) continue
    const value = Number(map[date])
    if (Number.isFinite(value) && value >= 0) {
      out[date] = Math.trunc(value)
    }
  }
  return out
}

function isIsoDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function addDaysUtc(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split('-').map(Number)
  const ms = Date.UTC(y, m - 1, d + deltaDays)
  return new Date(ms).toISOString().slice(0, 10)
}

function enumerateDatesUtc(startDate, endDate) {
  if (startDate > endDate) return []
  const dates = []
  let current = startDate
  while (current <= endDate) {
    dates.push(current)
    current = addDaysUtc(current, 1)
  }
  return dates
}

function enumerateMonthsUtc(startDate, endDate) {
  if (startDate > endDate) return []
  let year = Number(startDate.slice(0, 4))
  let month = Number(startDate.slice(5, 7))
  const endYear = Number(endDate.slice(0, 4))
  const endMonth = Number(endDate.slice(5, 7))
  const months = []
  while (year < endYear || (year === endYear && month <= endMonth)) {
    months.push(`${String(year).padStart(4, '0')}${String(month).padStart(2, '0')}`)
    month++
    if (month > 12) {
      month = 1
      year++
    }
  }
  return months
}

function previousMonthKey(yyyymm) {
  let year = Number(yyyymm.slice(0, 4))
  let month = Number(yyyymm.slice(4, 6)) - 1
  if (month < 1) {
    month = 12
    year -= 1
  }
  return `${String(year).padStart(4, '0')}${String(month).padStart(2, '0')}`
}

function base64UrlJson(obj) {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url')
}

function normalizePem(raw) {
  return String(raw).replace(/\\n/g, '\n').trim()
}

export function createAppStoreConnectJwt({ keyId, issuerId, privateKeyPem, nowSec }) {
  const iat = Math.floor(nowSec ?? Date.now() / 1000)
  const header = base64UrlJson({ alg: 'ES256', kid: keyId, typ: 'JWT' })
  const payload = base64UrlJson({
    iss: issuerId,
    iat,
    exp: iat + 1200,
    aud: 'appstoreconnect-v1',
  })
  const input = `${header}.${payload}`
  const signature = cryptoSign('sha256', Buffer.from(input, 'utf8'), {
    key: normalizePem(privateKeyPem),
    dsaEncoding: 'ieee-p1363',
  }).toString('base64url')
  return `${input}.${signature}`
}

export function createGoogleServiceAccountJwt({
  clientEmail,
  privateKeyPem,
  scope,
  tokenUri = 'https://oauth2.googleapis.com/token',
  nowSec,
}) {
  const iat = Math.floor(nowSec ?? Date.now() / 1000)
  const header = base64UrlJson({ alg: 'RS256', typ: 'JWT' })
  const payload = base64UrlJson({
    iss: clientEmail,
    scope,
    aud: tokenUri,
    iat,
    exp: iat + 3600,
  })
  const input = `${header}.${payload}`
  const signature = cryptoSign(
    'RSA-SHA256',
    Buffer.from(input, 'utf8'),
    normalizePem(privateKeyPem),
  ).toString('base64url')
  return `${input}.${signature}`
}

export function decodeGzipOrUtf8(buffer) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    return gunzipSync(bytes).toString('utf8')
  }
  return bytes.toString('utf8')
}

/**
 * Parse an App Store Connect DAILY SUMMARY SALES TSV report and return total
 * first-time downloads (Product Type Identifier 1, 1F, 1T) for the given Apple ID.
 */
export function parseAppStoreSalesTsv(tsvText, appleId = DEFAULT_IOS_APPLE_ID) {
  const lines = String(tsvText)
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.length > 0)
  if (lines.length < 2) return 0

  const headers = lines[0].split('\t').map((h) => h.trim())
  const productTypeIdx = headers.findIndex((h) => h.toLowerCase() === 'product type identifier')
  const unitsIdx = headers.findIndex((h) => h.toLowerCase() === 'units')
  const appleIdIdx = headers.findIndex((h) => h.toLowerCase() === 'apple identifier')
  if (productTypeIdx < 0 || unitsIdx < 0) {
    throw new Error('App Store sales report is missing Product Type Identifier or Units columns')
  }

  let total = 0
  const expectedAppleId = appleId ? String(appleId).trim() : ''
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split('\t')
    if (expectedAppleId && appleIdIdx >= 0) {
      if ((cols[appleIdIdx] ?? '').trim() !== expectedAppleId) continue
    }
    const productType = (cols[productTypeIdx] ?? '').trim()
    if (!IOS_FIRST_TIME_PRODUCT_TYPES.has(productType)) continue
    const units = Number.parseInt((cols[unitsIdx] ?? '').trim(), 10)
    if (Number.isFinite(units) && units > 0) {
      total += units
    }
  }
  return total
}

export function decodeGooglePlayCsvBuffer(buffer) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return bytes.subarray(2).toString('utf16le')
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const swapped = Buffer.alloc(bytes.length - 2)
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      swapped[i - 2] = bytes[i + 1]
      swapped[i - 1] = bytes[i]
    }
    return swapped.toString('utf16le')
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return bytes.subarray(3).toString('utf8')
  }
  if (bytes.includes(0x00)) {
    return bytes.toString('utf16le')
  }
  return bytes.toString('utf8')
}

function splitCsvLine(line) {
  const fields = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        field += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      fields.push(field)
      field = ''
    } else {
      field += ch
    }
  }
  fields.push(field)
  return fields
}

/**
 * Parse a Google Play Console monthly installs overview CSV and return a map
 * of YYYY-MM-DD -> Daily User Installs (first-time unique user installs).
 */
export function parseGooglePlayInstallsCsv(csvText, packageName = DEFAULT_ANDROID_PACKAGE) {
  const lines = String(csvText)
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
  if (lines.length < 2) return {}

  const headers = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase())
  const dateIdx = headers.indexOf('date')
  const pkgIdx = headers.indexOf('package name')
  const userInstallsIdx = headers.indexOf('daily user installs')
  if (dateIdx < 0 || userInstallsIdx < 0) {
    throw new Error('Google Play installs CSV is missing Date or Daily User Installs columns')
  }

  const daily = {}
  const expectedPkg = packageName ? String(packageName).trim() : ''
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i])
    if (expectedPkg && pkgIdx >= 0 && (cols[pkgIdx] ?? '').trim() !== expectedPkg) {
      continue
    }
    const date = (cols[dateIdx] ?? '').trim()
    if (!isIsoDate(date)) continue
    const installs = Number.parseInt((cols[userInstallsIdx] ?? '').trim(), 10)
    if (Number.isFinite(installs) && installs >= 0) {
      daily[date] = installs
    }
  }
  return daily
}

export function sumStoreTotals(state) {
  const normalized = normalizeStoreState(state)
  const sum = (map) => Object.values(map).reduce((acc, value) => acc + value, 0)
  return {
    ios: sum(normalized.ios.daily),
    android: sum(normalized.android.daily),
  }
}

export function selectIosDatesToFetch({
  startDate,
  todayUtc,
  daily,
  lastCheckedUtc,
  nowMs,
  maxDays = MAX_IOS_DAYS_PER_RUN,
}) {
  const yesterdayUtc = addDaysUtc(todayUtc, -1)
  if (startDate > yesterdayUtc) return []

  const allDates = enumerateDatesUtc(startDate, yesterdayUtc)
  const missing = allDates.filter((date) => daily[date] === undefined)
  const lastCheckedMs = lastCheckedUtc ? Date.parse(lastCheckedUtc) : Number.NaN
  const ageMs = Number.isFinite(lastCheckedMs) ? nowMs - lastCheckedMs : Number.POSITIVE_INFINITY

  if (missing.length === 0) {
    if (ageMs < REFRESH_INTERVAL_MS) return []
    return allDates.slice(-2)
  }

  // If only very recent days are missing (Apple has not posted yesterday yet),
  // avoid hitting App Store Connect on every hourly run.
  const recentCutoff = addDaysUtc(todayUtc, -2)
  const onlyRecentMissing = missing.every((date) => date >= recentCutoff)
  if (onlyRecentMissing && ageMs < MISSING_RECENT_RETRY_MS) {
    return []
  }

  return missing.slice(0, maxDays)
}

export async function syncIosDownloads({
  state,
  env = process.env,
  fetchImpl = fetch,
  now = new Date(),
  warn = console.warn,
}) {
  const next = normalizeStoreState(state)
  const vendorNumber = (env.APP_STORE_CONNECT_VENDOR_NUMBER || '').trim()
  const keyId = (env.APP_STORE_CONNECT_STATS_KEY_ID || env.APP_STORE_CONNECT_KEY_ID || '').trim()
  const issuerId = (
    env.APP_STORE_CONNECT_STATS_ISSUER_ID ||
    env.APP_STORE_CONNECT_ISSUER_ID ||
    ''
  ).trim()
  const privateKeyPem = (
    env.APP_STORE_CONNECT_STATS_KEY_P8 ||
    env.APP_STORE_CONNECT_KEY_P8 ||
    ''
  ).trim()

  if (!vendorNumber || !keyId || !issuerId || !privateKeyPem) {
    return { state: next, fetchedDays: 0, skippedReason: 'unconfigured' }
  }

  const startDate = isIsoDate(env.APP_STORE_START_DATE)
    ? env.APP_STORE_START_DATE
    : next.ios.startDate
  next.ios.startDate = startDate
  if (env.APP_STORE_APPLE_ID) {
    next.ios.appleId = String(env.APP_STORE_APPLE_ID).trim()
  }

  const nowMs = now.getTime()
  const todayUtc = now.toISOString().slice(0, 10)
  const dates = selectIosDatesToFetch({
    startDate,
    todayUtc,
    daily: next.ios.daily,
    lastCheckedUtc: next.ios.lastCheckedUtc,
    nowMs,
  })
  if (dates.length === 0) {
    return { state: next, fetchedDays: 0, skippedReason: 'fresh' }
  }

  const jwt = createAppStoreConnectJwt({
    keyId,
    issuerId,
    privateKeyPem,
    nowSec: Math.floor(nowMs / 1000),
  })
  const settledCutoff = addDaysUtc(todayUtc, -3)
  let fetchedDays = 0

  for (const reportDate of dates) {
    const params = new URLSearchParams({
      'filter[frequency]': 'DAILY',
      'filter[reportDate]': reportDate,
      'filter[reportSubType]': 'SUMMARY',
      'filter[reportType]': 'SALES',
      'filter[vendorNumber]': vendorNumber,
    })
    const url = `https://api.appstoreconnect.apple.com/v1/salesReports?${params}`
    const res = await fetchImpl(url, {
      headers: {
        Authorization: `Bearer ${jwt}`,
        Accept: 'application/a-gzip',
      },
    })
    if (res.status === 404) {
      // Apple returns 404 both for zero-download days and for reports not posted yet.
      if (reportDate < settledCutoff) {
        next.ios.daily[reportDate] = 0
      }
      fetchedDays++
      continue
    }
    if (!res.ok) {
      const hint =
        res.status === 403
          ? ' (check that the API key has the Sales and Reports or Finance role)'
          : ''
      warn(
        `[mobile-store-stats] App Store salesReports ${reportDate} failed: HTTP ${res.status}${hint}`,
      )
      return { state: next, fetchedDays, errorStatus: res.status }
    }
    const text = decodeGzipOrUtf8(await res.arrayBuffer())
    next.ios.daily[reportDate] = parseAppStoreSalesTsv(text, next.ios.appleId)
    fetchedDays++
  }

  next.ios.daily = cleanDailyMap(next.ios.daily)
  next.ios.lastCheckedUtc = now.toISOString()
  return { state: next, fetchedDays }
}

export async function syncAndroidDownloads({
  state,
  env = process.env,
  fetchImpl = fetch,
  now = new Date(),
  warn = console.warn,
}) {
  const next = normalizeStoreState(state)
  const bucket = (env.GOOGLE_PLAY_STATS_BUCKET || '').trim()
  const rawCredentials = (
    env.GOOGLE_PLAY_STATS_SERVICE_ACCOUNT_JSON ||
    env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON ||
    ''
  ).trim()

  if (!bucket || !rawCredentials) {
    return { state: next, fetchedMonths: 0, skippedReason: 'unconfigured' }
  }

  const nowMs = now.getTime()
  const lastCheckedMs = next.android.lastCheckedUtc
    ? Date.parse(next.android.lastCheckedUtc)
    : Number.NaN
  const ageMs = Number.isFinite(lastCheckedMs) ? nowMs - lastCheckedMs : Number.POSITIVE_INFINITY
  if (ageMs < REFRESH_INTERVAL_MS) {
    return { state: next, fetchedMonths: 0, skippedReason: 'fresh' }
  }

  let creds
  try {
    creds = JSON.parse(rawCredentials)
  } catch {
    warn('[mobile-store-stats] Google Play service account secret is not valid JSON')
    return { state: next, fetchedMonths: 0, skippedReason: 'invalid-credentials' }
  }
  if (!creds?.client_email || !creds?.private_key) {
    warn(
      '[mobile-store-stats] Google Play service account JSON is missing client_email or private_key',
    )
    return { state: next, fetchedMonths: 0, skippedReason: 'invalid-credentials' }
  }

  const startDate = isIsoDate(env.GOOGLE_PLAY_START_DATE)
    ? env.GOOGLE_PLAY_START_DATE
    : next.android.startDate
  next.android.startDate = startDate
  if (env.GOOGLE_PLAY_PACKAGE_NAME) {
    next.android.packageName = String(env.GOOGLE_PLAY_PACKAGE_NAME).trim()
  }

  const tokenUri = creds.token_uri || 'https://oauth2.googleapis.com/token'
  const assertion = createGoogleServiceAccountJwt({
    clientEmail: creds.client_email,
    privateKeyPem: creds.private_key,
    scope: 'https://www.googleapis.com/auth/devstorage.read_only',
    tokenUri,
    nowSec: Math.floor(nowMs / 1000),
  })
  const tokenRes = await fetchImpl(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  })
  if (!tokenRes.ok) {
    warn(`[mobile-store-stats] Google OAuth token request failed: HTTP ${tokenRes.status}`)
    return { state: next, fetchedMonths: 0, errorStatus: tokenRes.status }
  }
  const tokenBody = await tokenRes.json()
  const accessToken = tokenBody?.access_token
  if (!accessToken) {
    warn('[mobile-store-stats] Google OAuth token response had no access_token')
    return { state: next, fetchedMonths: 0, skippedReason: 'no-token' }
  }

  const todayUtc = now.toISOString().slice(0, 10)
  const currentMonth = `${todayUtc.slice(0, 4)}${todayUtc.slice(5, 7)}`
  const prevMonth = previousMonthKey(currentMonth)
  const completed = new Set(next.android.completedMonths)
  const months = enumerateMonthsUtc(startDate, todayUtc).filter(
    (month) => month === currentMonth || month === prevMonth || !completed.has(month),
  )

  let fetchedMonths = 0
  for (const month of months) {
    const objectName = `stats/installs/installs_${next.android.packageName}_${month}_overview.csv`
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectName)}?alt=media`
    const res = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    if (res.status === 404) {
      if (month < prevMonth) completed.add(month)
      continue
    }
    if (!res.ok) {
      warn(`[mobile-store-stats] Google Play stats ${month} failed: HTTP ${res.status}`)
      return { state: next, fetchedMonths, errorStatus: res.status }
    }
    const text = decodeGooglePlayCsvBuffer(await res.arrayBuffer())
    const parsed = parseGooglePlayInstallsCsv(text, next.android.packageName)
    Object.assign(next.android.daily, parsed)
    if (month < prevMonth) completed.add(month)
    fetchedMonths++
  }

  next.android.daily = cleanDailyMap(next.android.daily)
  next.android.completedMonths = [...completed].sort()
  next.android.lastCheckedUtc = now.toISOString()
  return { state: next, fetchedMonths }
}

export async function syncMobileStoreStats({
  state,
  env = process.env,
  fetchImpl = fetch,
  now = new Date(),
  warn = console.warn,
}) {
  let current = normalizeStoreState(state)
  try {
    const iosResult = await syncIosDownloads({ state: current, env, fetchImpl, now, warn })
    current = iosResult.state
  } catch (error) {
    warn(
      `[mobile-store-stats] iOS sync error: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  try {
    const androidResult = await syncAndroidDownloads({ state: current, env, fetchImpl, now, warn })
    current = androidResult.state
  } catch (error) {
    warn(
      `[mobile-store-stats] Android sync error: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  return {
    state: current,
    totals: sumStoreTotals(current),
  }
}
