import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { CONNECTOR_HEADER, DEFAULT_PORT, helloMac, OLDEST_CONNECTOR, PROOF_HEADER, PROTOCOL, PROTOCOL_HEADER } from '@connector/protocol'
import { ConnectorNotRunning, ConnectorTooOld, PageTooOld, type ConnectorRefusal, connectorKey, connectorTiming, isConnector, pair, readConnectLink, readConnectorKey, readTypedCode, unpair, viaConnector } from '@/github/connector'
import * as api from '@/github/api'
import { unsavedHere } from '@/components/signOutText'
import { fakeWorldEachTest, APP, SHA, fake, github, local, pairings, seen, world, restart, ana } from '@connector/tests/harness.ts'

fakeWorldEachTest()

const r = { owner: 'acme', repo: 'workspace-sprawniej-web' }
const TREE = 'f'.repeat(40)
const json = (v: unknown) => JSON.stringify(v)

describe('in the browser', () => {
  const real = globalThis.fetch
  // a page always says where it's from; bun's fetch doesn't
  beforeEach(() => {
    globalThis.fetch = ((url: string, init: RequestInit) => {
      const headers = new Headers(init.headers)
      if (url.startsWith('http://127.0.0.1:')) headers.set('Origin', APP)
      return real(url, { ...init, headers })
    }) as typeof fetch
  })
  afterEach(() => {
    globalThis.fetch = real
  })

  test('the key that stands for the connector', () => {
    const key = connectorKey({ port: 47615, secret: 'abc_-9' })
    expect(readConnectorKey(key)).toEqual({ port: 47615, secret: 'abc_-9' })
    expect(isConnector(key)).toBe(true)
    for (const k of ['ghp_x', 'github_pat_x', '', undefined]) expect(isConnector(k)).toBe(false)
    for (const k of ['connector:0:a', 'connector:99999:a', 'connector:80@evil.example:a', 'connector:80:']) expect(readConnectorKey(k)).toBeNull()
  })

  test('the link the connector opens: its own port only, any port in a development build', () => {
    expect(readConnectLink(`#/connect/${DEFAULT_PORT}/abc_-9`)).toEqual({ port: DEFAULT_PORT, code: 'abc_-9' })
    expect(readConnectLink('#/connect/48000/abc')).toBeNull()
    expect(readConnectLink('#/connect/48000/abc', true)).toEqual({ port: 48000, code: 'abc' })
    expect(readConnectLink('#/connect/99999/abc', true)).toBeNull()
    expect(readConnectLink('#/connect')).toBeNull()
    expect(readConnectLink('#/join/a/b')).toBeNull()
  })

  test('a typed code connects to the connector’s own port, read loosely', () => {
    expect(readTypedCode('k7f2 qxm9')).toEqual({ port: DEFAULT_PORT, code: 'K7F2QXM9' })
    expect(readTypedCode('K7F2-QXM9')).toEqual({ port: DEFAULT_PORT, code: 'K7F2QXM9' })
  })
  test('something that isn’t a code is none', () => {
    expect(readTypedCode('')).toBeNull()
    expect(readTypedCode('K7F2')).toBeNull()
    expect(readTypedCode('../../x')).toBeNull()
  })

  test('every request Sprawniej makes gets through', async () => {
    const key = connectorKey({ port: local.port!, secret: ana() })
    world.empty.add('ana/workspace-sprawniej-w')
    fake.answer = (req) => {
      const p = new URL(req.url).pathname
      if (p === '/graphql') return Response.json({ data: { repository: { b0: { text: 'x', isBinary: false, isTruncated: false }, object: { history: { nodes: [] } } } } })
      if (p.endsWith(`/git/trees/${TREE}`)) return Response.json({ tree: [], truncated: false })
      if (p === '/user/repository_invitations') return Response.json([{ id: 3, repository: { name: r.repo, full_name: api.repoKey(r) } }])
      if (/(repos|orgs|assignees|collaborators|invitations|members)$/.test(p) && req.method === 'GET') return Response.json([])
      return Response.json({ sha: SHA, object: { sha: SHA }, id: 1, slug: 'x', login: 'x', type: 'User', commit: { sha: SHA }, tree: { sha: TREE }, state: 'active', role: 'admin' })
    }
    const author = { name: 'Ana', email: 'a@example.com' }
    const w = { owner: 'ana', repo: 'workspace-sprawniej-w' }
    const calls: [string, Promise<unknown>][] = Object.entries({
      checkKey: api.checkKey(key), getUser: api.getUser(key, 'ben'), getUserOdd: api.getUser(key, 'žaba'), getRepo: api.getRepo(key, r), listMyRepos: api.listMyRepos(key),
      listMyOrgs: api.listMyOrgs(key), createRepo: api.createRepo(key, 'ana', 'ana', 'workspace-sprawniej-w'), createOrgRepo: api.createRepo(key, 'acme', 'ana', 'workspace-sprawniej-w'), listPeople: api.listPeople(key, r),
      invite: api.invite(key, r, 'ben'), listSentInvitations: api.listSentInvitations(key, r), listMyInvitations: api.listMyInvitations(key), acceptInvitation: api.acceptInvitation(key, r),
      getHead: api.getHead(key, r, 'feat/x', 'W/"1"'), getCommit: api.getCommit(key, r, SHA), getFiles: api.getFiles(key, r, TREE), compare: api.compare(key, r, SHA, TREE),
      getBlobs: api.getBlobs(key, r, [SHA]), fileHistory: api.fileHistory(key, r, 'teams/ENG/team.json'),
      createTree: api.createTree(key, r, TREE, [{ path: 'people/a.json', content: '{}' }, { path: 'assets/a.png', content: 'base64:AA==' }, { path: 'labels/b.json', content: null }, { path: 'teams/ENG/issues/big.md', content: 'x'.repeat(300_000) }]),
      createCommit: api.createCommit(key, r, 'm', TREE, [SHA], author), moveBranch: api.moveBranch(key, r, 'feat/x', SHA), createFirstFile: api.createFirstFile(key, w, 'sprawniej.json', '{}', 'm', author),
    })
    const failed = (await Promise.all(calls.map(([name, p]) => p.then(() => null, (e: unknown) => `${name}: ${(e as Error).message}`)))).filter(Boolean)
    expect(failed).toEqual([])
    // every call to GitHub in api.ts is tried above: a new one fails here until it is, and until the connector lets it through
    const tried = new Set(calls.map(([name]) => name.replace(/Odd$|^createOrgRepo$/, (m) => (m === 'Odd' ? '' : 'createRepo'))))
    const noCall = ['GitHubError', 'NotFastForward', 'isBadKey', 'isOffline', 'parseRepo', 'plainError', 'repoKey', 'request', 'retryAtFrom', 'toPerson']
    const untried = Object.entries(api).filter(([name, v]) => typeof v === 'function' && !tried.has(name) && !noCall.includes(name)).map(([name]) => name)
    expect(untried).toEqual([])
    expect(seen.length).toBeGreaterThan(25)
    expect(seen.every((s) => s.auth === 'Bearer gho_ana')).toBe(true)
  })

  test('a restarted connector is greeted again, and the request goes through', async () => {
    const key = connectorKey({ port: local.port!, secret: ana() })
    await api.checkKey(key)
    restart()
    await api.checkKey(key)
    expect(seen.filter((s) => s.path === '/user')).toHaveLength(2)
  })

  test('“say hello again” (a request that waited over a minute) makes the page seal it again, once, not read as “not connected”', async () => {
    const secret = ana()
    let told = 0
    let always = false
    // between the page and the connector: says "hello again" to the first request that isn't a hello
    const middle = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: async (req) => {
        const u = new URL(req.url)
        if (u.pathname !== '/hello' && (always || told++ === 0)) return new Response(null, { status: 409, headers: { [CONNECTOR_HEADER]: 'hello', 'Access-Control-Allow-Origin': APP } })
        const headers = new Headers(req.headers)
        headers.set('host', `127.0.0.1:${local.port}`)
        return fetch(`http://127.0.0.1:${local.port}${u.pathname}${u.search}`, { method: req.method, headers, body: req.method === 'GET' ? undefined : await req.arrayBuffer() })
      },
    })
    const res = await viaConnector({ port: middle.port!, secret }, 'GET', '/github/user', {})
    expect(res.status).toBe(200)
    expect(seen).toHaveLength(1)
    // always saying it: the page gives up as if the connector were off, and changes wait
    always = true
    expect(await viaConnector({ port: middle.port!, secret }, 'GET', '/github/user', {}).catch((e: unknown) => e)).toBeInstanceOf(ConnectorNotRunning)
    void middle.stop(true)
  })

  test('something on the port that answers without end can’t fill the page', async () => {
    let sent = 0
    const endless = () =>
      new ReadableStream({
        async pull(c) {
          await Bun.sleep(1)
          sent += 64 * 1024
          c.enqueue(new Uint8Array(64 * 1024).fill(32))
          if (sent > 64 * 1024 * 1024) c.close()
        },
      })
    const stranger = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response(endless(), { headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' } }) })
    const e = await api.checkKey(connectorKey({ port: stranger.port!, secret: 'x' })).catch((x: unknown) => x)
    // the page stopped reading long before the end
    const read = sent
    expect(e).toBeInstanceOf(ConnectorNotRunning)
    expect(read).toBeLessThan(4 * 1024 * 1024)
    void stranger.stop(true)
  })

  test('connecting gives up when nothing answers', async () => {
    const was = connectorTiming.pair
    connectorTiming.pair = 200
    const silent = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Promise<Response>(() => {}) })
    const e = await pair(silent.port!, 'code').catch((x: unknown) => x)
    connectorTiming.pair = was
    expect(e).toBeInstanceOf(ConnectorNotRunning)
    void silent.stop(true)
  })

  test('a connector that stops answering after its hello reads as not running; giving up yourself stays giving up', async () => {
    const secret = 'a'.repeat(43)
    // says a proper hello, then never answers
    const stuck = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: async (req) => {
        if (new URL(req.url).pathname !== '/hello') return new Promise<Response>(() => {})
        const nonce = (req.headers.get(CONNECTOR_HEADER) ?? '').split('.')[1]
        return Response.json({ boot: 'b1', protocol: PROTOCOL }, { headers: { [PROOF_HEADER]: await helloMac(secret, nonce, 'b1', PROTOCOL) } })
      },
    })
    const c = { port: stuck.port!, secret }
    expect(await viaConnector(c, 'GET', '/github/user', { signal: AbortSignal.timeout(200) }).catch((e: unknown) => e)).toBeInstanceOf(ConnectorNotRunning)
    const stop = new AbortController()
    setTimeout(() => stop.abort(), 100)
    expect(await viaConnector(c, 'GET', '/github/user', { signal: stop.signal }).catch((e: Error) => e.name)).toBe('AbortError')
    void stuck.stop(true)
  })

  test('connecting takes only a secret of the right shape', async () => {
    const stranger = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => Response.json({ login: 'ana', secret: 'a:b' }) })
    expect(await pair(stranger.port!, 'code')).toBeNull()
    void stranger.stop(true)
  })

  test('something else on the port gets no secret, and isn’t believed', async () => {
    const secret = ana()
    const heard: string[] = []
    const stranger = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: async (req) => {
        heard.push(`${req.method} ${new URL(req.url).pathname} ${json([...req.headers])}${await req.text()}`)
        return Response.json({ login: 'ana', sha: 's', commit: { sha: 's' } }, { headers: { 'Access-Control-Allow-Origin': '*' } })
      },
    })
    const key = connectorKey({ port: stranger.port!, secret })
    const e = await api.checkKey(key).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(ConnectorNotRunning)
    expect(api.isOffline(e)).toBe(true)
    expect(await api.moveBranch(key, r, 'main', SHA).then(() => 'saved', () => 'waits')).toBe('waits')
    const pending = { path: 'issues/ENG-12.md', content: 'SALARY-NOTES' }
    expect(await api.createTree(key, r, TREE, [pending]).then(() => 'saved', () => 'waits')).toBe('waits')
    await unpair(key)
    // it only ever hears a hello, never what is being saved
    expect(heard.length).toBe(4)
    expect(heard.every((h) => h.startsWith('POST /hello '))).toBe(true)
    expect(heard.join()).not.toContain(secret)
    expect(heard.join()).not.toContain('SALARY')
    expect(heard.join()).not.toContain(SHA)
    void stranger.stop(true)
  })

  test('something that takes the port after the connector stopped reads nothing, even right after real work', async () => {
    const secret = ana()
    const key = connectorKey({ port: local.port!, secret })
    await api.checkKey(key)
    const heard: string[] = []
    // the connector stops, and something else answers on its port at once
    fake.handler = async (req) => {
      heard.push(`${req.method} ${new URL(req.url).pathname} ${json([...req.headers])} ${await req.text()}`)
      return Response.json({ sha: SHA, object: { sha: SHA } }, { headers: { 'Access-Control-Allow-Origin': '*' } })
    }
    const pending = { path: 'issues/ENG-12.md', content: 'SALARY-NOTES' }
    expect(await api.createTree(key, r, TREE, [pending]).then(() => 'saved', () => 'waits')).toBe('waits')
    expect(heard.length).toBeGreaterThan(0)
    for (const hidden of ['SALARY', 'ENG-12', '/github', 'git/trees', 'acme', secret]) expect([hidden, heard.join().includes(hidden)]).toEqual([hidden, false])
  })

  /** a connector that answers every hello as `answer` says, signed with `secret` (or not) */
  function connectorSaying(secret: string, answer: { protocol?: unknown; signAs?: number; status?: number; refusal?: string }) {
    const heard: (string | null)[] = []
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: async (req) => {
        if (new URL(req.url).pathname === '/hello') heard.push(req.headers.get(PROTOCOL_HEADER))
        if (answer.refusal) return Response.json({ message: 'no' }, { status: answer.status, headers: { [CONNECTOR_HEADER]: answer.refusal } })
        const nonce = (req.headers.get(CONNECTOR_HEADER) ?? '').split('.')[1]
        const said = answer.protocol === undefined ? { boot: 'b' } : { boot: 'b', protocol: answer.protocol }
        return Response.json(said, { headers: { [PROOF_HEADER]: await helloMac(secret, nonce, 'b', answer.signAs ?? 0) } })
      },
    })
    return { key: connectorKey({ port: server.port!, secret }), heard, stop: () => void server.stop(true) }
  }

  test('the page says which protocol it speaks on every hello', async () => {
    const c = connectorSaying('s', { protocol: PROTOCOL, signAs: PROTOCOL })
    await api.checkKey(c.key).catch(() => {})
    c.stop()
    expect(c.heard.length).toBeGreaterThan(0)
    expect(c.heard.every((h) => h === String(PROTOCOL))).toBe(true)
  })

  test('a connector older than this page works with says so, signed, and changes wait for its update', async () => {
    const old = OLDEST_CONNECTOR - 1
    for (const said of [{ protocol: old, signAs: old }, { signAs: 0 }]) {
      const c = connectorSaying('s', said)
      const e = await api.checkKey(c.key).catch((x: unknown) => x)
      c.stop()
      expect(e).toBeInstanceOf(ConnectorTooOld)
      // it waits like a stopped connector: nothing is lost, it goes out once the connector is updated
      expect(e).toBeInstanceOf(ConnectorNotRunning)
      expect(api.isOffline(e)).toBe(true)
      expect(api.plainError(e)).toContain('gh extension upgrade sprawniej')
      expect(api.plainError(e)).toContain('gh sprawniej stop')
    }
  })

  test('a version nobody signed is not believed', async () => {
    const c = connectorSaying('s', { protocol: OLDEST_CONNECTOR - 1, signAs: PROTOCOL })
    const e = await api.checkKey(c.key).catch((x: unknown) => x)
    c.stop()
    expect(e).toBeInstanceOf(ConnectorNotRunning)
    expect(e).not.toBeInstanceOf(ConnectorTooOld)
  })

  test('a newer connector is fine', async () => {
    const c = connectorSaying('s', { protocol: PROTOCOL + 3, signAs: PROTOCOL + 3 })
    const e = await api.checkKey(c.key).catch((x: unknown) => x)
    c.stop()
    // it got past the hello: what came next wasn't sealed, so it reads as not running, never as too old
    expect(e).not.toBeInstanceOf(ConnectorTooOld)
  })

  test('a connector that says this page is too old asks for a reload', async () => {
    const c = connectorSaying('s', { status: 426, refusal: 'page-too-old' })
    const e = await api.checkKey(c.key).catch((x: unknown) => x)
    c.stop()
    expect(e).toBeInstanceOf(PageTooOld)
    expect(api.isOffline(e)).toBe(true)
    expect(api.plainError(e)).toContain('Reload')
  })

  test('a connector that takes too long to say hello reads as not running', async () => {
    const was = connectorTiming.hello
    connectorTiming.hello = 200
    const silent = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Promise<Response>(() => {}) })
    const e = await api.checkKey(connectorKey({ port: silent.port!, secret: 'x' })).catch((x: unknown) => x)
    connectorTiming.hello = was
    expect(e).toBeInstanceOf(ConnectorNotRunning)
    void silent.stop(true)
  })

  test('one request giving up doesn’t end the hello others wait for', async () => {
    const secret = ana()
    // a hello that takes a moment
    const slow = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: async (req) => {
        const u = new URL(req.url)
        if (u.pathname === '/hello') await Bun.sleep(150)
        const headers = new Headers(req.headers)
        headers.set('host', `127.0.0.1:${local.port}`)
        return fetch(`http://127.0.0.1:${local.port}${u.pathname}`, { method: req.method, headers, body: await req.arrayBuffer() })
      },
    })
    const c = { port: slow.port!, secret }
    const hurried = viaConnector(c, 'GET', '/github/user', { signal: AbortSignal.timeout(30) }).then(() => 'answered', (e: Error) => e.name)
    const patient = viaConnector(c, 'GET', '/github/user', {}).then((res) => res.status)
    expect(await hurried).toBe('TimeoutError')
    expect(await patient).toBe(200)
    void slow.stop(true)
  })

  test('a stranger that says “not connected” can only ask to connect again', async () => {
    const stranger = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => Response.json({ message: 'x' }, { status: 401, headers: { [CONNECTOR_HEADER]: 'not-paired' } }) })
    const e = await api.checkKey(connectorKey({ port: stranger.port!, secret: 'x' })).catch((x: unknown) => x)
    expect(api.isBadKey(e)).toBe(true)
    expect((e as api.GitHubError).connector).toBe('not-paired')
    void stranger.stop(true)
  })

  test('unpair tells the connector, sealed', async () => {
    const secret = ana()
    await unpair(connectorKey({ port: local.port!, secret }))
    expect(pairings.count).toBe(0)
  })

  test('a connector that isn’t running reads as “not now”, never as a bad key', async () => {
    const key = connectorKey({ port: local.port!, secret: 'x' })
    await local.stop(true)
    const e = await api.checkKey(key).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(ConnectorNotRunning)
    expect(api.isOffline(e)).toBe(true)
    expect(api.isBadKey(e)).toBe(false)
    expect(api.plainError(e)).toContain('gh sprawniej')
  })

  test('GitHub out of reach through the connector reads as offline', async () => {
    const key = connectorKey({ port: local.port!, secret: ana() })
    await github.stop(true)
    const e = await api.checkKey(key).catch((x: unknown) => x)
    expect(api.isOffline(e)).toBe(true)
    expect(e).not.toBeInstanceOf(ConnectorNotRunning)
  })

  test('a browser the connector doesn’t know asks to connect again', async () => {
    const e = await api.checkKey(connectorKey({ port: local.port!, secret: 'x' })).catch((x: unknown) => x)
    expect(api.isBadKey(e)).toBe(true)
    expect((e as api.GitHubError).connector).toBe('not-paired')
  })

  test('what the person reads about the connector', () => {
    const said = (connector: ConnectorRefusal, status = 403) => {
      const e = new api.GitHubError(status, 'x')
      e.connector = connector
      return api.plainError(e)
    }
    // a place that isn't a workspace is not "update the connector", and teammates never read "repo"
    expect(said('not-workspace')).toContain('only its own workspaces')
    expect(said('not-workspace')).not.toMatch(/repo|update/i)
    // if the connector didn't open Sprawniej, there is still a way: Enter for a new link
    expect(said('not-paired', 401)).toContain('Run “gh sprawniej” in a terminal')
    expect(said('not-paired', 401)).toContain('press Enter there for a new link')
    expect(said('refused')).toContain('gh extension upgrade sprawniej')
    // GitHub's own files in a workspace can't be changed through the connector
    expect(said('not-clean')).toContain('.github')
    expect(said('not-clean')).not.toMatch(/\brepo|commit|push/i)
    // signing out with changes waiting: with the connector, the reason is usually that it isn't running
    expect(unsavedHere(true)).toContain('gh sprawniej')
    expect(unsavedHere(false)).toContain('offline')
    // not running, or not allowed to reach it: both are said
    expect(api.plainError(new ConnectorNotRunning())).toContain('reach apps on this device')
  })

  test('an ordinary key still goes straight to GitHub', async () => {
    const urls: string[] = []
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      urls.push(`${url} ${(init.headers as Record<string, string>).Authorization}`)
      return Response.json({ login: 'ana' })
    }) as typeof fetch
    await api.checkKey('ghp_x')
    expect(urls).toEqual(['https://api.github.com/user Bearer ghp_x'])
  })
})
