/**
 * The connector is a small program on this computer (connector/gh-sprawniej) that passes Sprawniej's requests on to
 * GitHub with the GitHub CLI's sign-in, so no GitHub key is kept in the browser. Where a GitHub key is expected, the
 * browser holds `connector:<port>:<secret>` instead. The secret never leaves the browser after pairing: the page first
 * checks the connector's signed hello, then signs each request, and answers that aren't signed by the connector are
 * not believed (connector/gh-sprawniej/protocol.ts).
 */
import { answerMac, CONNECTOR_HEADER, DEFAULT_PORT, helloMac, keyId, newNonce, PROOF_HEADER, sameMac, sessionKey, signRequest } from '../../connector/gh-sprawniej/protocol.ts'

export { CONNECTOR_HEADER, DEFAULT_PORT }

export interface ConnectorRef {
  port: number
  secret: string
}

/** why the connector itself said no (GitHub wasn't asked, or refused gh's sign-in) */
export type ConnectorRefusal = 'not-paired' | 'gh-signed-out' | 'refused' | 'unreachable'

/**
 * Nothing answers on this computer, or something that can't prove it is the connector. A TypeError, like any failed
 * fetch, so changes wait and are sent again later.
 */
export class ConnectorNotRunning extends TypeError {
  constructor() {
    super('The Sprawniej connector isn’t running on this computer.')
    this.name = 'ConnectorNotRunning'
  }
}

const goodPort = (n: number) => n > 0 && n < 65536

export const connectorKey = (c: ConnectorRef): string => `connector:${c.port}:${c.secret}`

export function readConnectorKey(key: string): ConnectorRef | null {
  const m = /^connector:(\d{1,5}):([\w-]+)$/.exec(key)
  return m && goodPort(Number(m[1])) ? { port: Number(m[1]), secret: m[2] } : null
}

export const isConnector = (key: string | undefined): boolean => !!key && readConnectorKey(key) !== null

/** `#/connect/<port>/<code>`, the link the connector opens. Only the connector's own port, unless `anyPort` (a development build) */
export function readConnectLink(hash: string, anyPort = false): { port: number; code: string } | null {
  const m = /^#?\/connect\/(\d{1,5})\/([\w-]+)$/.exec(hash)
  const port = Number(m?.[1])
  return m && goodPort(port) && (anyPort || port === DEFAULT_PORT) ? { port, code: m[2] } : null
}

/**
 * A request to the connector. `targetAddressSpace` tells Chrome this goes to this computer on purpose (it asks the
 * person once whether Sprawniej may do that). Other browsers ignore it.
 */
export async function askConnector(port: number, path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(`http://127.0.0.1:${port}${path}`, { ...init, targetAddressSpace: 'loopback' } as RequestInit)
  } catch (e) {
    throw e instanceof TypeError || (e as { code?: string }).code === 'ConnectionRefused' ? new ConnectorNotRunning() : e
  }
}

/**
 * Which start of the connector each pairing greeted, shared by the requests of one moment (a save sends several at
 * once). Only for a second: whatever answers on the port later hears a hello first, never what is being saved.
 */
const FRESH = 1000
const boots = new Map<string, { greeted: Promise<string | Response>; at: number }>()
const bootKey = (c: ConnectorRef) => `${c.port}:${c.secret}`

/**
 * The connector's hello: which start of it this is, signed with the secret. A Response = it doesn't know this browser
 * (unsigned "not connected", passed on as it is). Anything else that doesn't check out: ConnectorNotRunning.
 */
async function hello(c: ConnectorRef, signal?: AbortSignal | null): Promise<string | Response> {
  const nonce = newNonce()
  const res = await askConnector(c.port, '/hello', { method: 'POST', headers: { [CONNECTOR_HEADER]: `${await keyId(c.secret)}.${nonce}` }, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000) })
  if (res.status === 401 && res.headers.get(CONNECTOR_HEADER) === 'not-paired') return res
  const boot = res.ok ? ((await res.json().catch(() => null)) as { boot?: unknown } | null)?.boot : undefined
  if (typeof boot !== 'string' || !sameMac(res.headers.get(PROOF_HEADER) ?? '', await helloMac(c.secret, nonce, boot))) throw new ConnectorNotRunning()
  return boot
}

