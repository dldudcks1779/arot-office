/**
 * The ChatGPT sign-in, the stored session and keeping it fresh (decision
 * 0081). Nothing here reaches OpenAI: the token, key and revocation endpoints
 * are a fake fetch, and the "browser" is a request this test makes to the
 * loopback server itself.
 */
import { generateKeyPairSync, sign, type JsonWebKey } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  CHATGPT_DYNAMIC_CLIENT_ID,
  CHATGPT_ISSUER,
  CHATGPT_JWKS_URL,
  CHATGPT_OIDC_CONFIG_URL,
  CHATGPT_PLAN_SCOPE,
  CHATGPT_RESOURCE,
  CHATGPT_SCOPES,
  CHATGPT_TOKEN_URL,
  chatGptAuthorizeUrl,
  exchangeChatGptCode,
  refreshChatGptTokens,
  verifyChatGptIdToken,
} from '../src/chatgpt/oauth'
import {
  CHATGPT_CONNECTION_FILE,
  chatGptConnectionOf,
  createChatGptConnectionFileStore,
  createChatGptConnectionMemoryStore,
} from '../src/chatgpt/credentials'
import { createChatGptConnection } from '../src/chatgpt/connection'
import { detectChatGptConnection } from '../src/chatgpt/status'
import { AiRunError } from '../src/run-error'
import { setAiSecretCodec } from '../src/settings-secrets'

const PAGES = {
  done: { lang: 'en', title: 'Connected', body: 'Go back' },
  failed: { lang: 'en', title: 'Not connected', body: 'Try again' },
}

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const JWK = { ...(publicKey.export({ format: 'jwk' }) as JsonWebKey), kid: 'k1', alg: 'RS256' }

function idToken(claims: Record<string, unknown>, kid = 'k1'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid })).toString('base64url')
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
  const signature = sign('sha256', Buffer.from(`${header}.${payload}`), privateKey)
  return `${header}.${payload}.${signature.toString('base64url')}`
}

const NOW = 1_800_000_000_000

