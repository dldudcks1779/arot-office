/**
 * Collect cumulative Microsoft Store app acquisition counts from the official
 * Microsoft Store Analytics API without any in-app telemetry (PRIVACY.md):
 *
 * - Endpoint: GET https://manage.devcenter.microsoft.com/v1.0/my/analytics/appacquisitions
 *   counting first-time license acquisitions (`acquisitionQuantity`, excluding
 *   routine updates and redownloads).
 * - Auth: Microsoft Entra ID OAuth2 client credentials via either GitHub Actions
 *   OIDC federated credentials (matching scripts/submit-msstore.mjs, no static
 *   secrets) or an optional dedicated stats client secret.
 *
 * Daily counts are cached in docs/tracking/ms-store-daily.json so hourly growth
 * runs only refresh a trailing lookback window for late-arriving Partner Center
 * telemetry and preserve prior counts whenever credentials are unset or the API
 * is temporarily unavailable.
 *
 * Uses only Node 22 built-ins (fetch, URL) — zero extra deps.
 */

export const MS_STORE_DAILY_FILE = 'docs/tracking/ms-store-daily.json'
export const DEFAULT_MS_STORE_APP_ID = '9N4S71CQXZWH'
export const DEFAULT_MS_STORE_START_DATE = '2026-12-15'

const MS_STORE_API_ORIGIN = 'https://manage.devcenter.microsoft.com'
const MS_STORE_API_BASE = `${MS_STORE_API_ORIGIN}/v1.0/my/`
const MS_STORE_TOKEN_SCOPE = `${MS_STORE_API_ORIGIN}/.default`
const UUID_RE = /^[a-f0-9-]{36}$/i

const REFRESH_INTERVAL_MS = 2 * 60 * 60 * 1000
const LOOKBACK_DAYS = 14
const MAX_PAGES = 20

export function createEmptyMsStoreState() {
  return {
    appId: DEFAULT_MS_STORE_APP_ID,
    startDate: DEFAULT_MS_STORE_START_DATE,
    metric: 'acquisitions',
    lastCheckedUtc: null,
    daily: {},
  }
}

function isIsoDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function addDaysUtc(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split('-').map(Number)
  const ms = Date.UTC(y, m - 1, d + deltaDays)
  return new Date(ms).toISOString().slice(0, 10)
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

export function normalizeMsStoreState(raw) {
  const empty = createEmptyMsStoreState()
  if (!raw || typeof raw !== 'object') return empty
  return {
    appId: String(raw.appId || empty.appId).trim() || empty.appId,
    startDate: isIsoDate(raw.startDate) ? raw.startDate : empty.startDate,
    metric: 'acquisitions',
    lastCheckedUtc: typeof raw.lastCheckedUtc === 'string' ? raw.lastCheckedUtc : null,
    daily: cleanDailyMap(raw.daily),
  }
}

export function sumMsStoreTotal(state) {
  const normalized = normalizeMsStoreState(state)
  return Object.values(normalized.daily).reduce((acc, value) => acc + value, 0)
}

export function selectMsStoreDateRange({
  startDate,
  todayUtc,
  daily,
  lastCheckedUtc,
  nowMs,
  lookbackDays = LOOKBACK_DAYS,
}) {
  if (!isIsoDate(startDate) || !isIsoDate(todayUtc) || startDate > todayUtc) return null

  const lastCheckedMs = lastCheckedUtc ? Date.parse(lastCheckedUtc) : Number.NaN
  const ageMs = Number.isFinite(lastCheckedMs) ? nowMs - lastCheckedMs : Number.POSITIVE_INFINITY
  if (ageMs < REFRESH_INTERVAL_MS) return null

  if (!daily || Object.keys(daily).length === 0) {
    return { startDate, endDate: todayUtc }
  }

  const lookbackStart = addDaysUtc(todayUtc, -Math.max(1, Math.trunc(lookbackDays)))
  return {
    startDate: lookbackStart > startDate ? lookbackStart : startDate,
    endDate: todayUtc,
  }
}

/**
 * Parse one page of GET /v1.0/my/analytics/appacquisitions JSON and sum
 * acquisitionQuantity by YYYY-MM-DD for the target Store product ID.
 */
export function parseMsStoreAcquisitions(payload, appId = DEFAULT_MS_STORE_APP_ID) {
  const rows = Array.isArray(payload?.Value)
    ? payload.Value
    : Array.isArray(payload?.value)
      ? payload.value
      : []
  const expectedAppId = appId ? String(appId).trim().toUpperCase() : ''
  const daily = {}

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    if (expectedAppId && typeof row.applicationId === 'string' && row.applicationId.trim()) {
      if (row.applicationId.trim().toUpperCase() !== expectedAppId) continue
    }
    const rawDate = typeof row.date === 'string' ? row.date.trim().slice(0, 10) : ''
    if (!isIsoDate(rawDate)) continue
    const qty = Number(row.acquisitionQuantity)
    if (!Number.isFinite(qty) || qty < 0) continue
    daily[rawDate] = (daily[rawDate] ?? 0) + Math.trunc(qty)
  }

  const rawNext = payload?.['@nextLink'] ?? payload?.nextLink ?? null
  const nextLink = typeof rawNext === 'string' && rawNext.trim() ? rawNext.trim() : null
  return { daily, nextLink }
}

