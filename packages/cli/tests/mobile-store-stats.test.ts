import { generateKeyPairSync, verify as cryptoVerify } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import {
  createAppStoreConnectJwt,
  createEmptyStoreState,
  createGoogleServiceAccountJwt,
  decodeGooglePlayCsvBuffer,
  decodeGzipOrUtf8,
  parseAppStoreSalesTsv,
  parseGooglePlayInstallsCsv,
  selectIosDatesToFetch,
  sumStoreTotals,
  syncMobileStoreStats,
} from '../../../tools/mobile-store-stats.mjs'

const SAMPLE_APPLE_TSV = [
  'Provider\tProvider Country\tSKU\tDeveloper\tTitle\tVersion\tProduct Type Identifier\tUnits\tDeveloper Proceeds\tBegin Date\tEnd Date\tCustomer Currency\tCountry Code\tCurrency of Proceeds\tApple Identifier\tCustomer Price\tPromo Code\tParent Identifier\tSubscription\tPeriod\tCategory\tCMB\tDevice\tSupported Platforms\tProceeds Reason\tPreserved Pricing\tClient\tOrder Type',
  'APPLE\tUS\tIEUM\tJunil\tIeumOffice\t1.0\t1F\t12\t0.00\t12/08/2026\t12/08/2026\tKRW\tKR\tKRW\t6840882729\t0.00\t\t\t\t\tProductivity\t\tiPhone\tiOS\t\t\t\t',
  'APPLE\tUS\tIEUM\tJunil\tIeumOffice\t1.0\t1T\t5\t0.00\t12/08/2026\t12/08/2026\tKRW\tKR\tKRW\t6840882729\t0.00\t\t\t\t\tProductivity\t\tiPad\tiOS\t\t\t\t',
  'APPLE\tUS\tIEUM\tJunil\tIeumOffice\t1.0\t1\t3\t0.00\t12/08/2026\t12/08/2026\tUSD\tUS\tUSD\t6840882729\t0.00\t\t\t\t\tProductivity\t\tiPhone\tiOS\t\t\t\t',
  // Redownload (3F) and update (7F) must be excluded.
  'APPLE\tUS\tIEUM\tJunil\tIeumOffice\t1.0\t3F\t9\t0.00\t12/08/2026\t12/08/2026\tKRW\tKR\tKRW\t6840882729\t0.00\t\t\t\t\tProductivity\t\tiPhone\tiOS\t\t\t\t',
  'APPLE\tUS\tIEUM\tJunil\tIeumOffice\t1.0.1\t7F\t40\t0.00\t12/08/2026\t12/08/2026\tKRW\tKR\tKRW\t6840882729\t0.00\t\t\t\t\tProductivity\t\tiPhone\tiOS\t\t\t\t',
  // Different app must be excluded.
  'APPLE\tUS\tOTHER\tJunil\tOtherApp\t1.0\t1F\t99\t0.00\t12/08/2026\t12/08/2026\tKRW\tKR\tKRW\t1111111111\t0.00\t\t\t\t\tUtilities\t\tiPhone\tiOS\t\t\t\t',
].join('\n')

const SAMPLE_PLAY_CSV = [
  'Date,Package Name,Daily Device Installs,Daily Device Uninstalls,Daily Device Upgrades,Total User Installs,Daily User Installs,Daily User Uninstalls,Active Device Installs,Install events,Update events,Uninstall events',
  '2026-12-15,com.ieumoffice.mobile,30,2,5,0,24,1,24,30,5,2',
  '2026-12-16,com.ieumoffice.mobile,45,3,10,0,36,2,58,45,10,3',
  '2026-12-16,com.other.app,99,0,0,0,99,0,99,99,0,0',
].join('\r\n')

describe('parseAppStoreSalesTsv', () => {
  it('sums only first-time download rows (1, 1F, 1T) for the target Apple ID', () => {
    expect(parseAppStoreSalesTsv(SAMPLE_APPLE_TSV, '6840882729')).toBe(20)
  })

  it('decodes gzipped sales reports transparently', () => {
    const gz = gzipSync(Buffer.from(SAMPLE_APPLE_TSV, 'utf8'))
    expect(parseAppStoreSalesTsv(decodeGzipOrUtf8(gz), '6840882729')).toBe(20)
  })
})

describe('parseGooglePlayInstallsCsv', () => {
  it('decodes UTF-16LE with BOM and extracts Daily User Installs for the package', () => {
    const bom = Buffer.from([0xff, 0xfe])
    const payload = Buffer.concat([bom, Buffer.from(SAMPLE_PLAY_CSV, 'utf16le')])
    const decoded = decodeGooglePlayCsvBuffer(payload)
    expect(parseGooglePlayInstallsCsv(decoded, 'com.ieumoffice.mobile')).toEqual({
      '2026-12-15': 24,
      '2026-12-16': 36,
    })
  })
})