/** the address as the connector will read it, so both sign the same thing */
const canonical = (path: string) => {
  const u = new URL(path, 'http://127.0.0.1')
  return u.pathname + u.search
}

/**
 * A signed request, and the connector's answer once its signature is checked. Nothing goes out before a signed hello,
 * so a program holding the port while the connector is off never hears a request. An unsigned "not connected" is let
 * through (it can only ask to connect again); any other unsigned answer reads as ConnectorNotRunning.
 */
export async function viaConnector(c: ConnectorRef, method: string, path: string, init: RequestInit & { body?: string }): Promise<Response> {
  const where = canonical(path)
  const id = bootKey(c)
  for (let attempt = 0; attempt < 2; attempt++) {
    const known = boots.get(id)
    let greeted = known && Date.now() - known.at < FRESH ? known.greeted : undefined
    if (!greeted) boots.set(id, { greeted: (greeted = hello(c, init.signal)), at: Date.now() })
    let boot: string | Response
    try {
      boot = await greeted
    } catch (e) {
      boots.delete(id)
      throw e
    }
    if (boot instanceof Response) {
      boots.delete(id)
      return boot.clone()
    }
    const headers = new Headers(init.headers)
    // the browser adds these itself when they're missing, after signing: so they're never missing
    if (!headers.has('accept')) headers.set('accept', 'application/vnd.github+json')
    if (init.body !== undefined && !headers.has('content-type')) headers.set('content-type', 'application/json')
    const { header, nonce } = await signRequest(c.secret, boot, { method, path: where, body: init.body, headers })
    headers.set(CONNECTOR_HEADER, header)
    let res: Response
    try {
      res = await askConnector(c.port, where, { ...init, method, headers })
    } catch (e) {
      boots.delete(id)
      throw e
    }
    const body = new Uint8Array(await res.arrayBuffer())
    if (sameMac(res.headers.get(PROOF_HEADER) ?? '', await answerMac(await sessionKey(c.secret, boot), nonce, res.status, res.headers, body)))
      return new Response(res.status === 204 || res.status === 304 ? null : body, { status: res.status, headers: res.headers })
    boots.delete(id)
    const why = res.headers.get(CONNECTOR_HEADER)
    // restarted since, or the request waited too long: a new hello, a new signature, once
    if (why === 'hello') continue
    if (res.status === 401 && why === 'not-paired') return new Response(body, { status: 401, headers: res.headers })
    throw new ConnectorNotRunning()
  }
  throw new ConnectorNotRunning()
}

/** connect this browser with the code from the link. null = the code is used up or too old */
export async function pair(port: number, code: string): Promise<{ key: string; login: string } | 'gh-signed-out' | null> {
  const res = await askConnector(port, '/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) })
  if (res.headers.get(CONNECTOR_HEADER) === 'gh-signed-out') return 'gh-signed-out'
  if (!res.ok) return null
  const { secret, login } = (await res.json().catch(() => ({}))) as { secret?: unknown; login?: unknown }
  // what a key from the connector looks like; anything else wasn't made by it
  if (typeof secret !== 'string' || !/^[\w-]{43}$/.test(secret) || typeof login !== 'string' || !/^[\w-]{1,39}$/.test(login)) return null
  return { key: connectorKey({ port, secret }), login }
}

/** the connector forgets this browser. It may not be running, and then there's nobody to tell */
export async function unpair(key: string): Promise<void> {
  const c = readConnectorKey(key)
  if (c) await viaConnector(c, 'POST', '/unpair', { signal: AbortSignal.timeout(2000) }).catch(() => {})
}
