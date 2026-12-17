/**
 * The connector is a small program on this computer (connector/gh-sprawniej) that passes Sprawniej's requests on to
 * GitHub with the GitHub CLI's sign-in, so no GitHub key is kept in the browser. Where a GitHub key is expected, the
 * browser holds `connector:<port>:<secret>` instead. The secret never leaves the browser after pairing: the page first
 * checks the connector's signed hello, then seals each request, and answers the connector didn't seal are not
 * believed (connector/gh-sprawniej/protocol.ts).
 */
import { CONNECTOR_HEADER, DEFAULT_PORT, helloMac, OLDEST_CONNECTOR, PROTOCOL, PROTOCOL_HEADER, readProtocol, keyId, newNonce, openAnswer, PROOF_HEADER, readShortCode, sameMac, SEALED_PATH, sealRequest, sessionKey } from '@connector/protocol.ts'

export { CONNECTOR_HEADER, DEFAULT_PORT }

export interface ConnectorRef {
  port: number
  secret: string
}

/** why the connector itself said no (GitHub wasn't asked, or refused gh's sign-in) */
export type ConnectorRefusal = 'not-paired' | 'gh-signed-out' | 'refused' | 'not-workspace' | 'not-clean' | 'unreachable'

/**
 * Nothing answers on this computer, or something that can't prove it is the connector. A TypeError, like any failed
 * fetch, so changes wait and are sent again later.
 */
export class ConnectorNotRunning extends TypeError {
  constructor(message = 'The Sprawniej connector isn’t running on this computer.') {
    super(message)
    this.name = 'ConnectorNotRunning'
  }
}

/** The connector said, signed, that it speaks an older protocol than this page works with. Changes wait until it is updated. */
export class ConnectorTooOld extends ConnectorNotRunning {
  constructor() {
    super('The Sprawniej connector on this computer is too old for this version of Sprawniej.')
    this.name = 'ConnectorTooOld'
  }
}

/** The connector says this page is older than it works with (unsigned: it can only ask for a reload). */
export class PageTooOld extends ConnectorNotRunning {
  constructor() {
    super('This page of Sprawniej is older than the connector on this computer.')
    this.name = 'PageTooOld'
  }
}

const goodPort = (n: number) => n > 0 && n < 65536

export const connectorKey = (c: ConnectorRef): string => `connector:${c.port}:${c.secret}`

export function readConnectorKey(key: string): ConnectorRef | null {
  const m = /^connector:(\d{1,5}):([\w-]+)$/.exec(key)
  return m && goodPort(Number(m[1])) ? { port: Number(m[1]), secret: m[2] } : null
}

export const isConnector = (key: string | undefined): boolean => !!key && readConnectorKey(key) !== null

/** a code typed on the sign-in screen: always for the connector's own port; null when it is no code */
export function readTypedCode(typed: string): { port: number; code: string } | null {
  const code = readShortCode(typed)
  return code ? { port: DEFAULT_PORT, code } : null
}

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
    throw notRunning(e)
  }
}

/** no answer, or none in time, from the connector: it isn't running (giving up yourself stays giving up) */
const notRunning = (e: unknown) =>
  e instanceof ConnectorNotRunning ? e : e instanceof TypeError || (e as { code?: string })?.code === 'ConnectionRefused' || (e as Error)?.name === 'TimeoutError' ? new ConnectorNotRunning() : e

/** an answer's body, up to `max` bytes; more than that, and it isn't the connector talking */
async function readUpTo(res: Response, max: number): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(res.headers.get('content-length')) > max) {
    void res.body?.cancel()
    throw new ConnectorNotRunning()
  }
  const reader = res.body?.getReader()
  if (!reader) return new Uint8Array(new ArrayBuffer(0))
  const parts: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > max) {
        void reader.cancel()
        throw new ConnectorNotRunning()
      }
      parts.push(value)
    }
  } catch (e) {
    throw notRunning(e)
  }
  const all = new Uint8Array(new ArrayBuffer(size))
  let at = 0
  for (const p of parts) all.set(p, (at += p.length) - p.length)
  return all
}
/** a hello, a refusal or a new connection: always small */
const SMALL = 16 * 1024
/** the most an answer from GitHub can be (a big picture, sealed) */
const LARGEST = 160 * 1024 * 1024
const readJson = async (res: Response) => {
  try {
    return JSON.parse(new TextDecoder().decode(await readUpTo(res, SMALL))) as unknown
  } catch (e) {
    if (e instanceof ConnectorNotRunning) throw e
    return null
  }
}

/**
 * How long the connector has to say hello, and to answer a connect (tests shorten them). `pair` waits longer than the
 * connector waits for gh (15 s), which may be showing a keychain question.
 */
export const connectorTiming = { hello: 10_000, pair: 30_000 }

/** which start of the connector each pairing greeted, until something about it doesn't check out */
const boots = new Map<string, Promise<string | Response>>()
const bootKey = (c: ConnectorRef) => `${c.port}:${c.secret}`

/**
 * The connector's hello: which start of it this is, signed with the secret. A Response = it doesn't know this browser
 * (unsigned "not connected", passed on as it is). Anything else that doesn't check out, or no answer in time:
 * ConnectorNotRunning.
 */
