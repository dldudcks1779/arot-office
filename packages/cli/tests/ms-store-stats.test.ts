import { describe, expect, it } from 'vitest'
import {
  createEmptyMsStoreState,
  DEFAULT_MS_STORE_APP_ID,
  parseMsStoreAcquisitions,
  resolveMsStoreNextLink,
  selectMsStoreDateRange,
  sumMsStoreTotal,
  syncMsStoreStats,
} from '../../../tools/ms-store-stats.mjs'

const TENANT_ID = 'b590cbdb-0544-4b09-99aa-da5fe3b7ca6e'
const CLIENT_ID = 'c3386134-9775-42e3-90d6-3c8a80c927e9'

describe('parseMsStoreAcquisitions', () => {
  it('sums acquisitionQuantity per ISO date for the target app ID and ignores other apps', () => {
    const parsed = parseMsStoreAcquisitions(
      {
        Value: [
          {
            applicationId: DEFAULT_MS_STORE_APP_ID,
            date: '2026-12-17T00:00:00',
            acquisitionQuantity: 35,
            market: 'KR',
          },
          {
            applicationId: DEFAULT_MS_STORE_APP_ID.toLowerCase(),
            date: '2026-12-17',
            acquisitionQuantity: 12,
            market: 'US',
          },
          {
            applicationId: DEFAULT_MS_STORE_APP_ID,
            date: '2026-12-18',
            acquisitionQuantity: 28,
          },
          {
            applicationId: '9OTHERAPPID0',
            date: '2026-12-17',
            acquisitionQuantity: 999,
          },
        ],
        '@nextLink': 'analytics/appacquisitions?applicationId=9N4S71CQXZWH&skip=10000',
      },
      DEFAULT_MS_STORE_APP_ID,
    )

    expect(parsed.daily).toEqual({
      '2026-12-17': 47,
      '2026-12-18': 28,
    })
    expect(parsed.nextLink).toBe('analytics/appacquisitions?applicationId=9N4S71CQXZWH&skip=10000')
  })

  it('rejects untrusted @nextLink hosts', () => {
    expect(
      resolveMsStoreNextLink('analytics/appacquisitions?applicationId=9N4S71CQXZWH&skip=100'),
    ).toBe(
      'https://manage.devcenter.microsoft.com/v1.0/my/analytics/appacquisitions?applicationId=9N4S71CQXZWH&skip=100',
    )
    expect(resolveMsStoreNextLink('https://evil.example/steal-token')).toBeNull()
  })
})

describe('selectMsStoreDateRange', () => {
  it('fetches full range from startDate when cache is empty and throttles fresh runs', () => {
    const nowMs = Date.parse('2026-12-18T10:00:00Z')
    expect(
      selectMsStoreDateRange({
        startDate: '2026-12-15',
        todayUtc: '2026-12-18',
        daily: {},
        lastCheckedUtc: null,
        nowMs,
      }),
    ).toEqual({ startDate: '2026-12-15', endDate: '2026-12-18' })

    expect(
      selectMsStoreDateRange({
        startDate: '2026-12-15',
        todayUtc: '2026-12-18',
        daily: { '2026-12-17': 10 },
        lastCheckedUtc: '2026-12-18T09:00:00Z',
        nowMs,
      }),
    ).toBeNull()
  })

  it('uses trailing lookback window once older history exists', () => {
    const nowMs = Date.parse('2027-02-01T10:00:00Z')
    expect(
      selectMsStoreDateRange({
        startDate: '2026-12-15',
        todayUtc: '2027-02-01',
        daily: { '2026-12-17': 10 },
        lastCheckedUtc: '2027-02-01T06:00:00Z',
        nowMs,
        lookbackDays: 14,
      }),
    ).toEqual({ startDate: '2027-01-18', endDate: '2027-02-01' })
  })
})

