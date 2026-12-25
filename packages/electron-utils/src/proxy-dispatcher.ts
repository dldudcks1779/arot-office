/// Shared proxy-routing undici Dispatcher for main processes and CLI cloud
/// calls. Routes loopback addresses and NO_PROXY targets directly through a
/// plain `undici.Agent` while sending all other requests through `ProxyAgent`.
///
/// `undici` is imported lazily inside the async factories so importing the pure
/// routing helpers (or this module in low `ulimit -v` CLI environments) never
/// initializes the llhttp WebAssembly parser ahead of time.

import { BlockList, isIP } from 'node:net'
import type { Dispatcher } from 'undici'

export type ProxyRoute = 'direct' | 'proxy'

/**
 * Process-wide symbol attached to routing dispatchers so `safe-remote-url.ts`
 * can detect per-URL proxy routing even across separately bundled copies of
 * `@genoffice/electron-utils`.
 */
export const PROXY_ROUTING_DISPATCHER_ROUTE_SYMBOL = Symbol.for(
  'genoffice.proxyRoutingDispatcher.routeFor',
)

const LOOPBACK_BLOCK_LIST = (() => {
  const list = new BlockList()
  list.addSubnet('127.0.0.0', 8, 'ipv4')
  list.addAddress('0.0.0.0', 'ipv4')
  list.addAddress('::1', 'ipv6')
  return list
})()

const VALID_HOSTNAME_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/
const DIGITS_RE = /^\d+$/

function normalizeHost(hostname: string): string {
  return hostname
    .trim()
    .replace(/^\[|\]$/g, '')
    .toLowerCase()
    .replace(/\.+$/, '')
}

function canonicalizeIpv6(ip: string): string | null {
  try {
    const parsed = new URL(`http://[${ip}]`)
    return parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  } catch {
    return null
  }
}

function defaultPortForProtocol(protocol: string): number | null {
  if (protocol === 'http:') return 80
  if (protocol === 'https:') return 443
  return null
}

function parsePort(raw: string): number | null {
  if (!DIGITS_RE.test(raw)) return null
  const value = Number.parseInt(raw, 10)
  return value >= 1 && value <= 65535 ? value : null
}

/**
 * True for loopback addresses that must never be sent to an external proxy:
 * `localhost`, `*.localhost`, `127.0.0.0/8`, `::1`, `[::1]`, `0.0.0.0`, and
 * IPv4-mapped IPv6 forms of those ranges.
 */
export function isLoopbackHost(hostname: string): boolean {
  const host = normalizeHost(hostname)
  if (!host) return false
  if (host === 'localhost' || host.endsWith('.localhost')) return true
  const family = isIP(host)
  if (family === 0) return false
  return LOOPBACK_BLOCK_LIST.check(host, family === 4 ? 'ipv4' : 'ipv6')
}

interface NoProxyIpRule {
  ip: string
  port: number | null
}

interface NoProxyDomainRule {
  domain: string
  subdomainOnly: boolean
  port: number | null
}

export interface NoProxyMatcher {
  /** True when the given hostname and optional effective port match a NO_PROXY rule. */
  matches(hostname: string, port?: number | null): boolean
}

/**
 * Parses a comma-separated `NO_PROXY` / `no_proxy` value.
 * Supports `*`, exact hostnames, leading-dot/suffix domains (`.example.com`
 * and `example.com`), `*.example.com`, optional `:port`, IPv4/IPv6 literals,
 * and IPv4/IPv6 CIDR blocks. Malformed entries are ignored individually so one
 * bad token cannot disable the remaining rules.
 */