function claims(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    iss: CHATGPT_ISSUER,
    aud: 'oaiapp_1',
    sub: 'user-123',
    email: 'someone@example.com',
    exp: Math.floor(NOW / 1000) + 3600,
    ...extra,
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

interface FakeOpenAi {
  fetch: (url: string, init: RequestInit) => Promise<Response>
  calls: Array<{ url: string; body: URLSearchParams | null }>
}

function fakeOpenAi(token: (body: URLSearchParams) => Response): FakeOpenAi {
  const calls: FakeOpenAi['calls'] = []
  return {
    calls,
    fetch: async (url, init) => {
      const body = typeof init.body === 'string' ? new URLSearchParams(init.body) : null
      calls.push({ url, body })
      if (url === CHATGPT_TOKEN_URL && body) return token(body)
      if (url === CHATGPT_JWKS_URL) return json({ keys: [JWK] })
      if (url === CHATGPT_OIDC_CONFIG_URL) {
        return json({ revocation_endpoint: `${CHATGPT_ISSUER}/oauth/revoke` })
      }
      if (url === `${CHATGPT_ISSUER}/oauth/revoke`) return new Response('', { status: 200 })
      return new Response('not found', { status: 404 })
    },
  }
}

/** a browser that signs in: it follows the page address back to the loopback server */
function browserReturning(params: (authorize: URL) => Record<string, string>) {
  const opened: URL[] = []
  return {
    opened,
    open: async (url: string): Promise<boolean> => {
      const authorize = new URL(url)
      opened.push(authorize)
      const back = new URL(authorize.searchParams.get('redirect_uri')!)
      for (const [key, value] of Object.entries(params(authorize)))
        back.searchParams.set(key, value)
      // the browser comes back a moment later, like a real one
      setTimeout(() => void fetch(back).catch(() => undefined), 5)
      return true
    },
  }
}

function signedInTokens(nonce: string, scope = CHATGPT_SCOPES.join(' ')): Response {
  return json({
    access_token: 'access-1',
    refresh_token: 'refresh-1',
    id_token: idToken(claims({ nonce })),
    token_type: 'Bearer',
    expires_in: 3600,
    scope,
  })
}

afterEach(() => setAiSecretCodec(null))

describe('the sign-in page address', () => {
  it('asks for the plan scope on the API resource, with PKCE, state and nonce', () => {
    const url = new URL(
      chatGptAuthorizeUrl({
        port: 4321,
        challenge: 'c',
        state: 's',
        nonce: 'n',
        hostId: 'urn:uuid:00000000-0000-4000-8000-000000000000',
        agentName: 'IeumOffice',
      }),
    )
    expect(`${url.origin}${url.pathname}`).toBe(`${CHATGPT_ISSUER}/api/accounts/authorize`)
    const p = url.searchParams
    expect(p.get('client_id')).toBe(CHATGPT_DYNAMIC_CLIENT_ID)
    expect(p.get('agent_name_hint')).toBe('IeumOffice')
    expect(p.get('redirect_uri')).toBe('http://127.0.0.1:4321/auth/callback')
    expect(p.get('scope')?.split(' ')).toContain(CHATGPT_PLAN_SCOPE)
    expect(p.get('resource')).toBe(CHATGPT_RESOURCE)
    expect(p.get('code_challenge_method')).toBe('S256')
    expect(p.get('state')).toBe('s')
    expect(p.get('nonce')).toBe('n')
    expect(p.get('response_type')).toBe('code')
  })

  it('reuses an issued client id without the name hint', () => {
    const url = new URL(
      chatGptAuthorizeUrl({
        port: 1,
        challenge: 'c',
        state: 's',
        nonce: 'n',
        hostId: 'urn:uuid:00000000-0000-4000-8000-000000000000',
        clientId: 'oaiapp_1',
        agentName: 'IeumOffice',
      }),
    )
    expect(url.searchParams.get('client_id')).toBe('oaiapp_1')
    expect(url.searchParams.has('agent_name_hint')).toBe(false)
  })

  it('comes back to the path the attempt names', () => {
    const url = new URL(
      chatGptAuthorizeUrl({
        port: 1,
        challenge: 'c',
        state: 's',
        nonce: 'n',
        hostId: 'urn:uuid:00000000-0000-4000-8000-000000000000',
        clientId: 'oaiapp_1',
        callbackPath: '/callback',
        agentName: 'IeumOffice',
      }),
    )
    expect(url.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:1/callback')
  })
})

describe('trading the code for tokens', () => {
  const request = { code: 'c', clientId: 'oaiapp_1', verifier: 'v', port: 4321 }
  const used = (): Response => json({ error: 'invalid_grant' }, 400)

  it('sends the callback address the code was asked for with', async () => {
    const sent: string[] = []
    const fetchImpl = async (_url: string, init: RequestInit): Promise<Response> => {
      sent.push(new URLSearchParams(String(init.body)).get('redirect_uri') ?? '')
      return used()
    }
    await exchangeChatGptCode(request, fetchImpl)
    await exchangeChatGptCode({ ...request, callbackPath: '/callback' }, fetchImpl)
    expect(sent).toEqual(['http://127.0.0.1:4321/auth/callback', 'http://127.0.0.1:4321/callback'])
  })

  it('reads a used code it had to send twice as the network, not as OpenAI refusing', async () => {
    for (const why of ['failed', 'busy'] as const) {
      const result = await exchangeChatGptCode(request, async (_url, _init, watch) => {
        // the first try did not come back and the same code went out again
        watch?.onResend?.(why)
        return used()
      })
      expect(result).toEqual({
        ok: false,
        reason: 'network',
        step: 'token-resent',
        httpStatus: 400,
        oauthError: 'invalid_grant',
      })
    }
  })

  it('keeps a refusal as one when the code reached OpenAI once', async () => {
    const once = await exchangeChatGptCode(request, async () => used())
    expect(once).toMatchObject({ reason: 'denied', step: 'token-refused' })
    // a block page answered the first try: OpenAI saw the code only the second time
    const pastBlock = await exchangeChatGptCode(request, async (_url, _init, watch) => {
      watch?.onResend?.('blocked')
      return used()
    })
    expect(pastBlock).toMatchObject({ reason: 'denied', step: 'token-refused' })
    // another refusal of a code sent twice is still OpenAI's own answer
    const policy = await exchangeChatGptCode(request, async (_url, _init, watch) => {
      watch?.onResend?.('failed')
      return json({ error: '3p_delegated_access_policy_denied' }, 403)
    })
    expect(policy).toEqual({
      ok: false,
      reason: 'denied',
      step: 'token-refused',
      httpStatus: 403,
      oauthError: '3p_delegated_access_policy_denied',
    })
  })
})

describe('the ID token', () => {
  const now = Math.floor(NOW / 1000)
  it('is accepted when signed by a published key for this client and nonce', () => {
    expect(
      verifyChatGptIdToken(
        idToken(claims({ nonce: 'n' })),
        { clientId: 'oaiapp_1', nonce: 'n' },
        [JWK],
        now,
      ),
    ).toEqual({ subject: 'user-123', email: 'someone@example.com' })
  })

  it('is refused for another audience, issuer, nonce, an expiry, or a bad signature', () => {
    const keys = [JWK]
    const expected = { clientId: 'oaiapp_1', nonce: 'n' }
    expect(
      verifyChatGptIdToken(idToken(claims({ nonce: 'n', aud: 'other' })), expected, keys, now),
    ).toBeNull()
    expect(
      verifyChatGptIdToken(
        idToken(claims({ nonce: 'n', iss: 'https://evil.example' })),
        expected,
        keys,
        now,
      ),
    ).toBeNull()
    expect(verifyChatGptIdToken(idToken(claims({ nonce: 'x' })), expected, keys, now)).toBeNull()
    expect(
      verifyChatGptIdToken(idToken(claims({ nonce: 'n', exp: now - 3600 })), expected, keys, now),
    ).toBeNull()
    const token = idToken(claims({ nonce: 'n' }))
    const forged = `${token.slice(0, token.lastIndexOf('.'))}.${Buffer.from('nope').toString('base64url')}`
    expect(verifyChatGptIdToken(forged, expected, keys, now)).toBeNull()
    expect(
      verifyChatGptIdToken(idToken(claims({ nonce: 'n' }), 'unknown-kid'), expected, keys, now),
    ).toBeNull()
    expect(verifyChatGptIdToken('not.a.token', expected, keys, now)).toBeNull()
  })
})

describe('refreshing the tokens', () => {
  it('reads a revoked or reused refresh token as signed out, and a 5xx as passing', async () => {
    for (const error of ['invalid_grant', 'refresh_token_reused', 'refresh_token_expired']) {
      const result = await refreshChatGptTokens(
        { clientId: 'oaiapp_1', refreshToken: 'r' },
        async () => json({ error }, 400),
      )
      expect(result).toEqual({ ok: false, reason: 'signed-out' })
    }
    expect(
      await refreshChatGptTokens({ clientId: 'c', refreshToken: 'r' }, async () => json({}, 503)),
    ).toEqual({ ok: false, reason: 'failed' })
    expect(
      await refreshChatGptTokens({ clientId: 'c', refreshToken: 'r' }, async () =>
        json({ error: 'slow_down' }, 400),
      ),
    ).toEqual({ ok: false, reason: 'failed' })
  })
})

describe('the stored connection', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'chatgpt-store-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('seals the tokens, keeps no e-mail address, and reads them back', async () => {
    setAiSecretCodec({
      seal: (v) => `sealed:v1:${Buffer.from(v).toString('base64')}`,
      open: (v) => Buffer.from(v.slice(10), 'base64').toString(),
    })
    const store = createChatGptConnectionFileStore(dir)
    const first = await store.read()
    await store.write({
      hostId: first.hostId,
      clientId: 'oaiapp_1',
      subject: 'user-123',
      session: {
        accessToken: 'access-1',
        refreshToken: 'refresh-1',
        idToken: idToken(claims()),
        expiresAt: NOW,
        scopes: [CHATGPT_PLAN_SCOPE],
      },
    })
    const raw = await readFile(join(dir, CHATGPT_CONNECTION_FILE), 'utf8')
    expect(raw).not.toContain('access-1')
    expect(raw).not.toContain('refresh-1')
    expect(raw).not.toContain('someone@example.com')
    const back = await store.read()
    expect(back.hostId).toBe(first.hostId)
    expect(back.session?.accessToken).toBe('access-1')
    expect(back.session?.refreshToken).toBe('refresh-1')
  })

  it('keeps the callback path with the client id it was issued for', async () => {
    const store = createChatGptConnectionFileStore(dir)
    const { hostId } = await store.read()
    await store.write({ hostId, clientId: 'oaiapp_1', callbackPath: '/auth/callback' })
    expect(await store.read()).toMatchObject({
      clientId: 'oaiapp_1',
      callbackPath: '/auth/callback',
    })
    // a record of an earlier version has none
    expect(chatGptConnectionOf({ hostId, clientId: 'oaiapp_1' }).callbackPath).toBeUndefined()
    // a path without its client id, or a value that is no path, is dropped
    expect(chatGptConnectionOf({ hostId, callbackPath: '/callback' }).callbackPath).toBeUndefined()
    expect(
      chatGptConnectionOf({ hostId, clientId: 'oaiapp_1', callbackPath: 'http://x.example/cb' })
        .callbackPath,
    ).toBeUndefined()
  })

  it('keeps the host id from before the first sign-in, and never over an existing file', async () => {
    const file = join(dir, CHATGPT_CONNECTION_FILE)
    const first = createChatGptConnectionFileStore(dir)
    await first.keepHost!()
    const { hostId } = await first.read()
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ hostId })
    // the app was restarted: still the same host
    const second = createChatGptConnectionFileStore(dir)
    await second.keepHost!()
    expect((await second.read()).hostId).toBe(hostId)
    await writeFile(file, 'not json')
    await second.keepHost!()
    expect(await readFile(file, 'utf8')).toBe('not json')
  })

  it('reads tokens it cannot open, or a broken file, as no session', async () => {
    setAiSecretCodec({ seal: () => null, open: () => null })
    const path = join(dir, CHATGPT_CONNECTION_FILE)
    await writeFile(
      path,
      JSON.stringify({
        hostId: 'urn:uuid:00000000-0000-4000-8000-000000000000',
        clientId: 'oaiapp_1',
        session: { accessToken: 'sealed:v1:AAAA', refreshToken: 'sealed:v1:BBBB', expiresAt: NOW },
      }),
    )
    const record = await createChatGptConnectionFileStore(dir).read()
    expect(record.clientId).toBe('oaiapp_1')
    expect(record.session).toBeUndefined()
    expect(chatGptConnectionOf('nonsense').hostId).toMatch(/^urn:uuid:/)
  })
})