export function resolveMsStoreNextLink(rawNextLink) {
  if (typeof rawNextLink !== 'string' || !rawNextLink.trim()) return null
  try {
    const resolved = new URL(rawNextLink.trim(), MS_STORE_API_BASE)
    if (resolved.origin !== MS_STORE_API_ORIGIN) return null
    return resolved.toString()
  } catch {
    return null
  }
}

async function getMsStoreAccessToken({ env, fetchImpl, warn }) {
  const tenantId = (env.MSSTORE_STATS_TENANT_ID || env.MSSTORE_TENANT_ID || '').trim()
  const clientId = (env.MSSTORE_STATS_CLIENT_ID || env.MSSTORE_CLIENT_ID || '').trim()
  const clientSecret = (env.MSSTORE_STATS_CLIENT_SECRET || '').trim()

  if (!tenantId || !clientId) {
    return { accessToken: null, skippedReason: 'unconfigured' }
  }
  if (!UUID_RE.test(tenantId) || !UUID_RE.test(clientId)) {
    warn('[ms-store-stats] MSSTORE tenant/client ID is not a valid UUID')
    return { accessToken: null, skippedReason: 'invalid-credentials' }
  }

  const tokenParams = new URLSearchParams({
    client_id: clientId,
    scope: MS_STORE_TOKEN_SCOPE,
    grant_type: 'client_credentials',
  })

  if (clientSecret) {
    tokenParams.set('client_secret', clientSecret)
  } else {
    const oidcUrlRaw = (env.ACTIONS_ID_TOKEN_REQUEST_URL || '').trim()
    const oidcToken = (env.ACTIONS_ID_TOKEN_REQUEST_TOKEN || '').trim()
    if (!oidcUrlRaw || !oidcToken) {
      return { accessToken: null, skippedReason: 'unconfigured' }
    }
    let oidcUrl
    try {
      oidcUrl = new URL(oidcUrlRaw)
      oidcUrl.searchParams.set('audience', 'api://AzureADTokenExchange')
    } catch {
      warn('[ms-store-stats] ACTIONS_ID_TOKEN_REQUEST_URL is not a valid URL')
      return { accessToken: null, skippedReason: 'invalid-credentials' }
    }
    const oidcRes = await fetchImpl(oidcUrl.toString(), {
      headers: { Authorization: `Bearer ${oidcToken}` },
      redirect: 'error',
    })
    if (!oidcRes.ok) {
      warn(`[ms-store-stats] GitHub OIDC token request failed: HTTP ${oidcRes.status}`)
      return { accessToken: null, errorStatus: oidcRes.status }
    }
    const oidcBody = await oidcRes.json()
    if (!oidcBody?.value) {
      warn('[ms-store-stats] GitHub OIDC response had no token value')
      return { accessToken: null, skippedReason: 'no-token' }
    }
    tokenParams.set(
      'client_assertion_type',
      'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    )
    tokenParams.set('client_assertion', oidcBody.value)
  }

  const tokenRes = await fetchImpl(
    `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenParams,
      redirect: 'error',
    },
  )
  if (!tokenRes.ok) {
    warn(`[ms-store-stats] Microsoft Entra token request failed: HTTP ${tokenRes.status}`)
    return { accessToken: null, errorStatus: tokenRes.status }
  }
  const tokenBody = await tokenRes.json()
  if (!tokenBody?.access_token) {
    warn('[ms-store-stats] Microsoft Entra token response had no access_token')
    return { accessToken: null, skippedReason: 'no-token' }
  }
  return { accessToken: tokenBody.access_token }
}

function buildAcquisitionsUrl({ appId, startDate, endDate, includeGroupBy }) {
  const params = new URLSearchParams({
    applicationId: appId,
    startDate,
    endDate,
    aggregationLevel: 'day',
    top: '10000',
  })
  if (includeGroupBy) {
    params.set('groupby', 'date')
  }
  return `${MS_STORE_API_BASE}analytics/appacquisitions?${params}`
}

async function fetchAcquisitionsRange({
  accessToken,
  appId,
  range,
  fetchImpl,
  warn,
  includeGroupBy,
}) {
  let nextUrl = buildAcquisitionsUrl({
    appId,
    startDate: range.startDate,
    endDate: range.endDate,
    includeGroupBy,
  })
  const daily = {}
  let pages = 0

  while (nextUrl && pages < MAX_PAGES) {
    const res = await fetchImpl(nextUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
      redirect: 'error',
    })
    if (res.status === 404) {
      return { ok: true, daily }
    }
    if (!res.ok) {
      if (res.status === 400 && pages === 0 && includeGroupBy) {
        return { retryWithoutGroupBy: true }
      }
      const hint =
        res.status === 403
          ? ' (check that the Entra app has Manager or Analytics access in Partner Center)'
          : ''
      warn(`[ms-store-stats] appacquisitions request failed: HTTP ${res.status}${hint}`)
      return { ok: false, errorStatus: res.status }
    }
    const payload = await res.json()
    const parsed = parseMsStoreAcquisitions(payload, appId)
    for (const [date, count] of Object.entries(parsed.daily)) {
      daily[date] = (daily[date] ?? 0) + count
    }
    pages++
    if (!parsed.nextLink) {
      return { ok: true, daily }
    }
    const resolvedNext = resolveMsStoreNextLink(parsed.nextLink)
    if (!resolvedNext) {
      warn('[ms-store-stats] Ignored unexpected @nextLink host in appacquisitions response')
      return { ok: false, skippedReason: 'invalid-next-link' }
    }
    nextUrl = resolvedNext
  }

  if (nextUrl && pages >= MAX_PAGES) {
    warn(`[ms-store-stats] Exceeded pagination limit (${MAX_PAGES}) for appacquisitions`)
    return { ok: false, skippedReason: 'too-many-pages' }
  }
  return { ok: true, daily }
}

export async function syncMsStoreStats({
  state,
  env = process.env,
  fetchImpl = fetch,
  now = new Date(),
  warn = console.warn,
}) {
  const next = normalizeMsStoreState(state)
  if (isIsoDate(env.MSSTORE_START_DATE)) {
    next.startDate = env.MSSTORE_START_DATE
  }
  if (env.MSSTORE_APP_ID && String(env.MSSTORE_APP_ID).trim()) {
    next.appId = String(env.MSSTORE_APP_ID).trim()
  }

  const nowMs = now.getTime()
  const todayUtc = now.toISOString().slice(0, 10)
  const range = selectMsStoreDateRange({
    startDate: next.startDate,
    todayUtc,
    daily: next.daily,
    lastCheckedUtc: next.lastCheckedUtc,
    nowMs,
  })
  if (!range) {
    return {
      state: next,
      total: sumMsStoreTotal(next),
      fetchedDays: 0,
      skippedReason: 'fresh',
    }
  }

  try {
    const auth = await getMsStoreAccessToken({ env, fetchImpl, warn })
    if (!auth.accessToken) {
      return {
        state: next,
        total: sumMsStoreTotal(next),
        fetchedDays: 0,
        skippedReason: auth.skippedReason,
        errorStatus: auth.errorStatus,
      }
    }

    let fetched = await fetchAcquisitionsRange({
      accessToken: auth.accessToken,
      appId: next.appId,
      range,
      fetchImpl,
      warn,
      includeGroupBy: true,
    })
    if (fetched.retryWithoutGroupBy) {
      fetched = await fetchAcquisitionsRange({
        accessToken: auth.accessToken,
        appId: next.appId,
        range,
        fetchImpl,
        warn,
        includeGroupBy: false,
      })
    }
    if (!fetched.ok) {
      return {
        state: next,
        total: sumMsStoreTotal(next),
        fetchedDays: 0,
        errorStatus: fetched.errorStatus,
        skippedReason: fetched.skippedReason,
      }
    }

    for (const [date, count] of Object.entries(fetched.daily)) {
      if (date >= range.startDate && date <= range.endDate) {
        next.daily[date] = count
      }
    }
    next.daily = cleanDailyMap(next.daily)
    next.lastCheckedUtc = now.toISOString()

    return {
      state: next,
      total: sumMsStoreTotal(next),
      fetchedDays: Object.keys(fetched.daily).length,
    }
  } catch (error) {
    warn(
      `[ms-store-stats] Microsoft Store sync error: ${error instanceof Error ? error.message : String(error)}`,
    )
    return {
      state: next,
      total: sumMsStoreTotal(next),
      fetchedDays: 0,
      skippedReason: 'error',
    }
  }
}