export function parseNoProxy(raw: string | undefined): NoProxyMatcher {
  let bypassAll = false
  let hasCidr = false
  const cidrList = new BlockList()
  const ipRules: NoProxyIpRule[] = []
  const domainRules: NoProxyDomainRule[] = []

  if (typeof raw === 'string' && raw.trim() !== '') {
    for (const part of raw.split(',')) {
      const token = part.trim()
      if (!token) continue
      if (token === '*') {
        bypassAll = true
        continue
      }
      if (/[\s@?#\\]/.test(token) || token.includes('://')) continue

      if (token.includes('/')) {
        const slashParts = token.split('/')
        if (slashParts.length !== 2) continue
        const ipPart = slashParts[0]!.replace(/^\[|\]$/g, '')
        const prefixRaw = slashParts[1]!
        const family = isIP(ipPart)
        if (family === 0 || !DIGITS_RE.test(prefixRaw)) continue
        const prefix = Number.parseInt(prefixRaw, 10)
        const maxPrefix = family === 4 ? 32 : 128
        if (prefix < 0 || prefix > maxPrefix) continue
        try {
          cidrList.addSubnet(ipPart, prefix, family === 4 ? 'ipv4' : 'ipv6')
          hasCidr = true
        } catch {
          // ignore malformed CIDR entry
        }
        continue
      }

      if (token.startsWith('[')) {
        const bracketMatch = /^\[([^\]]+)\](?::([^:]+))?$/.exec(token)
        if (!bracketMatch) continue
        const ipPart = bracketMatch[1]!
        const portRaw = bracketMatch[2]
        if (isIP(ipPart) !== 6) continue
        const port = portRaw !== undefined ? parsePort(portRaw) : null
        if (portRaw !== undefined && port === null) continue
        const canonical = canonicalizeIpv6(ipPart)
        if (!canonical) continue
        ipRules.push({ ip: canonical, port })
        continue
      }

      if (isIP(token) === 6) {
        const canonical = canonicalizeIpv6(token)
        if (canonical) ipRules.push({ ip: canonical, port: null })
        continue
      }

      const firstColon = token.indexOf(':')
      let hostPart = token
      let port: number | null = null
      if (firstColon !== -1) {
        if (token.indexOf(':', firstColon + 1) !== -1) continue
        hostPart = token.slice(0, firstColon)
        const parsedPort = parsePort(token.slice(firstColon + 1))
        if (parsedPort === null) continue
        port = parsedPort
      }

      if (!hostPart || hostPart.includes('[') || hostPart.includes(']')) continue
      const lowered = hostPart.toLowerCase()
      let subdomainOnly = false
      let bare = lowered
      const hadLeadingDot = lowered.startsWith('.') || lowered.startsWith('*.')
      if (lowered.startsWith('*.')) {
        subdomainOnly = true
        bare = lowered.slice(2)
      } else if (lowered.startsWith('.')) {
        bare = lowered.slice(1)
      }
      bare = bare.replace(/\.+$/, '')
      if (!bare || bare.includes('*') || bare.includes('..') || bare.startsWith('.')) continue

      if (isIP(bare) === 4) {
        if (hadLeadingDot) continue
        ipRules.push({ ip: bare, port })
        continue
      }

      try {
        const parsed = new URL(`http://${bare}`)
        if (
          parsed.pathname !== '/' ||
          parsed.username !== '' ||
          parsed.password !== '' ||
          parsed.search !== '' ||
          parsed.hash !== '' ||
          parsed.port !== ''
        ) {
          continue
        }
        const normalizedDomain = parsed.hostname.toLowerCase().replace(/\.+$/, '')
        if (
          !normalizedDomain ||
          isIP(normalizedDomain) !== 0 ||
          !VALID_HOSTNAME_RE.test(normalizedDomain)
        ) {
          continue
        }
        domainRules.push({ domain: normalizedDomain, subdomainOnly, port })
      } catch {
        // ignore malformed hostname entry
      }
    }
  }

  return {
    matches(hostname: string, port: number | null = null): boolean {
      if (bypassAll) return true
      const host = normalizeHost(hostname)
      if (!host) return false
      const family = isIP(host)
      if (family !== 0) {
        if (hasCidr && cidrList.check(host, family === 4 ? 'ipv4' : 'ipv6')) return true
        const targetIp = family === 6 ? (canonicalizeIpv6(host) ?? host) : host
        for (const rule of ipRules) {
          if (rule.port !== null && rule.port !== port) continue
          if (rule.ip === targetIp) return true
        }
        return false
      }
      for (const rule of domainRules) {
        if (rule.port !== null && rule.port !== port) continue
        if (rule.subdomainOnly) {
          if (host.endsWith(`.${rule.domain}`)) return true
        } else if (host === rule.domain || host.endsWith(`.${rule.domain}`)) {
          return true
        }
      }
      return false
    },
  }
}

function readNoProxyEnv(env: NodeJS.ProcessEnv): string {
  return env.NO_PROXY || env.no_proxy || ''
}

function parseUrlHostAndPort(
  input: string | URL,
): { hostname: string; port: number | null } | null {
  let url: URL
  try {
    url = input instanceof URL ? input : new URL(input)
  } catch {
    return null
  }
  const hostname = normalizeHost(url.hostname)
  if (!hostname) return null
  const port = url.port ? parsePort(url.port) : defaultPortForProtocol(url.protocol)
  return { hostname, port }
}

/**
 * True when `url` targets a loopback host or matches `noProxy` (defaulting to
 * `process.env.NO_PROXY` / `process.env.no_proxy`).
 */
export function shouldBypassProxy(url: string | URL, noProxy?: string): boolean {
  const target = parseUrlHostAndPort(url)
  if (!target) return false
  if (isLoopbackHost(target.hostname)) return true
  const raw = noProxy !== undefined ? noProxy : readNoProxyEnv(process.env)
  return parseNoProxy(raw).matches(target.hostname, target.port)
}

export interface ProxyRouteResolverOptions {
  /** Explicit NO_PROXY list. When omitted, reads `NO_PROXY` / `no_proxy` from `env`. */
  noProxy?: string
  /** Environment object consulted when `noProxy` is omitted. Defaults to `process.env`. */
  env?: NodeJS.ProcessEnv
}

/**
 * Creates a reusable route classifier (`'direct'` vs `'proxy'`) with cached
 * `NO_PROXY` parsing. When `noProxy` is omitted, re-parses only when the
 * underlying environment value changes.
 */
export function createProxyRouteResolver(
  options: ProxyRouteResolverOptions = {},
): (url: string | URL) => ProxyRoute {
  const env = options.env ?? process.env
  const fixedNoProxy = options.noProxy
  let cachedRaw: string | undefined = fixedNoProxy
  let cachedMatcher: NoProxyMatcher | null =
    fixedNoProxy !== undefined ? parseNoProxy(fixedNoProxy) : null

  const currentMatcher = (): NoProxyMatcher => {
    if (fixedNoProxy !== undefined && cachedMatcher) return cachedMatcher
    const raw = readNoProxyEnv(env)
    if (!cachedMatcher || cachedRaw !== raw) {
      cachedRaw = raw
      cachedMatcher = parseNoProxy(raw)
    }
    return cachedMatcher
  }

  return (url: string | URL): ProxyRoute => {
    const target = parseUrlHostAndPort(url)
    if (!target) return 'direct'
    if (isLoopbackHost(target.hostname)) return 'direct'
    return currentMatcher().matches(target.hostname, target.port) ? 'direct' : 'proxy'
  }
}

export interface ProxyRoutingOptions extends ProxyRouteResolverOptions {
  /** Upstream HTTP(S) proxy URL (e.g. `http://127.0.0.1:7890`). */
  proxyUrl: string
  /** Injectable direct dispatcher for tests; defaults to `new undici.Agent()`. */
  directDispatcher?: Dispatcher
  /** Injectable proxy dispatcher for tests; defaults to `new undici.ProxyAgent(proxyUrl)`. */
  proxyDispatcher?: Dispatcher
}

export interface ProxyRoutingDispatcher extends Dispatcher {
  /** Classifies whether a request to `url` goes direct or through the proxy. */
  routeFor(url: string | URL): ProxyRoute
  readonly closed: boolean
  readonly destroyed: boolean
  readonly [PROXY_ROUTING_DISPATCHER_ROUTE_SYMBOL]: (url: string | URL) => ProxyRoute
}

/**
 * Creates an `undici.Dispatcher` that routes loopback and `NO_PROXY` requests
 * directly through a plain `Agent` and sends all other traffic through
 * `ProxyAgent`.
 */
export async function createProxyRoutingDispatcher(
  options: ProxyRoutingOptions,
): Promise<ProxyRoutingDispatcher> {
  const undici = await import('undici')
  const direct = options.directDispatcher ?? new undici.Agent()
  const proxy = options.proxyDispatcher ?? new undici.ProxyAgent(options.proxyUrl)
  const resolveRoute = createProxyRouteResolver({
    ...(options.noProxy !== undefined ? { noProxy: options.noProxy } : {}),
    ...(options.env !== undefined ? { env: options.env } : {}),
  })

  class RoutingDispatcher extends undici.Dispatcher implements ProxyRoutingDispatcher {
    #closed = false
    #destroyed = false

    readonly [PROXY_ROUTING_DISPATCHER_ROUTE_SYMBOL] = (url: string | URL): ProxyRoute =>
      this.routeFor(url)

    get closed(): boolean {
      return this.#closed
    }

    get destroyed(): boolean {
      return this.#destroyed
    }

    routeFor(url: string | URL): ProxyRoute {
      return resolveRoute(url)
    }

    override dispatch(
      opts: Dispatcher.DispatchOptions,
      handler: Dispatcher.DispatchHandlers,
    ): boolean {
      const target = opts.origin ?? opts.path
      const route = target ? this.routeFor(target) : 'direct'
      return (route === 'direct' ? direct : proxy).dispatch(opts, handler)
    }

    override close(): Promise<void>
    override close(callback: () => void): void
    override close(callback?: () => void): Promise<void> | void {
      this.#closed = true
      const run = async () => {
        await direct.close()
        if (proxy !== direct) await proxy.close()
      }
      if (callback) {
        void run().then(() => callback())
        return
      }
      return run()
    }

    override destroy(err?: Error | null): Promise<void>
    override destroy(callback: () => void): void
    override destroy(err: Error | null, callback: () => void): void
    override destroy(
      errOrCallback?: Error | null | (() => void),
      maybeCallback?: () => void,
    ): Promise<void> | void {
      this.#destroyed = true
      const err = typeof errOrCallback === 'function' ? null : (errOrCallback ?? null)
      const callback = typeof errOrCallback === 'function' ? errOrCallback : maybeCallback
      const run = async () => {
        await direct.destroy(err)
        if (proxy !== direct) await proxy.destroy(err)
      }
      if (callback) {
        void run().then(() => callback())
        return
      }
      return run()
    }
  }

  return new RoutingDispatcher()
}

/**
 * Convenience helper that builds a `ProxyRoutingDispatcher` and installs it as
 * the global `undici` dispatcher.
 */
export async function installProxyRoutingDispatcher(
  options: ProxyRoutingOptions,
): Promise<ProxyRoutingDispatcher> {
  const undici = await import('undici')
  const dispatcher = await createProxyRoutingDispatcher(options)
  undici.setGlobalDispatcher(dispatcher)
  return dispatcher
}

/** Returns the first HTTP(S) proxy URL configured in standard environment variables. */
export function resolveProxyUrlFromEnv(env: NodeJS.ProcessEnv = process.env): string | null {
  return (
    [
      env.HTTPS_PROXY,
      env.https_proxy,
      env.HTTP_PROXY,
      env.http_proxy,
      env.ALL_PROXY,
      env.all_proxy,
    ].find((v) => typeof v === 'string' && /^https?:\/\//i.test(v)) ?? null
  )
}

/** Masks embedded `user:pass@` credentials in a proxy URL before logging. */
export function redactProxyUrl(proxyUrl: string): string {
  return proxyUrl.replace(/\/\/[^@/]*@/, '//***@')
}