// real loopback requests: a loaded test run needs more than the default five seconds
describe('the connection', { timeout: 20_000 }, () => {
  it('signs in through the browser and the loopback server, then reports ready', async () => {
    const store = createChatGptConnectionMemoryStore()
    let nonce = ''
    const openai = fakeOpenAi((body) => {
      expect(body.get('grant_type')).toBe('authorization_code')
      expect(body.get('client_id')).toBe('oaiapp_1')
      expect(body.get('code')).toBe('code-1')
      expect(body.get('code_verifier')).toBeTruthy()
      expect(body.get('resource')).toBe(CHATGPT_RESOURCE)
      return signedInTokens(nonce)
    })
    const browser = browserReturning((authorize) => {
      nonce = authorize.searchParams.get('nonce')!
      return { code: 'code-1', state: authorize.searchParams.get('state')!, client_id: 'oaiapp_1' }
    })
    const connection = createChatGptConnection({
      store,
      agentName: 'IeumOffice',
      fetch: openai.fetch,
      now: () => NOW,
    })
    let changes = 0
    connection.onChange(() => changes++)
    expect(await connection.signIn({ openBrowser: browser.open, pages: PAGES })).toEqual({
      ok: true,
    })
    expect(browser.opened[0]?.searchParams.get('redirect_uri')).toMatch(
      /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/,
    )
    expect(changes).toBe(1)
    expect(await connection.state()).toEqual({ signedIn: true, account: 'someone@example.com' })
    expect(store.current()).toMatchObject({
      clientId: 'oaiapp_1',
      callbackPath: '/auth/callback',
      subject: 'user-123',
    })
    expect(JSON.stringify(store.current())).not.toContain('someone@example.com')
    expect(await connection.accessToken()).toBe('access-1')
    expect(await detectChatGptConnection(connection)).toEqual({
      provider: 'chatgpt',
      state: 'ready',
      loginMethod: 'subscription',
      account: 'someone@example.com',
    })
  })

  it('ignores a request to the callback with another state, and stores nothing on a refusal', async () => {
    const store = createChatGptConnectionMemoryStore()
    const openai = fakeOpenAi(() => json({}, 500))
    const connection = createChatGptConnection({
      store,
      agentName: 'x',
      fetch: openai.fetch,
      now: () => NOW,
    })
    const browser = {
      open: async (url: string) => {
        const back = new URL(new URL(url).searchParams.get('redirect_uri')!)
        const state = new URL(url).searchParams.get('state')!
        setTimeout(async () => {
          const wrong = new URL(back)
          wrong.searchParams.set('state', 'forged')
          wrong.searchParams.set('code', 'x')
          wrong.searchParams.set('client_id', 'y')
          expect((await fetch(wrong)).status).toBe(404)
          back.searchParams.set('state', state)
          back.searchParams.set('error', 'access_denied')
          await fetch(back)
        }, 5)
        return true
      },
    }
    expect(await connection.signIn({ openBrowser: browser.open, pages: PAGES })).toEqual({
      ok: false,
      reason: 'denied',
      step: 'callback-error',
      oauthError: 'access_denied',
    })
    expect(store.current().session).toBeUndefined()
    expect(openai.calls.filter((call) => call.url === CHATGPT_TOKEN_URL)).toHaveLength(0)
  })

  it('refuses a sign-in that did not allow the plan', async () => {
    const store = createChatGptConnectionMemoryStore()
    let nonce = ''
    const openai = fakeOpenAi(() => signedInTokens(nonce, 'openid profile email offline_access'))
    const browser = browserReturning((authorize) => {
      nonce = authorize.searchParams.get('nonce')!
      return { code: 'c', state: authorize.searchParams.get('state')!, client_id: 'oaiapp_1' }
    })
    const connection = createChatGptConnection({
      store,
      agentName: 'x',
      fetch: openai.fetch,
      now: () => NOW,
    })
    expect(await connection.signIn({ openBrowser: browser.open, pages: PAGES })).toEqual({
      ok: false,
      reason: 'no-plan',
      step: 'plan-scope-missing',
    })
    expect(store.current().session).toBeUndefined()
  })

  /**
   * A sign-in that comes back from the browser with these parameters (by
   * default a code for `oaiapp_1`), then meets this token answer; `fetch`
   * can stand in for OpenAI's answers on the way.
   */
  async function signInMeeting(
    token: (nonce: string) => Response,
    options: {
      back?: (state: string) => Record<string, string>
      fetch?: (url: string, init: RequestInit, openai: FakeOpenAi) => Promise<Response>
    } = {},
  ) {
    const store = createChatGptConnectionMemoryStore()
    let nonce = ''
    const openai = fakeOpenAi(() => token(nonce))
    const browser = browserReturning((authorize) => {
      nonce = authorize.searchParams.get('nonce')!
      const state = authorize.searchParams.get('state')!
      return options.back ? options.back(state) : { code: 'c', state, client_id: 'oaiapp_1' }
    })
    const fetchVia = options.fetch
    const connection = createChatGptConnection({
      store,
      agentName: 'x',
      fetch: fetchVia ? (url, init) => fetchVia(url, init, openai) : openai.fetch,
      now: () => NOW,
    })
    const result = await connection.signIn({ openBrowser: browser.open, pages: PAGES })
    return { result, store }
  }

  // OpenAI documents `scope` as always in the token answer; one without it is no grant
  it('says the scope was missing, apart from a plan not granted, and stores nothing', async () => {
    const { result, store } = await signInMeeting((nonce) =>
      json({
        access_token: 'access-1',
        refresh_token: 'refresh-1',
        id_token: idToken(claims({ nonce })),
        token_type: 'Bearer',
        expires_in: 3600,
      }),
    )
    expect(result).toEqual({ ok: false, reason: 'no-plan', step: 'scope-missing' })
    expect(store.current().session).toBeUndefined()
  })

  it('does not take a workspace plan in the ID token for the plan scope', async () => {
    const { result, store } = await signInMeeting((nonce) =>
      json({
        access_token: 'access-1',
        refresh_token: 'refresh-1',
        id_token: idToken(
          claims({
            nonce,
            'https://api.openai.com/auth': { chatgpt_plan_type: 'team' },
          }),
        ),
        token_type: 'Bearer',
        expires_in: 3600,
        scope: 'openid profile email offline_access resource.invoke',
      }),
    )
    expect(result).toEqual({ ok: false, reason: 'no-plan', step: 'plan-scope-missing' })
    expect(store.current().session).toBeUndefined()
  })

  it('names a refused code with its status and OAuth error code, and nothing OpenAI wrote', async () => {
    const { result } = await signInMeeting(() =>
      json({ error: 'invalid_grant', error_description: 'code abc-123 was already used' }, 400),
    )
    expect(result).toEqual({
      ok: false,
      reason: 'denied',
      step: 'token-refused-again',
      httpStatus: 400,
      oauthError: 'invalid_grant',
    })
    expect(JSON.stringify(result)).not.toContain('abc-123')
  })

  // Reported from macOS in 2026-11: ChatGPT listed the app as connected, the token endpoint
  // answered 400 invalid_grant, and every new try registered the app anew and met the same.
  describe('a code refused as invalid_grant', () => {
    const refused = (): Response => json({ error: 'invalid_grant' }, 400)

    async function signInWith(
      answers: Array<(nonce: string) => Response>,
      store = createChatGptConnectionMemoryStore(),
      pages?: number,
    ) {
      let nonce = ''
      const openai = fakeOpenAi(() => (answers.shift() ?? refused)(nonce))
      const browser = browserReturning((authorize): Record<string, string> => {
        nonce = authorize.searchParams.get('nonce')!
        const n = browser.opened.length
        const state = authorize.searchParams.get('state')!
        // only a new registration's callback is sure to bring the id
        return n === 1
          ? { code: 'code-1', state, client_id: 'oaiapp_1' }
          : { code: `code-${n}`, state }
      })
      const connection = createChatGptConnection({
        store,
        agentName: 'IeumOffice',
        fetch: openai.fetch,
        now: () => NOW,
      })
      const openBrowser = async (url: string): Promise<boolean> => {
        // past `pages`, the page opens and nobody finishes it
        if (pages !== undefined && browser.opened.length >= pages) return true
        return browser.open(url)
      }
      const result = await connection.signIn({ openBrowser, pages: PAGES, timeoutMs: 400 })
      const exchanges = openai.calls.filter((call) => call.url === CHATGPT_TOKEN_URL)
      return { result, store, opened: browser.opened.map((url) => url.searchParams), exchanges }
    }

    it('signs in again at once with the issued client id, all else fresh', async () => {
      const { result, store, opened, exchanges } = await signInWith([refused, signedInTokens])
      expect(result).toEqual({ ok: true })
      const [first, second] = opened
      expect(opened).toHaveLength(2)
      expect(first!.get('client_id')).toBe(CHATGPT_DYNAMIC_CLIENT_ID)
      expect(second!.get('client_id')).toBe('oaiapp_1')
      expect(second!.has('agent_name_hint')).toBe(false)
      expect(second!.get('ext_agent_host_id')).toBe(first!.get('ext_agent_host_id'))
      expect(new URL(second!.get('redirect_uri')!).pathname).toBe('/auth/callback')
      for (const key of ['state', 'nonce', 'code_challenge'])
        expect(second!.get(key)).not.toBe(first!.get(key))
      // the refused code is never sent again
      expect(exchanges.map((call) => call.body!.get('code'))).toEqual(['code-1', 'code-2'])
      expect(exchanges.map((call) => call.body!.get('client_id'))).toEqual(['oaiapp_1', 'oaiapp_1'])
      expect(store.current()).toMatchObject({
        clientId: 'oaiapp_1',
        callbackPath: '/auth/callback',
      })
    })

    it('stops after the second refusal, and registers anew the next time', async () => {
      const { result, store, opened } = await signInWith([])
      expect(result).toMatchObject({ reason: 'denied', step: 'token-refused-again' })
      expect(opened).toHaveLength(2)
      expect(store.current().clientId).toBeUndefined()
    })

    it('lets go of a stored client id that is refused twice, keeping the host', async () => {
      const hostId = 'urn:uuid:00000000-0000-4000-8000-000000000001'
      const { store } = await signInWith(
        [],
        createChatGptConnectionMemoryStore({ hostId, clientId: 'oaiapp_1', callbackPath: '/x' }),
      )
      expect(store.current()).toEqual({ hostId })
    })

    it('leaves the session in use alone when signing in again is refused', async () => {
      const session = { accessToken: 'a', refreshToken: 'r', expiresAt: NOW + 1e6, scopes: [] }
      const record = {
        hostId: 'urn:uuid:00000000-0000-4000-8000-000000000001',
        clientId: 'oaiapp_1',
        callbackPath: '/auth/callback',
        session,
      }
      const { store } = await signInWith([], createChatGptConnectionMemoryStore(record))
      expect(store.current()).toEqual(record)
    })

    it('reports the refusal when nobody finishes the second page', async () => {
      const { result } = await signInWith([], undefined, 1)
      expect(result).toMatchObject({ reason: 'denied', step: 'token-refused' })
    })

    it('opens one page for any other failure', async () => {
      for (const answer of [
        () => json({ error: 'invalid_client' }, 400),
        () => json({ error: 'server_error' }, 500),
      ]) {
        const { result, opened } = await signInWith([answer])
        expect(result.ok).toBe(false)
        expect(opened).toHaveLength(1)
      }
    })
  })

  it('drops an OAuth error that is not an identifier, and reads a 5xx as unreachable', async () => {
    const { result } = await signInMeeting(() =>
      json({ error: 'Something went wrong <b>here</b>' }, 502),
    )
    expect(result).toEqual({ ok: false, reason: 'network', step: 'token-http', httpStatus: 502 })
  })

  it('keeps the error the browser came back with only when it is an identifier', async () => {
    const refused = await signInMeeting(() => json({}, 500), {
      back: (state) => ({ state, error: 'access_denied', error_description: 'User said no' }),
    })
    expect(refused.result).toEqual({
      ok: false,
      reason: 'denied',
      step: 'callback-error',
      oauthError: 'access_denied',
    })
    expect(JSON.stringify(refused.result)).not.toContain('User said no')
    const odd = await signInMeeting(() => json({}, 500), {
      back: (state) => ({ state, error: 'Something <went> wrong' }),
    })
    expect(odd.result).toEqual({ ok: false, reason: 'denied', step: 'callback-error' })
  })

  it('names a browser that came back without a client id', async () => {
    const { result } = await signInMeeting(() => json({}, 500), {
      back: (state) => ({ state, code: 'c' }),
    })
    expect(result).toEqual({ ok: false, reason: 'denied', step: 'callback-incomplete' })
  })

  it('signs an issued client id in again on its own path, the id left out of the callback', async () => {
    // a record of 0.12.12 or before: an issued id, registered on the old path, no path kept
    const store = createChatGptConnectionMemoryStore({
      hostId: 'urn:uuid:00000000-0000-4000-8000-000000000000',
      clientId: 'oaiapp_1',
      subject: 'user-123',
    })
    const oldPath = /^http:\/\/127\.0\.0\.1:\d+\/callback$/
    let nonce = ''
    const openai = fakeOpenAi((body) => {
      expect(body.get('client_id')).toBe('oaiapp_1')
      expect(body.get('redirect_uri')).toMatch(oldPath)
      return signedInTokens(nonce)
    })
    const browser = browserReturning((authorize) => {
      nonce = authorize.searchParams.get('nonce')!
      // OpenAI may leave the client id out when an issued one signs in again
      return { code: 'c', state: authorize.searchParams.get('state')! }
    })
    const connection = createChatGptConnection({
      store,
      agentName: 'x',
      fetch: openai.fetch,
      now: () => NOW,
    })
    expect(await connection.signIn({ openBrowser: browser.open, pages: PAGES })).toEqual({
      ok: true,
    })
    expect(browser.opened[0]?.searchParams.get('client_id')).toBe('oaiapp_1')
    expect(browser.opened[0]?.searchParams.get('redirect_uri')).toMatch(oldPath)
    expect(store.current()).toMatchObject({ clientId: 'oaiapp_1', callbackPath: '/callback' })
    expect(store.current().session?.accessToken).toBe('access-1')
  })

  it('refuses a callback naming another client id than the one signing in again', async () => {
    const store = createChatGptConnectionMemoryStore({
      hostId: 'urn:uuid:00000000-0000-4000-8000-000000000000',
      clientId: 'oaiapp_1',
      callbackPath: '/auth/callback',
      subject: 'user-123',
    })
    const tokenCalls: string[] = []
    const connection = createChatGptConnection({
      store,
      agentName: 'x',
      fetch: async (url) => {
        tokenCalls.push(url)
        return json({}, 500)
      },
      now: () => NOW,
    })
    const browser = browserReturning((authorize) => ({
      code: 'c',
      state: authorize.searchParams.get('state')!,
      client_id: 'oaiapp_2',
    }))
    expect(await connection.signIn({ openBrowser: browser.open, pages: PAGES })).toEqual({
      ok: false,
      reason: 'denied',
      step: 'callback-client-mismatch',
    })
    // the code is not traded, and the record keeps its own id
    expect(tokenCalls).toEqual([])
    expect(store.current()).toMatchObject({ clientId: 'oaiapp_1', callbackPath: '/auth/callback' })
  })

  it('answers the callback only on the path this attempt asked for', async () => {
    let nonce = ''
    const openai = fakeOpenAi(() => signedInTokens(nonce))
    const connection = createChatGptConnection({
      store: createChatGptConnectionMemoryStore(),
      agentName: 'x',
      fetch: openai.fetch,
      now: () => NOW,
    })
    let otherPath = 0
    const open = async (url: string): Promise<boolean> => {
      const authorize = new URL(url)
      nonce = authorize.searchParams.get('nonce')!
      const back = new URL(authorize.searchParams.get('redirect_uri')!)
      back.searchParams.set('state', authorize.searchParams.get('state')!)
      back.searchParams.set('code', 'c')
      back.searchParams.set('client_id', 'oaiapp_1')
      setTimeout(async () => {
        const other = new URL(back)
        other.pathname = '/callback'
        otherPath = (await fetch(other)).status
        await fetch(back)
      }, 5)
      return true
    }
    expect(await connection.signIn({ openBrowser: open, pages: PAGES })).toEqual({ ok: true })
    expect(otherPath).toBe(404)
  })

  it('names a token endpoint that cannot be reached, and an answer it cannot use', async () => {
    const unreachable = await signInMeeting(() => json({}), {
      fetch: async (url, init, openai) => {
        if (url === CHATGPT_TOKEN_URL) throw new TypeError('fetch failed')
        return openai.fetch(url, init)
      },
    })
    expect(unreachable.result).toEqual({
      ok: false,
      reason: 'network',
      step: 'token-unreachable',
    })
    const noRefresh = await signInMeeting(() =>
      json({ access_token: 'access-1', expires_in: 3600, scope: CHATGPT_SCOPES.join(' ') }),
    )
    expect(noRefresh.result).toEqual({ ok: false, reason: 'network', step: 'token-unreadable' })
    const notJson = await signInMeeting(() => new Response('<html>oops</html>', { status: 200 }))
    expect(notJson.result).toEqual({ ok: false, reason: 'network', step: 'token-unreadable' })
  })

  it('names a token answer without an ID token, and signing keys it cannot read', async () => {
    const noIdToken = await signInMeeting(() =>
      json({
        access_token: 'access-1',
        refresh_token: 'refresh-1',
        expires_in: 3600,
        scope: CHATGPT_SCOPES.join(' '),
      }),
    )
    expect(noIdToken.result).toEqual({ ok: false, reason: 'denied', step: 'id-token-missing' })
    const noKeys = await signInMeeting((nonce) => signedInTokens(nonce), {
      fetch: async (url, init, openai) =>
        url === CHATGPT_JWKS_URL ? new Response('', { status: 503 }) : openai.fetch(url, init),
    })
    expect(noKeys.result).toEqual({ ok: false, reason: 'network', step: 'signing-keys' })
    expect(noKeys.store.current().session).toBeUndefined()
  })

  it('names an ID token that does not check out', async () => {
    const { result, store } = await signInMeeting(() => signedInTokens('another-nonce'))
    expect(result).toEqual({ ok: false, reason: 'denied', step: 'id-token-invalid' })
    expect(store.current().session).toBeUndefined()
  })

  it('names a browser that never opened', async () => {
    const connection = createChatGptConnection({
      store: createChatGptConnectionMemoryStore(),
      agentName: 'x',
      fetch: fakeOpenAi(() => json({}, 500)).fetch,
    })
    expect(await connection.signIn({ openBrowser: async () => false, pages: PAGES })).toEqual({
      ok: false,
      reason: 'network',
      step: 'browser',
    })
  })

  it('ends a sign-in that is cancelled', async () => {
    const connection = createChatGptConnection({
      store: createChatGptConnectionMemoryStore(),
      agentName: 'x',
      fetch: fakeOpenAi(() => json({}, 500)).fetch,
    })
    const attempt = new AbortController()
    const pending = connection.signIn({
      openBrowser: async () => {
        setTimeout(() => attempt.abort(), 5)
        return true
      },
      pages: PAGES,
      signal: attempt.signal,
    })
    expect(await pending).toEqual({ ok: false, reason: 'cancelled' })
  })

  function signedIn(expiresAt: number) {
    return createChatGptConnectionMemoryStore({
      hostId: 'urn:uuid:00000000-0000-4000-8000-000000000000',
      clientId: 'oaiapp_1',
      subject: 'user-123',
      session: {
        accessToken: 'old',
        refreshToken: 'refresh-1',
        expiresAt,
        scopes: [CHATGPT_PLAN_SCOPE],
      },
    })
  }

  it('refreshes an old access token once for runs that ask at the same time', async () => {
    const store = signedIn(NOW + 10_000)
    let refreshes = 0
    const openai = fakeOpenAi((body) => {
      expect(body.get('grant_type')).toBe('refresh_token')
      expect(body.get('refresh_token')).toBe('refresh-1')
      refreshes++
      return json({
        access_token: 'new',
        refresh_token: 'refresh-2',
        expires_in: 3600,
        scope: CHATGPT_PLAN_SCOPE,
      })
    })
    const connection = createChatGptConnection({
      store,
      agentName: 'x',
      fetch: openai.fetch,
      now: () => NOW,
    })
    const tokens = await Promise.all([connection.accessToken(), connection.accessToken()])
    expect(tokens).toEqual(['new', 'new'])
    expect(refreshes).toBe(1)
    expect(store.current().session?.refreshToken).toBe('refresh-2')
  })

  it('drops a session OpenAI ended and says signed out', async () => {
    const store = signedIn(NOW - 1)
    const openai = fakeOpenAi(() => json({ error: 'invalid_grant' }, 400))
    const connection = createChatGptConnection({
      store,
      agentName: 'x',
      fetch: openai.fetch,
      now: () => NOW,
    })
    let changes = 0
    connection.onChange(() => changes++)
    const failure = await connection.accessToken().catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(AiRunError)
    expect((failure as AiRunError).kind).toBe('signed-out')
    expect((failure as AiRunError).provider).toBe('chatgpt')
    expect(store.current().session).toBeUndefined()
    // the registration stays: signing the same account in again reuses it
    expect(store.current().clientId).toBe('oaiapp_1')
    expect(changes).toBe(1)
  })

  it('keeps using a token that has not run out when the refresh cannot reach OpenAI', async () => {
    const store = signedIn(NOW + 30_000)
    const connection = createChatGptConnection({
      store,
      agentName: 'x',
      fetch: fakeOpenAi(() => json({}, 503)).fetch,
      now: () => NOW,
    })
    expect(await connection.accessToken()).toBe('old')
    expect(store.current().session?.refreshToken).toBe('refresh-1')
  })

  it('revokes the session at sign-out and forgets the account, keeping the host', async () => {
    const store = signedIn(NOW + 3_600_000)
    const openai = fakeOpenAi(() => json({}, 500))
    const connection = createChatGptConnection({
      store,
      agentName: 'x',
      fetch: openai.fetch,
      now: () => NOW,
    })
    await connection.signOut()
    const revoke = openai.calls.find((call) => call.url === `${CHATGPT_ISSUER}/oauth/revoke`)
    expect(revoke?.body?.get('token')).toBe('refresh-1')
    expect(revoke?.body?.get('token_type_hint')).toBe('refresh_token')
    expect(store.current()).toEqual({ hostId: 'urn:uuid:00000000-0000-4000-8000-000000000000' })
    expect(await detectChatGptConnection(connection)).toEqual({
      provider: 'chatgpt',
      state: 'signed-out',
    })
  })

  it('never sends the token to a revocation address off OpenAI', async () => {
    const store = signedIn(NOW + 3_600_000)
    const calls: string[] = []
    const connection = createChatGptConnection({
      store,
      agentName: 'x',
      fetch: async (url) => {
        calls.push(url)
        return url === CHATGPT_OIDC_CONFIG_URL
          ? json({ revocation_endpoint: 'https://evil.example/revoke' })
          : json({})
      },
    })
    await connection.signOut()
    expect(calls).toEqual([CHATGPT_OIDC_CONFIG_URL])
    expect(store.current().session).toBeUndefined()
  })

  it('reads as signed out where no connection was registered', async () => {
    expect(await detectChatGptConnection(null)).toEqual({
      provider: 'chatgpt',
      state: 'signed-out',
    })
  })
})