describe('JWT signing', () => {
  it('signs a valid ES256 App Store Connect JWT', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    const jwt = createAppStoreConnectJwt({
      keyId: 'KEY123',
      issuerId: 'ISS456',
      privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      nowSec: 1_700_000_000,
    })
    const [head, body, sig] = jwt.split('.')
    expect(JSON.parse(Buffer.from(head, 'base64url').toString('utf8'))).toEqual({
      alg: 'ES256',
      kid: 'KEY123',
      typ: 'JWT',
    })
    expect(JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))).toEqual({
      iss: 'ISS456',
      iat: 1_700_000_000,
      exp: 1_700_001_200,
      aud: 'appstoreconnect-v1',
    })
    expect(
      cryptoVerify(
        'sha256',
        Buffer.from(`${head}.${body}`),
        { key: publicKey, dsaEncoding: 'ieee-p1363' },
        Buffer.from(sig, 'base64url'),
      ),
    ).toBe(true)
  })

  it('signs a valid RS256 Google service account JWT', () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const jwt = createGoogleServiceAccountJwt({
      clientEmail: 'stats@example.iam.gserviceaccount.com',
      privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      scope: 'https://www.googleapis.com/auth/devstorage.read_only',
      nowSec: 1_700_000_000,
    })
    const [head, body, sig] = jwt.split('.')
    expect(JSON.parse(Buffer.from(head, 'base64url').toString('utf8'))).toEqual({
      alg: 'RS256',
      typ: 'JWT',
    })
    expect(
      cryptoVerify(
        'RSA-SHA256',
        Buffer.from(`${head}.${body}`),
        publicKey,
        Buffer.from(sig, 'base64url'),
      ),
    ).toBe(true)
  })
})

describe('selectIosDatesToFetch', () => {
  it('returns missing dates through yesterday UTC and throttles recent retries', () => {
    const nowMs = Date.parse('2026-12-11T10:00:00Z')
    expect(
      selectIosDatesToFetch({
        startDate: '2026-12-08',
        todayUtc: '2026-12-11',
        daily: {},
        lastCheckedUtc: null,
        nowMs,
      }),
    ).toEqual(['2026-12-08', '2026-12-09', '2026-12-10'])

    // Only yesterday is missing and we just checked 30 minutes ago -> skip.
    expect(
      selectIosDatesToFetch({
        startDate: '2026-12-08',
        todayUtc: '2026-12-11',
        daily: { '2026-12-08': 10, '2026-12-09': 5 },
        lastCheckedUtc: '2026-12-11T09:30:00Z',
        nowMs,
      }),
    ).toEqual([])
  })
})

describe('syncMobileStoreStats', () => {
  it('fetches iOS and Android reports and sums daily counts', async () => {
    const ec = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const gzApple = gzipSync(Buffer.from(SAMPLE_APPLE_TSV, 'utf8'))
    const playBuf = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from(SAMPLE_PLAY_CSV, 'utf16le'),
    ])

    const fakeFetch = (async (input) => {
      const url = String(input)
      if (url.startsWith('https://api.appstoreconnect.apple.com/v1/salesReports')) {
        if (url.includes('2026-12-08')) {
          return new Response(gzApple, { status: 200 })
        }
        return new Response('not found', { status: 404 })
      }
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'tok-123' }), { status: 200 })
      }
      if (url.includes('storage.googleapis.com') && url.includes('202612')) {
        return new Response(playBuf, { status: 200 })
      }
      return new Response('not found', { status: 404 })
    }) as typeof fetch

    const result = await syncMobileStoreStats({
      state: createEmptyStoreState(),
      now: new Date('2026-12-16T18:00:00Z'),
      env: {
        APP_STORE_CONNECT_VENDOR_NUMBER: '80000001',
        APP_STORE_CONNECT_STATS_KEY_ID: 'K1',
        APP_STORE_CONNECT_STATS_ISSUER_ID: 'I1',
        APP_STORE_CONNECT_STATS_KEY_P8: ec.privateKey
          .export({ type: 'pkcs8', format: 'pem' })
          .toString(),
        GOOGLE_PLAY_STATS_BUCKET: 'pubsite_prod_rev_123456',
        GOOGLE_PLAY_STATS_SERVICE_ACCOUNT_JSON: JSON.stringify({
          client_email: 'stats@example.iam.gserviceaccount.com',
          private_key: rsa.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
        }),
      },
      fetchImpl: fakeFetch,
      warn: () => {},
    })

    expect(result.totals).toEqual({ ios: 20, android: 60 })
    expect(result.state.ios.daily['2026-12-08']).toBe(20)
    // Settled 404 days older than 3 days are cached as 0; recent 404 days stay unset.
    expect(result.state.ios.daily['2026-12-10']).toBe(0)
    expect(result.state.ios.daily['2026-12-15']).toBeUndefined()
    expect(sumStoreTotals(result.state)).toEqual({ ios: 20, android: 60 })
  })

  it('preserves existing counts when credentials are missing or API fails', async () => {
    const existing = createEmptyStoreState()
    existing.ios.daily = { '2026-12-08': 55 }
    existing.android.daily = { '2026-12-15': 12 }

    const warnings: string[] = []
    const result = await syncMobileStoreStats({
      state: existing,
      env: {},
      now: new Date('2026-12-16T18:00:00Z'),
      warn: (m) => warnings.push(m),
    })

    expect(result.totals).toEqual({ ios: 55, android: 12 })
    expect(warnings).toEqual([])
  })
})