async function hello(c: ConnectorRef): Promise<string | Response> {
  const nonce = newNonce()
  try {
    const res = await askConnector(c.port, '/hello', {
      method: 'POST',
      headers: { [CONNECTOR_HEADER]: `${await keyId(c.secret)}.${nonce}`, [PROTOCOL_HEADER]: String(PROTOCOL) },
      signal: AbortSignal.timeout(connectorTiming.hello),
    })
    if (res.status === 401 && res.headers.get(CONNECTOR_HEADER) === 'not-paired') return new Response(await readUpTo(res, SMALL), { status: 401, headers: res.headers })
    // unsigned, so all it can do is ask for a reload, which brings the newest page
    if (res.status === 426 && res.headers.get(CONNECTOR_HEADER) === 'page-too-old') throw new PageTooOld()
    const said = res.ok ? ((await readJson(res)) as { boot?: unknown; protocol?: unknown } | null) : null
    const boot = said?.boot
    // a connector that names no version is older than any that does
    const protocol = readProtocol(said?.protocol)
    if (typeof boot !== 'string' || !sameMac(res.headers.get(PROOF_HEADER) ?? '', await helloMac(c.secret, nonce, boot, protocol))) throw new ConnectorNotRunning()
    if (protocol < OLDEST_CONNECTOR) throw new ConnectorTooOld()
    return boot
  } catch (e) {
    // stopped with Ctrl+Z, or anything else that takes the call and never answers
    throw (e as Error)?.name === 'AbortError' ? new ConnectorNotRunning() : notRunning(e)
  }
}

/** `p`, or this caller's own `signal` giving up first; `p` goes on for everyone else waiting for it */
function until<T>(p: Promise<T>, signal?: AbortSignal | null): Promise<T> {
  if (!signal) return p
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise<T>((ok, no) => {
    // left in place on purpose: in Bun, taking the last listener off AbortSignal.timeout stops its clock for good
    signal.addEventListener('abort', () => no(signal.reason), { once: true })
    p.then(ok, no)
  })
}

/** the address as the connector will read it */
const canonical = (path: string) => {
  const u = new URL(path, 'http://127.0.0.1')
  return u.pathname + u.search
}

/**
 * A request through the connector, sealed, and its answer once it is opened. Nothing goes out before a signed hello,
 * and after it everything is sealed, so a program holding the port learns nothing from what is sent. An unsigned "not
 * connected" is let through (it can only ask to connect again); any other answer that can't be opened reads as
 * ConnectorNotRunning.
 */
export async function viaConnector(c: ConnectorRef, method: string, path: string, init: RequestInit & { body?: string }): Promise<Response> {
  const where = canonical(path)
  const id = bootKey(c)
  const forget = (greeted: Promise<unknown>) => boots.get(id) === greeted && boots.delete(id)
  for (let attempt = 0; attempt < 2; attempt++) {
    let greeted = boots.get(id)
    if (!greeted) {
      const g = hello(c)
      boots.set(id, (greeted = g))
      g.catch(() => forget(g))
    }
    const boot = await until(greeted, init.signal)
    if (boot instanceof Response) {
      forget(greeted)
      return boot.clone()
    }
    const sealed = await sealRequest(c.secret, boot, { method, path: where, body: init.body, headers: init.headers })
    let res: Response
    try {
      res = await askConnector(c.port, SEALED_PATH, {
        method: 'POST',
        headers: { [CONNECTOR_HEADER]: sealed.header, 'Content-Type': 'application/octet-stream' },
        body: sealed.body as Uint8Array<ArrayBuffer>,
        cache: 'no-store',
        signal: init.signal,
      })
    } catch (e) {
      forget(greeted)
      throw e
    }
    let body: Uint8Array<ArrayBuffer>
    try {
      body = await readUpTo(res, res.ok ? LARGEST : SMALL)
    } catch (e) {
      forget(greeted)
      throw e
    }
    const opened = res.ok ? await openAnswer(await sessionKey(c.secret, boot), await keyId(c.secret), sealed.nonce, body) : null
    if (opened) return new Response([204, 205, 304].includes(opened.status) ? null : (opened.body as Uint8Array<ArrayBuffer>), { status: opened.status, headers: opened.headers })
    forget(greeted)
    const why = res.headers.get(CONNECTOR_HEADER)
    // restarted since, or the request waited too long: a new hello, sealed again, once
    if (why === 'hello') continue
    if (res.status === 401 && why === 'not-paired') return new Response(body, { status: 401, headers: res.headers })
    throw new ConnectorNotRunning()
  }
  throw new ConnectorNotRunning()
}

/** connect this browser with the code from the link. null = the code is used up or too old */
export async function pair(port: number, code: string): Promise<{ key: string; login: string } | 'gh-signed-out' | null> {
  const res = await askConnector(port, '/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }), signal: AbortSignal.timeout(connectorTiming.pair) })
  const said = (await readJson(res)) as { secret?: unknown; login?: unknown } | null
  if (res.headers.get(CONNECTOR_HEADER) === 'gh-signed-out') return 'gh-signed-out'
  if (!res.ok || !said) return null
  const { secret, login } = said
  // what a key from the connector looks like; anything else wasn't made by it
  if (typeof secret !== 'string' || !/^[\w-]{43}$/.test(secret) || typeof login !== 'string' || !/^[\w-]{1,39}$/.test(login)) return null
  return { key: connectorKey({ port, secret }), login }
}

/** the connector forgets this browser. It may not be running, and then there's nobody to tell */
export async function unpair(key: string): Promise<void> {
  const c = readConnectorKey(key)
  if (!c) return
  await viaConnector(c, 'POST', '/unpair', { signal: AbortSignal.timeout(2000) }).catch(() => {})
  boots.delete(bootKey(c))
}