describe('syncMsStoreStats', () => {
  it('authenticates via GitHub OIDC, follows pagination, and preserves older days', async () => {
    const seenUrls: string[] = []
    const fakeFetch = (async (input, init) => {
      const url = String(input)
      seenUrls.push(url)
      if (url.startsWith('https://oidc.example/token')) {
        expect(url).toContain('audience=api%3A%2F%2FAzureADTokenExchange')
        expect((init?.headers as Record<string, string>)?.Authorization).toBe('Bearer gh-req-tok')
        return new Response(JSON.stringify({ value: 'oidc-jwt-123' }), { status: 200 })
      }
      if (url === `https://login.microsoftonline.com/${TENANT_ID}/oauth2/v2.0/token`) {
        const body = String(init?.body ?? '')
        expect(body).toContain('client_assertion=oidc-jwt-123')
        expect(body).toContain('scope=https%3A%2F%2Fmanage.devcenter.microsoft.com%2F.default')
        return new Response(JSON.stringify({ access_token: 'entra-access-tok' }), { status: 200 })
      }
      if (url.includes('analytics/appacquisitions') && !url.includes('skip=1')) {
        expect((init?.headers as Record<string, string>)?.Authorization).toBe(
          'Bearer entra-access-tok',
        )
        return new Response(
          JSON.stringify({
            Value: [
              {
                applicationId: DEFAULT_MS_STORE_APP_ID,
                date: '2026-12-17',
                acquisitionQuantity: 40,
              },
            ],
            '@nextLink': 'analytics/appacquisitions?applicationId=9N4S71CQXZWH&skip=1',
          }),
          { status: 200 },
        )
      }
      if (url.includes('skip=1')) {
        return new Response(
          JSON.stringify({
            Value: [
              {
                applicationId: DEFAULT_MS_STORE_APP_ID,
                date: '2026-12-17',
                acquisitionQuantity: 5,
              },
              {
                applicationId: DEFAULT_MS_STORE_APP_ID,
                date: '2026-12-18',
                acquisitionQuantity: 30,
              },
            ],
          }),
          { status: 200 },
        )
      }
      return new Response('unexpected', { status: 500 })
    }) as typeof fetch

    const initial = createEmptyMsStoreState()
    initial.daily = { '2026-12-16': 15 }
    initial.lastCheckedUtc = '2026-12-18T00:00:00Z'

    const result = await syncMsStoreStats({
      state: initial,
      now: new Date('2026-12-18T05:00:00Z'),
      env: {
        MSSTORE_TENANT_ID: TENANT_ID,
        MSSTORE_CLIENT_ID: CLIENT_ID,
        ACTIONS_ID_TOKEN_REQUEST_URL: 'https://oidc.example/token',
        ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'gh-req-tok',
      },
      fetchImpl: fakeFetch,
      warn: () => {},
    })

    expect(result.total).toBe(90)
    expect(result.state.daily).toEqual({
      '2026-12-16': 15,
      '2026-12-17': 45,
      '2026-12-18': 30,
    })
    expect(sumMsStoreTotal(result.state)).toBe(90)
    expect(seenUrls.some((u) => u.includes('groupby=date'))).toBe(true)
  })

  it('retries without groupby when the API rejects groupby=date with HTTP 400', async () => {
    let calls = 0
    const fakeFetch = (async (input) => {
      const url = String(input)
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ access_token: 'tok-secret' }), { status: 200 })
      }
      if (url.includes('analytics/appacquisitions')) {
        calls++
        if (url.includes('groupby=date')) {
          return new Response('bad request', { status: 400 })
        }
        return new Response(
          JSON.stringify({
            Value: [
              {
                applicationId: DEFAULT_MS_STORE_APP_ID,
                date: '2026-12-17',
                acquisitionQuantity: 11,
              },
              {
                applicationId: DEFAULT_MS_STORE_APP_ID,
                date: '2026-12-17',
                acquisitionQuantity: 9,
              },
            ],
          }),
          { status: 200 },
        )
      }
      return new Response('not found', { status: 404 })
    }) as typeof fetch

    const result = await syncMsStoreStats({
      state: createEmptyMsStoreState(),
      now: new Date('2026-12-18T05:00:00Z'),
      env: {
        MSSTORE_STATS_TENANT_ID: TENANT_ID,
        MSSTORE_STATS_CLIENT_ID: CLIENT_ID,
        MSSTORE_STATS_CLIENT_SECRET: 'test-secret',
      },
      fetchImpl: fakeFetch,
      warn: () => {},
    })

    expect(calls).toBe(2)
    expect(result.total).toBe(20)
    expect(result.state.daily).toEqual({ '2026-12-17': 20 })
  })

  it('preserves existing counts when credentials are missing or API fails', async () => {
    const existing = createEmptyMsStoreState()
    existing.daily = { '2026-12-17': 77 }

    const warnings: string[] = []
    const skipped = await syncMsStoreStats({
      state: existing,
      env: {},
      now: new Date('2026-12-18T05:00:00Z'),
      warn: (m) => warnings.push(m),
    })
    expect(skipped.total).toBe(77)
    expect(warnings).toEqual([])

    const failed = await syncMsStoreStats({
      state: existing,
      env: {
        MSSTORE_STATS_TENANT_ID: TENANT_ID,
        MSSTORE_STATS_CLIENT_ID: CLIENT_ID,
        MSSTORE_STATS_CLIENT_SECRET: 'test-secret',
      },
      now: new Date('2026-12-18T05:00:00Z'),
      fetchImpl: (async (input) => {
        if (String(input).includes('/oauth2/v2.0/token')) {
          return new Response(JSON.stringify({ access_token: 'tok' }), { status: 200 })
        }
        return new Response('forbidden', { status: 403 })
      }) as typeof fetch,
      warn: (m) => warnings.push(m),
    })
    expect(failed.total).toBe(77)
    expect(failed.errorStatus).toBe(403)
    expect(warnings[0]).toMatch(/HTTP 403/)
  })
})
