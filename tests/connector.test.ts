import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { allow, type Pass } from '../connector/gh-sprawniej/rules'
import { CODE_LASTS, EXPIRES, Pairings, type State } from '../connector/gh-sprawniej/pairings'
import { fileStore } from '../connector/gh-sprawniej/store'
import { opener } from '../connector/gh-sprawniej/open'
import { answerMac, CONNECTOR_HEADER, DEFAULT_PORT, helloMac, keyId, PROOF_HEADER, readSignature, requestMac, sameMac, sessionKey, signRequest, WINDOW } from '../connector/gh-sprawniej/protocol'
import { connector, type Gh } from '../connector/gh-sprawniej/server'
import { ConnectorNotRunning, connectorKey, isConnector, pair, readConnectLink, readConnectorKey, unpair, viaConnector } from '@/github/connector'
import * as api from '@/github/api'

const APP = 'https://mikolajpochec.github.io'
const r = { owner: 'acme', repo: 'workspace-sprawniej-web' }
const base = '/repos/acme/workspace-sprawniej-web'
const SHA = 'a'.repeat(40)
const TREE = 'f'.repeat(40)
const json = (v: unknown) => JSON.stringify(v)
const pass = (method: string, path: string, body?: unknown) => allow(method, path, body === undefined ? undefined : typeof body === 'string' ? body : json(body))
const passed = pass

describe('protocol: the secret is never sent, answers are signed', () => {
  test('a request’s signature names the pairing without its secret, and covers what is asked', async () => {
    const req = { method: 'PATCH', path: '/github/x', body: '{"a":1}', headers: { Accept: 'application/vnd.github+json' } }
    const { header, nonce } = await signRequest('s3cret', 'boot1', req, 1000, 'n1')
    expect(header).not.toContain('s3cret')
    const sig = readSignature(header)!
    expect(sig).toMatchObject({ id: await keyId('s3cret'), at: 1000, nonce: 'n1' })
    expect(nonce).toBe('n1')
    const key = await sessionKey('s3cret', 'boot1')
    expect(sameMac(sig.mac, await requestMac(key, 1000, 'n1', req))).toBe(true)
    for (const other of [
      requestMac(await sessionKey('other', 'boot1'), 1000, 'n1', req),
      requestMac(await sessionKey('s3cret', 'boot2'), 1000, 'n1', req),
      requestMac(key, 1001, 'n1', req),
      requestMac(key, 1000, 'n2', req),
      requestMac(key, 1000, 'n1', { ...req, method: 'POST' }),
      requestMac(key, 1000, 'n1', { ...req, path: '/github/y' }),
      requestMac(key, 1000, 'n1', { ...req, body: '{"a":2}' }),
      // the headers passed on to GitHub are signed too
      requestMac(key, 1000, 'n1', { ...req, headers: { Accept: 'application/vnd.github.raw+json' } }),
      requestMac(key, 1000, 'n1', { ...req, headers: { ...req.headers, 'If-None-Match': 'x' } }),
    ])
      expect(sameMac(sig.mac, await other)).toBe(false)
    // a header GitHub never gets doesn't matter
    expect(sameMac(sig.mac, await requestMac(key, 1000, 'n1', { ...req, headers: { ...req.headers, 'X-Other': '1' } }))).toBe(true)
  })

  test('each start of the connector has its own keys, and says which with a signed hello', async () => {
    expect(await sessionKey('s', 'a')).not.toBe(await sessionKey('s', 'b'))
    expect(await sessionKey('s', 'a')).not.toBe(await sessionKey('t', 'a'))
    expect(await sessionKey('s', 'a')).not.toBe('s')
    expect(await helloMac('s', 'n', 'boot')).not.toBe(await helloMac('s', 'm', 'boot'))
    expect(await helloMac('s', 'n', 'boot')).not.toBe(await helloMac('t', 'n', 'boot'))
  })

  test('each request gets its own nonce', async () => {
    const a = await signRequest('s', 'b', { method: 'GET', path: '/x' })
    const b = await signRequest('s', 'b', { method: 'GET', path: '/x' })
    expect(a.nonce).not.toBe(b.nonce)
    expect(a.nonce.length).toBeGreaterThanOrEqual(16)
  })

  test('a pairing’s id is a hash, the same each time', async () => {
    expect(await keyId('s')).toBe(await keyId('s'))
    expect(await keyId('s')).not.toBe(await keyId('t'))
    expect(await keyId('s')).toMatch(/^[0-9a-f]{32}$/)
  })

  test('an answer’s signature covers its nonce, status, the headers the page reads and the body', async () => {
    const body = new TextEncoder().encode('{"sha":"1"}')
    const h = (extra: Record<string, string> = {}) => new Headers({ 'content-type': 'application/json', etag: 'W/"1"', ...extra })
    const mac = await answerMac('s', 'n', 200, h(), body)
    expect(await answerMac('s', 'n', 200, h({ 'x-unrelated': '1' }), body)).toBe(mac)
    for (const other of [
      answerMac('t', 'n', 200, h(), body),
      answerMac('s', 'm', 200, h(), body),
      answerMac('s', 'n', 201, h(), body),
      answerMac('s', 'n', 200, h({ etag: 'W/"2"' }), body),
      answerMac('s', 'n', 200, h({ 'x-sprawniej-connector': 'refused' }), body),
      answerMac('s', 'n', 200, h(), new TextEncoder().encode('{"sha":"2"}')),
    ])
      expect(await other).not.toBe(mac)
  })

  test('reads only well-formed signatures', () => {
    for (const h of ['', 'abc', 'a.b.c', 'x.1.n.m.extra', 'a'.repeat(32) + '.notanumber.n.m']) expect(readSignature(h)).toBeNull()
  })
})

describe('allow: only what Sprawniej asks GitHub, only for workspaces', () => {
  test('reading and saving a workspace passes, after checking it is one', () => {
    expect(passed('GET', '/user')).toEqual({ path: '/user', checks: [] })
    expect(passed('GET', '/user/repos?per_page=100&page=1&sort=updated&affiliation=owner,collaborator')?.path).toBe('/user/repos?per_page=100&page=1&sort=updated&affiliation=owner,collaborator')
    expect(passed('GET', `${base}/git/ref/heads/feat%2Fx`)?.path).toBe(`${base}/git/ref/heads/feat%2Fx`)
    const tree = passed('POST', `${base}/git/trees`, { base_tree: SHA, tree: [{ path: 'teams/ENG/team.json', mode: '100644', type: 'blob', content: '{}' }] })
    expect(tree?.checks).toEqual([{ kind: 'workspace', repo: 'acme/workspace-sprawniej-web' }])
    const move = passed('PATCH', `${base}/git/refs/heads/main`, { sha: SHA, force: false })
    expect(move?.checks).toEqual([
      { kind: 'workspace', repo: 'acme/workspace-sprawniej-web' },
      { kind: 'clean', repo: 'acme/workspace-sprawniej-web', sha: SHA },
    ])
    expect(passed('PUT', `${base}/contents/sprawniej.json`, { message: 'm', content: 'e30=', author: { name: 'A', email: 'a@x' }, committer: { name: 'A', email: 'a@x' } })?.checks).toEqual([
      { kind: 'empty', repo: 'acme/workspace-sprawniej-web' },
    ])
  })

  test('GitHub gets the body that was checked, nothing more', () => {
    const p = passed('PATCH', `${base}/git/refs/heads/main`, '{"sha":"' + SHA + '","force":true,"force":false}') as Pass
    expect(JSON.parse(p.body!)).toEqual({ sha: SHA, force: false })
    expect(p.body).not.toContain('true')
  })

  test('refuses everything else an account can do', () => {
    const no: [string, string, unknown?][] = [
      ['DELETE', base],
      ['PATCH', base, { private: false }],
      ['GET', '/user/emails'],
      ['POST', '/user/keys', {}],
      ['GET', '/gists'],
      ['PUT', `${base}/contents/.github/workflows/x.yml`, {}],
      ['PUT', `${base}/contents/package.json`, {}],
      ['GET', `${base}/actions/secrets`],
      ['POST', `${base}/hooks`, {}],
      ['POST', `${base}/keys`, {}],
      ['GET', `${base}/keys`],
      ['CONNECT', '/user'],
    ]
    for (const [m, p, b] of no) expect([m, p, pass(m, p, b)]).toEqual([m, p, null])
  })

  test('refuses tricks in the address', () => {
    for (const p of [
      '//evil.example/user',
      'https://evil.example/user',
      '@evil.example/user',
      '\\\\evil.example/user',
      '/users/x/../../gists',
      '/users/..%2Fgists',
      '/users/%252e%252e%252fgists',
      `${base}/git/ref/heads/%2e%2e%2f%2e%2e%2fhooks`,
      `${base}/git/ref/heads/%zz`,
      '/user?evil=1',
    ])
      expect([p, pass('GET', p)]).toEqual([p, null])
  })

  test('a change never carries anything in its address', () => {
    expect(pass('PATCH', `${base}/git/refs/heads/main?force=true`, { sha: SHA, force: false })).toBeNull()
    expect(pass('POST', '/graphql?query=mutation{x}', { query: 'query { viewer { login } }' })).toBeNull()
    expect(pass('POST', '/user/repos?visibility=public', { name: 'w', private: true })).toBeNull()
  })

  test('never overwrites teammates’ saves', () => {
    for (const b of [{ sha: SHA, force: true }, { sha: SHA, force: 0 }, { sha: SHA, force: '' }, { sha: SHA }, 'not json', { sha: 1, force: false }])
      expect(pass('PATCH', `${base}/git/refs/heads/main`, b)).toBeNull()
  })

  test('never writes GitHub’s own automation files, or folders that could hold them', () => {
    const tree = (e: object) => pass('POST', `${base}/git/trees`, { tree: [e] })
    // a .github folder anywhere: a folder from deeper down can become the top of a later save (base_tree)
    for (const path of ['.github/workflows/x.yml', '.GitHub/workflows/x.yml', '.github', './.github/x', '/.github/x', 'a/../.github/x', 'a//b', '', 'x/.github/workflows/a.yml', 'x/y/.GITHUB/a'])
      expect([path, tree({ path, mode: '100644', type: 'blob', content: 'x' })]).toEqual([path, null])
    expect(tree({ path: 'x', mode: '040000', type: 'tree', sha: SHA })).toBeNull()
    expect(tree({ path: 'x', mode: '100755', type: 'blob', content: 'x' })).toBeNull()
    expect(tree({ path: 'x', mode: '120000', type: 'blob', content: '/etc' })).toBeNull()
    expect(pass('POST', `${base}/git/trees`, {})).toBeNull()
  })

  test('new workspaces are private, and nothing else about them can be chosen', () => {
    const repo = { name: 'w', private: true, description: 'Sprawniej workspace', has_issues: false, has_wiki: false, has_projects: false, auto_init: false }
    expect(passed('POST', '/user/repos', repo)?.path).toBe('/user/repos')
    expect(passed('POST', '/orgs/acme/repos', repo)?.path).toBe('/orgs/acme/repos')
    expect(pass('POST', '/user/repos', { name: 'a' })).toBeNull()
    expect(pass('POST', '/orgs/acme/repos', { ...repo, private: false })).toBeNull()
    expect(pass('POST', '/orgs/acme/repos', { ...repo, visibility: 'public' })).toBeNull()
  })

  test('access is given only as Sprawniej gives it', () => {
    expect(passed('PUT', `${base}/collaborators/ben`, { permission: 'push' })?.checks).toEqual([{ kind: 'workspace', repo: 'acme/workspace-sprawniej-web' }])
    expect(pass('PUT', `${base}/collaborators/ben`, { permission: 'admin' })).toBeNull()
    expect(pass('PUT', `${base}/collaborators/ben`, {})).toBeNull()
  })

  test('nothing about who is in an organization or its teams, and no moving a workspace', () => {
    const no: [string, string, unknown?][] = [
      ['PUT', '/orgs/acme/teams/t/repos/acme/workspace-sprawniej-web', { permission: 'push' }],
      ['PUT', '/orgs/acme/teams/t/memberships/ben', { role: 'member' }],
      ['POST', '/orgs/acme/teams', { name: 'w', privacy: 'closed' }],
      ['POST', '/orgs/acme/invitations', { invitee_id: 7, role: 'direct_member' }],
      ['DELETE', '/orgs/acme/invitations/4'],
      ['PUT', '/orgs/acme/memberships/ben', { role: 'admin' }],
      ['DELETE', '/orgs/acme/memberships/ben'],
      ['POST', `${base}/transfer`, { new_owner: 'acme' }],
      ['GET', '/orgs/acme/members'],
      ['GET', '/orgs/acme/invitations'],
    ]
    for (const [m, p, b] of no) expect([m, p, pass(m, p, b)]).toEqual([m, p, null])
  })

  test('GraphQL: only the questions Sprawniej asks, about a workspace', () => {
    const vars = { owner: 'acme', name: 'workspace-sprawniej-web' }
    const blobs = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { b0: object(oid: "${SHA}") { ... on Blob { text isBinary isTruncated } }\nb1: object(oid: "${'b'.repeat(40)}") { ... on Blob { text isBinary isTruncated } } } }`
    expect(passed('POST', '/graphql', { query: blobs, variables: vars })?.checks).toEqual([{ kind: 'workspace', repo: 'acme/workspace-sprawniej-web' }])
    for (const query of [
      'query { viewer { login } }',
      'query { viewer { gists(privacy: ALL) { nodes { files { text } } } } }',
      blobs.replace('text isBinary', 'text isBinary } } viewer { email } x: object(oid: "1") { ... on Blob { text'),
      'mutation { deleteIssue }',
      'subscription { x }',
    ])
      expect(pass('POST', '/graphql', { query, variables: vars })).toBeNull()
    expect(pass('POST', '/graphql', { query: blobs, variables: { ...vars, extra: 1 } })).toBeNull()
    // the names go into the address the workspace is checked at
    for (const name of ['secret/../../acme/workspace-sprawniej-web', '..', 'a b', ''])
      expect([name, pass('POST', '/graphql', { query: blobs, variables: { owner: 'victim', name } })]).toEqual([name, null])
    expect(pass('POST', '/graphql', { query: blobs })).toBeNull()
    expect(pass('POST', '/graphql')).toBeNull()
  })
})

function memory(): { load: () => State; save: (s: State) => void; saves: number; state: State } {
  const m = {
    state: { browsers: [] } as State,
    saves: 0,
    load: () => structuredClone(m.state),
    save: (s: State) => {
      m.saves++
      m.state = structuredClone(s)
    },
  }
  return m
}

describe('Pairings', () => {
  test('a code lets one browser in, once, as the account it was made for', () => {
    const p = new Pairings(memory())
    const code = p.newCode('ana')
    expect(code.length).toBeGreaterThanOrEqual(22)
    expect(p.useCode(code)).toBe('ana')
    expect(p.useCode(code)).toBeNull()
  })

  test('a code stops working after ten minutes and when there is a newer one; wrong tries don’t end it', () => {
    let now = 0
    const p = new Pairings(memory(), () => now)
    const old = p.newCode('ana')
    const code = p.newCode('ana')
    expect(p.useCode(old)).toBeNull()
    now = CODE_LASTS + 1
    expect(p.useCode(code)).toBeNull()
    const next = p.newCode('ana')
    for (let i = 0; i < 50; i++) expect(p.useCode('wrong')).toBeNull()
    expect(p.useCode(next)).toBe('ana')
  })

  test('no code made yet: nothing gets in', () => {
    expect(new Pairings(memory()).useCode('')).toBeNull()
  })

  test('the code lives in the file, so forgetting everything ends it too', () => {
    const store = memory()
    const p = new Pairings(store)
    const code = p.newCode('ana')
    store.state = { browsers: [] }
    expect(p.useCode(code)).toBeNull()
  })

  test('a browser is found by its secret’s id and page, and can be removed', async () => {
    const store = memory()
    const secret = new Pairings(store).add('ana', APP)
    expect(secret.length).toBeGreaterThanOrEqual(43)
    const id = await keyId(secret)
    const again = new Pairings(store)
    expect(again.find(id, APP)?.login).toBe('ana')
    expect(again.find(id, 'https://other.example')).toBeUndefined()
    expect(again.find('nope', APP)).toBeUndefined()
    again.remove(id)
    expect(new Pairings(store).find(id, APP)).toBeUndefined()
  })

  test('a browser unused for a month is forgotten; using it now and then keeps it', async () => {
    let now = 0
    const store = memory()
    const p = new Pairings(store, () => now)
    const kept = await keyId(p.add('ana', APP))
    const idle = await keyId(p.add('ana', APP))
    now = EXPIRES - 60_000
    p.touch(kept)
    now = EXPIRES + 60_000
    expect(p.find(kept, APP)).toBeDefined()
    expect(p.find(idle, APP)).toBeUndefined()
    expect(p.count).toBe(1)
  })

  test('using a browser writes the file at most once an hour', async () => {
    let now = 0
    const store = memory()
    const p = new Pairings(store, () => now)
    const id = await keyId(p.add('ana', APP))
    const before = store.saves
    for (let i = 0; i < 50; i++) {
      now += 60_000
      p.touch(id)
    }
    expect(store.saves - before).toBeLessThanOrEqual(1)
  })
})

describe('the pairings file', () => {
  let dir: string
  beforeEach(() => {
    dir = join(mkdtempSync(join(tmpdir(), 'sprawniej-store-')), 'cfg')
  })

  test('only the person can read it, and it survives a restart', () => {
    const s = fileStore(dir)
    s.save({ browsers: [{ id: 'i', key: 'k', login: 'ana', origin: APP, at: 'x', used: 'x' }] })
    expect(statSync(dir).mode & 0o777).toBe(0o700)
    expect(statSync(join(dir, 'browsers.json')).mode & 0o777).toBe(0o600)
    expect(fileStore(dir).load().browsers[0].login).toBe('ana')
  })

  test('a folder others could write to is made private', () => {
    mkdirSync(dir, { recursive: true })
    chmodSync(dir, 0o777)
    fileStore(dir).save({ browsers: [] })
    expect(statSync(dir).mode & 0o777).toBe(0o700)
  })

  test('a planted link is never written through', () => {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const target = join(dir, '..', 'target')
    writeFileSync(target, 'keep')
    symlinkSync(target, join(dir, 'browsers.json.new'))
    fileStore(dir).save({ browsers: [] })
    expect(readFileSync(target, 'utf8')).toBe('keep')
    expect(lstatSync(join(dir, 'browsers.json')).isSymbolicLink()).toBe(false)
  })

  test('nothing there, an older file or a damaged one: no browsers, and no crash', () => {
    expect(fileStore(dir).load()).toEqual({ browsers: [] })
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'browsers.json'), '[{"hash":"x","login":"ana"}]')
    expect(fileStore(dir).load()).toEqual({ browsers: [] })
    writeFileSync(join(dir, 'browsers.json'), '{"browsers": [}')
    expect(fileStore(dir).load()).toEqual({ browsers: [] })
  })

  test('clear forgets everything, also what a crash left half written', () => {
    const s = fileStore(dir)
    s.save({ browsers: [{ id: 'i', key: 'k', login: 'ana', origin: APP, at: 'x', used: 'x' }], code: { hash: 'h', login: 'ana', until: 1 } })
    writeFileSync(join(dir, 'browsers.json.0123abcd'), '{"browsers":[{"key":"SECRET"}]}')
    s.clear()
    expect(fileStore(dir).load()).toEqual({ browsers: [] })
    expect(readdirSync(dir).filter((f) => f.startsWith('browsers.json'))).toEqual([])
  })

  test('a file others could read is made private as soon as it is read', () => {
    mkdirSync(dir, { recursive: true })
    chmodSync(dir, 0o755)
    writeFileSync(join(dir, 'browsers.json'), '{"browsers":[]}', { mode: 0o644 })
    chmodSync(join(dir, 'browsers.json'), 0o644)
    fileStore(dir).load()
    expect(statSync(dir).mode & 0o777).toBe(0o700)
    expect(statSync(join(dir, 'browsers.json')).mode & 0o777).toBe(0o600)
  })
})

describe('opening the connect link', () => {
  const url = 'https://mikolajpochec.github.io/sprawniej/#/connect/47615/SECRETCODE_x-1'
  test('the link never goes into a program’s arguments', () => {
    for (const platform of ['darwin', 'win32', 'linux']) {
      const o = opener(platform, url, '/tmp/sprawniej-open-x')
      expect([platform, o.args.join(' ')]).not.toEqual([platform, expect.stringContaining('SECRETCODE')])
      expect(o.cmd).not.toContain('SECRETCODE')
      expect((o.input ?? '') + (o.file?.html ?? '')).toContain('SECRETCODE_x-1')
    }
  })

  test('on Linux it opens a page only the person can read, which moves on to the link', () => {
    const o = opener('linux', url, '/tmp/sprawniej-open-x')
    expect(o.file?.path.startsWith('/tmp/sprawniej-open-x/')).toBe(true)
    expect(o.args).toEqual([o.file!.path])
  })

  test('quotes in an address can’t break out', () => {
    const odd = 'http://localhost:5173/a"b\'c\\d#/connect/47615/x'
    expect(opener('darwin', odd, '/t').input).toBe('open location "http://localhost:5173/a\\"b\'c\\\\d#/connect/47615/x"')
    // PowerShell reading its input skips a last line with no line end
    expect(opener('win32', odd, '/t').input).toBe("Start-Process 'http://localhost:5173/a\"b''c\\d#/connect/47615/x'\n")
    expect(opener('linux', odd, '/t').file?.html).not.toContain('a"b')
  })
})

/** GitHub and the connector on real ports, gh made up */
let github: ReturnType<typeof Bun.serve>
let local: ReturnType<typeof Bun.serve>
let pairings: Pairings
let mem: ReturnType<typeof memory>
let seen: { method: string; path: string; auth: string | null; body: string; headers: Headers }[]
let answer: (req: Request) => Response
let tokens: Record<string, string>
let paired: string[]
const world = { notWorkspace: new Set<string>(), empty: new Set<string>(), dirty: new Set<string>(), truncated: new Set<string>() }

/** what GitHub says when the connector checks a request first */
function checks(req: Request): Response | undefined {
  const p = new URL(req.url).pathname
  const no = (status = 404) => Response.json({ message: status === 409 ? 'Git Repository is empty.' : 'Not Found' }, { status })
  let m: RegExpExecArray | null
  if (req.method !== 'GET') return undefined
  if ((m = /^\/repos\/([^/]+\/[^/]+)\/contents\/sprawniej\.json$/.exec(p))) return world.notWorkspace.has(m[1]) || world.empty.has(m[1]) ? no() : Response.json({ type: 'file' })
  if ((m = /^\/repos\/([^/]+\/[^/]+)\/commits$/.exec(p))) return world.empty.has(m[1]) ? no(409) : Response.json([{ sha: SHA }])
  // a commit's tree has the commit's own sha here, so a "dirty" commit has a dirty tree
  if ((m = /\/git\/commits\/([0-9a-f]{40})$/.exec(p))) return Response.json({ sha: m[1], tree: { sha: m[1] }, parents: [] })
  if ((m = /\/git\/trees\/([0-9a-f]{40})$/.exec(p))) return Response.json({ tree: [{ path: world.dirty.has(m[1]) ? '.github' : 'sprawniej.json', type: 'tree' }], truncated: world.truncated.has(m[1]) })
  return undefined
}

beforeEach(() => {
  seen = []
  paired = []
  tokens = { ana: 'gho_ana', ben: 'gho_ben' }
  world.notWorkspace.clear()
  world.empty.clear()
  world.dirty.clear()
  world.truncated.clear()
  answer = () => Response.json({ login: 'ana', id: 1, name: 'Ana', avatar_url: 'x' }, { headers: { ETag: 'W/"1"', 'X-OAuth-Scopes': 'repo, read:org', 'Set-Cookie': 'a=b' } })
  github = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (req) => {
      const u = new URL(req.url)
      seen.push({ method: req.method, path: u.pathname + u.search, auth: req.headers.get('authorization'), body: await req.clone().text(), headers: req.headers })
      return checks(req) ?? answer(req)
    },
  })
  pairings = new Pairings((mem = memory()))
  const gh: Gh = {
    login: async () => 'ana',
    token: async (login) => {
      if (!tokens[login]) throw new Error('signed out')
      return tokens[login]
    },
  }
  local = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: (req) => handler(req) })
  restart = () => (handler = connector({ port: local.port!, origins: [APP], pairings, gh, upstream: `http://127.0.0.1:${github.port}`, onPair: (login) => paired.push(login) }))
  restart()
})
let handler: (req: Request) => Promise<Response>
/** the connector stops and starts again, as after Ctrl+C and `gh sprawniej` */
let restart: () => void
afterEach(() => {
  void github.stop(true)
  void local.stop(true)
})

interface Call {
  method?: string
  body?: string
  headers?: Record<string, string>
  /** sign it with this pairing secret */
  secret?: string
  at?: number
  nonce?: string
  /** sign it as if for this address */
  signedPath?: string
  /** sign it for this start of the connector (default: ask it with a hello) */
  boot?: string
}
/** the connector's hello: which start it is, signed with the pairing's secret */
async function hello(secret: string, nonce = 'hello-nonce') {
  const res = await fetch(`http://127.0.0.1:${local.port}/hello`, { method: 'POST', headers: { Origin: APP, [CONNECTOR_HEADER]: `${await keyId(secret)}.${nonce}` } })
  return { res, nonce }
}
async function bootOf(secret: string) {
  const { res, nonce } = await hello(secret)
  const { boot } = (await res.json()) as { boot: string }
  expect(res.headers.get(PROOF_HEADER)).toBe(await helloMac(secret, nonce, boot))
  return boot
}
async function call(path: string, c: Call = {}) {
  const method = c.method ?? 'GET'
  // as the page sends them (src/github/connector.ts): fetch would add its own Accept after signing
  const headers: Record<string, string> = { Origin: APP, Accept: 'application/vnd.github+json', ...c.headers }
  let nonce = ''
  let key = ''
  if (c.secret) {
    const boot = c.boot ?? (await bootOf(c.secret).catch(() => 'unknown'))
    const s = await signRequest(c.secret, boot, { method, path: c.signedPath ?? path, body: c.body, headers }, c.at, c.nonce)
    headers[CONNECTOR_HEADER] = s.header
    nonce = s.nonce
    key = await sessionKey(c.secret, boot)
  }
  const res = await fetch(`http://127.0.0.1:${local.port}${path}`, { method, headers, body: c.body })
  return { res, nonce, key }
}
const ana = () => pairings.add('ana', APP)
/** did the connector sign this answer? (`key`: the session key the request was signed with) */
async function proven(res: Response, key: string, nonce: string) {
  const body = new Uint8Array(await res.clone().arrayBuffer())
  return sameMac(res.headers.get(PROOF_HEADER) ?? '', await answerMac(key, nonce, res.status, res.headers, body))
}
const refusedAs = (res: Response) => res.headers.get(CONNECTOR_HEADER)
const writes = () => seen.filter((s) => s.method !== 'GET')

describe('connector', () => {
  test('passes a signed request on with gh’s key, signs the answer, and never shows the key', async () => {
    const secret = ana()
    const { res, nonce, key } = await call('/github/user', { secret })
    expect(res.status).toBe(200)
    expect(seen[0]).toMatchObject({ method: 'GET', path: '/user', auth: 'Bearer gho_ana' })
    expect(seen[0].headers.get('x-sprawniej-connector')).toBeNull()
    expect(seen[0].headers.get('origin')).toBeNull()
    expect(await proven(res, key, nonce)).toBe(true)
    const all = (await res.text()) + json([...res.headers])
    expect(all).not.toContain('gho_ana')
    expect(res.headers.get('access-control-allow-origin')).toBe(APP)
    expect(res.headers.get('etag')).toBe('W/"1"')
    const exposed = res.headers.get('access-control-expose-headers')?.toLowerCase()
    expect(exposed).toContain('x-oauth-scopes')
    expect(exposed).toContain('x-sprawniej-proof')
    expect(res.headers.get('set-cookie')).toBeNull()
  })

  test('GitHub’s short-lived clone key never reaches the page, however deep and whatever the answer says it is', async () => {
    const secret = ana()
    answer = () => Response.json({ full_name: 'acme/w', temp_clone_token: 'CLONE', permissions: { push: true }, parent: { temp_clone_token: 'CLONE2' } })
    const body = await (await call(`/github${base}`, { secret })).res.text()
    expect(body).not.toContain('CLONE')
    expect(JSON.parse(body)).toEqual({ full_name: 'acme/w', permissions: { push: true }, parent: {} })
    answer = () => Response.json([{ repository: { temp_clone_token: 'CLONE3' } }])
    expect(await (await call('/github/user/repository_invitations', { secret })).res.text()).not.toContain('CLONE')
    answer = () => new Response('{"temp_clone_token":"CLONE4"}', { headers: { 'Content-Type': 'text/plain' } })
    expect(await (await call(`/github${base}`, { secret })).res.text()).not.toContain('CLONE')
    answer = () => new Response('not json "temp_clone_token" CLONE5', { headers: { 'Content-Type': 'text/plain' } })
    const odd = (await call(`/github${base}`, { secret })).res
    expect(odd.ok).toBe(false)
    expect(await odd.text()).not.toContain('CLONE')
  })

  test('an answer with no type still checks out on the page', async () => {
    const secret = ana()
    answer = () => new Response(new Uint8Array([1, 2, 3]))
    const { res, nonce, key } = await call(`/github${base}`, { secret })
    expect(res.status).toBe(200)
    expect(await proven(res, key, nonce)).toBe(true)
  })

  test('other pages, and no page at all, get nothing', async () => {
    const secret = ana()
    for (const Origin of ['https://evil.example', 'null', '']) {
      const { res } = await call('/github/user', { secret, headers: { Origin } })
      expect(res.status).toBe(403)
      expect(res.headers.get('access-control-allow-origin')).toBeNull()
    }
    expect(seen).toHaveLength(0)
  })

  test('a web address pointed at this computer gets nothing (DNS rebinding)', async () => {
    const { res } = await call('/github/user', { secret: ana(), headers: { Host: `evil.example:${local.port}` } })
    expect(res.status).toBe(403)
    expect(seen).toHaveLength(0)
  })

  test('an unsigned request or an unknown browser is told to connect again', async () => {
    const secret = ana()
    const unsigned = (await call('/github/user', { headers: { [CONNECTOR_HEADER]: secret } })).res
    expect(unsigned.status).toBe(401)
    expect(refusedAs(unsigned)).toBe('not-paired')
    const unknown = (await call('/github/user', { secret: 'guess', boot: 'x' })).res
    expect(unknown.status).toBe(401)
    expect(refusedAs(unknown)).toBe('not-paired')
    expect(seen).toHaveLength(0)
  })

  test('a signature works once, for one request, for a minute, for this start of the connector', async () => {
    const secret = ana()
    const boot = await bootOf(secret)
    expect((await call('/github/user', { secret, boot, nonce: 'once' })).res.status).toBe(200)
    const again = [
      await call('/github/user', { secret, boot, nonce: 'once' }),
      await call('/github/user', { secret, boot, at: Date.now() - WINDOW - 5000 }),
      await call('/github/user', { secret, boot, at: Date.now() + WINDOW + 5000 }),
      await call('/github/user/orgs', { secret, boot, signedPath: '/github/user' }),
      await call('/github/user', { secret, boot: 'an-older-start' }),
    ]
    // signed with one Accept, sent with another: GitHub would answer something else than was signed
    const signedAccept = await signRequest(secret, boot, { method: 'GET', path: '/github/user', headers: { Accept: 'application/vnd.github+json' } })
    const swapped = await fetch(`http://127.0.0.1:${local.port}/github/user`, { headers: { Origin: APP, Accept: 'application/vnd.github.raw+json', [CONNECTOR_HEADER]: signedAccept.header } })
    const body = json({ sha: SHA, force: false })
    const sent = { Origin: APP, Accept: 'application/json', 'Content-Type': 'application/json' }
    const forged = await signRequest(secret, boot, { method: 'PATCH', path: `/github${base}/git/refs/heads/main`, body, headers: sent })
    const res = await fetch(`http://127.0.0.1:${local.port}/github${base}/git/refs/heads/main`, {
      method: 'PATCH',
      headers: { ...sent, [CONNECTOR_HEADER]: forged.header },
      body: json({ sha: 'b'.repeat(40), force: false }),
    })
    for (const r of [...again.map((c) => c.res), swapped, res]) {
      expect(r.status).toBe(409)
      // "say hello again": the page starts over with a new signature; a stranger can't read anything into it
      expect(refusedAs(r)).toBe('hello')
      expect(r.headers.get(PROOF_HEADER)).toBeNull()
    }
    expect(seen).toHaveLength(1)
  })

  test('copies of one request sent at once: only one gets through', async () => {
    const secret = ana()
    const boot = await bootOf(secret)
    const sent = { Origin: APP, Accept: 'application/json' }
    const { header } = await signRequest(secret, boot, { method: 'GET', path: '/github/user', headers: sent })
    const all = await Promise.all(Array.from({ length: 20 }, () => fetch(`http://127.0.0.1:${local.port}/github/user`, { headers: { ...sent, [CONNECTOR_HEADER]: header } })))
    expect(all.filter((r) => r.status === 200)).toHaveLength(1)
    expect(seen).toHaveLength(1)
  })

  test('after a restart, signatures made for the last start are refused', async () => {
    const secret = ana()
    const boot = await bootOf(secret)
    const sent = { Origin: APP, Accept: 'application/json' }
    const { header } = await signRequest(secret, boot, { method: 'GET', path: '/github/user', headers: sent })
    restart()
    const res = await fetch(`http://127.0.0.1:${local.port}/github/user`, { headers: { ...sent, [CONNECTOR_HEADER]: header } })
    expect(refusedAs(res)).toBe('hello')
    expect(seen).toHaveLength(0)
    expect(await bootOf(secret)).not.toBe(boot)
  })

  test('hello: a known browser learns which start this is, signed; a stranger doesn’t', async () => {
    const secret = ana()
    const { res, nonce } = await hello(secret)
    expect(res.status).toBe(200)
    const { boot } = (await res.json()) as { boot: string }
    expect(res.headers.get(PROOF_HEADER)).toBe(await helloMac(secret, nonce, boot))
    const unknown = (await hello('not-a-pairing')).res
    expect(unknown.status).toBe(401)
    expect(refusedAs(unknown)).toBe('not-paired')
    const bad = await fetch(`http://127.0.0.1:${local.port}/hello`, { method: 'POST', headers: { Origin: APP, [CONNECTOR_HEADER]: 'nonsense' } })
    expect(bad.status).toBe(401)
    const other = await fetch(`http://127.0.0.1:${local.port}/hello`, { method: 'POST', headers: { Origin: 'https://evil.example', [CONNECTOR_HEADER]: `${await keyId(secret)}.n` } })
    expect(other.status).toBe(403)
    expect(seen).toHaveLength(0)
  })

  test('refusals are signed too, so the page can tell them from a stranger', async () => {
    const secret = ana()
    const { res, nonce, key } = await call(`/github${base}`, { method: 'DELETE', secret })
    expect(res.status).toBe(403)
    expect(res.headers.get(CONNECTOR_HEADER)).toBe('refused')
    expect(await proven(res, key, nonce)).toBe(true)
    expect(seen).toHaveLength(0)
  })

  test('writes only to workspaces', async () => {
    const secret = ana()
    world.notWorkspace.add('acme/prod')
    const body = json({ permission: 'push' })
    expect((await call('/github/repos/acme/prod/collaborators/mallory', { method: 'PUT', body, secret })).res.status).toBe(403)
    expect(writes()).toHaveLength(0)
    expect((await call(`/github${base}/collaborators/ben`, { method: 'PUT', body, secret })).res.status).toBe(200)
    expect(writes()).toHaveLength(1)
  })

  test('the first file only goes into an empty repository', async () => {
    const secret = ana()
    const body = json({ message: 'm', content: 'e30=', author: { name: 'A', email: 'a@x' }, committer: { name: 'A', email: 'a@x' } })
    expect((await call('/github/repos/acme/prod/contents/sprawniej.json', { method: 'PUT', body, secret })).res.status).toBe(403)
    world.empty.add('acme/new')
    expect((await call('/github/repos/acme/new/contents/sprawniej.json', { method: 'PUT', body, secret })).res.status).toBe(200)
    expect(writes()).toHaveLength(1)
  })

  test('a branch never moves to a version with a .github folder', async () => {
    const secret = ana()
    world.dirty.add('c'.repeat(40))
    const move = (sha: string) => call(`/github${base}/git/refs/heads/main`, { method: 'PATCH', body: json({ sha, force: false }), secret })
    expect((await move('c'.repeat(40))).res.status).toBe(403)
    expect(writes()).toHaveLength(0)
    expect((await move(SHA)).res.status).toBe(200)
    expect(writes()).toHaveLength(1)
  })

  test('a version too big for GitHub to list whole is never taken as clean', async () => {
    const secret = ana()
    world.truncated.add('d'.repeat(40))
    const { res } = await call(`/github${base}/git/refs/heads/main`, { method: 'PATCH', body: json({ sha: 'd'.repeat(40), force: false }), secret })
    expect(res.status).toBe(403)
    expect(writes()).toHaveLength(0)
  })

  test('a browser keeps the account it was connected as', async () => {
    await call('/github/user', { secret: pairings.add('ben', APP) })
    expect(seen[0].auth).toBe('Bearer gho_ben')
  })

  test('a key gh has renewed is picked up at once', async () => {
    const secret = ana()
    answer = (req) => (req.headers.get('authorization') === 'Bearer gho_new' ? Response.json({}) : Response.json({ message: 'Bad credentials' }, { status: 401 }))
    const gone = (await call('/github/user', { secret })).res
    expect(gone.status).toBe(401)
    expect(gone.headers.get(CONNECTOR_HEADER)).toBe('gh-signed-out')
    tokens.ana = 'gho_new'
    expect((await call('/github/user', { secret })).res.status).toBe(200)
  })

  test('gh signed out', async () => {
    const secret = ana()
    tokens = {}
    const { res, nonce, key } = await call('/github/user', { secret })
    expect(res.status).toBe(401)
    expect(res.headers.get(CONNECTOR_HEADER)).toBe('gh-signed-out')
    expect(await proven(res, key, nonce)).toBe(true)
  })

  test('“nothing new” stays free, and is signed', async () => {
    const secret = ana()
    answer = (req) => new Response(null, { status: req.headers.get('if-none-match') === 'W/"1"' ? 304 : 500 })
    const { res, nonce, key } = await call(`/github${base}/git/ref/heads/main`, { secret, headers: { 'If-None-Match': 'W/"1"' } })
    expect(res.status).toBe(304)
    expect(await proven(res, key, nonce)).toBe(true)
  })

  test('a workspace that moved is followed on GitHub, and the key goes nowhere else', async () => {
    const other: string[] = []
    const elsewhere = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: (req) => (other.push(req.url), new Response('x')) })
    let to = '/repositories/7'
    answer = (req) => (new URL(req.url).pathname === base ? new Response(null, { status: 301, headers: { Location: to } }) : Response.json({ full_name: 'new/home' }))
    const secret = ana()
    expect(await (await call(`/github${base}`, { secret })).res.json()).toEqual({ full_name: 'new/home' })
    to = `http://127.0.0.1:${elsewhere.port}/x`
    expect((await call(`/github${base}`, { secret })).res.status).toBe(502)
    expect(other).toEqual([])
    void elsewhere.stop(true)
  })

  test('GitHub out of reach', async () => {
    const secret = ana()
    void github.stop(true)
    const { res, nonce, key } = await call('/github/user', { secret })
    expect(res.status).toBe(502)
    expect(res.headers.get(CONNECTOR_HEADER)).toBe('unreachable')
    expect(await proven(res, key, nonce)).toBe(true)
  })

  test('connecting a browser with a code, and forgetting it', async () => {
    const pair = (body: string) => call('/pair', { method: 'POST', body })
    expect((await pair(json({ code: 'wrong' }))).res.status).toBe(401)
    for (const odd of ['null', '1', '"x"', '[]', '{', '']) expect((await pair(odd)).res.status).toBe(401)
    const { secret, login } = (await (await pair(json({ code: pairings.newCode('ana') }))).res.json()) as { secret: string; login: string }
    expect(login).toBe('ana')
    expect(paired).toEqual(['ana'])
    expect((await call('/github/user', { secret })).res.status).toBe(200)
    expect((await call('/unpair', { method: 'POST', secret })).res.status).toBe(204)
    expect((await call('/github/user', { secret })).res.status).toBe(401)
  })

  test('forgetting everything while a browser connects leaves it out', async () => {
    let carryOn = () => {}
    const asked = new Promise<void>((done) => {
      const before = tokens
      tokens = new Proxy(before, {
        get: (t, k) => {
          done()
          return new Promise<void>((go) => (carryOn = go)).then(() => t[k as string]) as never
        },
      })
    })
    const pairing = call('/pair', { method: 'POST', body: json({ code: pairings.newCode('ana') }) })
    await asked
    // `gh sprawniej forget` empties the file meanwhile
    mem.state = { browsers: [] }
    carryOn()
    await (await pairing).res.text()
    expect(pairings.count).toBe(0)
  })

  test('connecting needs the account the link was made for to be signed in to gh', async () => {
    tokens = {}
    const { res } = await call('/pair', { method: 'POST', body: json({ code: pairings.newCode('ana') }) })
    expect(res.status).toBe(401)
    expect(res.headers.get(CONNECTOR_HEADER)).toBe('gh-signed-out')
    expect(pairings.count).toBe(0)
  })

  test('answers the browser’s question before a request', async () => {
    const { res } = await call('/github/user', { method: 'OPTIONS' })
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-headers')?.toLowerCase()).toContain('x-sprawniej-connector')
    expect(res.headers.get('access-control-allow-methods')).toContain('PATCH')
  })
})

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

  test('every request Sprawniej makes gets through', async () => {
    const key = connectorKey({ port: local.port!, secret: ana() })
    world.empty.add('ana/w')
    answer = (req) => {
      const p = new URL(req.url).pathname
      if (p === '/graphql') return Response.json({ data: { repository: { b0: { text: 'x', isBinary: false, isTruncated: false }, object: { history: { nodes: [] } } } } })
      if (p.endsWith(`/git/trees/${TREE}`)) return Response.json({ tree: [], truncated: false })
      if (p === '/user/repository_invitations') return Response.json([{ id: 3, repository: { full_name: api.repoKey(r) } }])
      if (/(repos|orgs|assignees|collaborators|invitations|members)$/.test(p) && req.method === 'GET') return Response.json([])
      return Response.json({ sha: SHA, object: { sha: SHA }, id: 1, slug: 'x', login: 'x', type: 'User', commit: { sha: SHA }, tree: { sha: TREE }, state: 'active', role: 'admin' })
    }
    const author = { name: 'Ana', email: 'a@example.com' }
    const w = { owner: 'ana', repo: 'w' }
    const calls: [string, Promise<unknown>][] = Object.entries({
      checkKey: api.checkKey(key), getUser: api.getUser(key, 'ben'), getUserOdd: api.getUser(key, 'žaba'), getRepo: api.getRepo(key, r), listMyRepos: api.listMyRepos(key),
      listMyOrgs: api.listMyOrgs(key), createRepo: api.createRepo(key, 'ana', 'ana', 'w'), createOrgRepo: api.createRepo(key, 'acme', 'ana', 'w'), listPeople: api.listPeople(key, r),
      invite: api.invite(key, r, 'ben'), listSentInvitations: api.listSentInvitations(key, r), listMyInvitations: api.listMyInvitations(key), acceptInvitation: api.acceptInvitation(key, r),
      getHead: api.getHead(key, r, 'feat/x', 'W/"1"'), getCommit: api.getCommit(key, r, SHA), getFiles: api.getFiles(key, r, TREE), compare: api.compare(key, r, 'a', 'b'),
      getBlobs: api.getBlobs(key, r, [SHA]), fileHistory: api.fileHistory(key, r, 'teams/ENG/team.json'),
      createTree: api.createTree(key, r, TREE, [{ path: 'a.json', content: '{}' }, { path: 'assets/a.png', content: 'base64:AA==' }, { path: 'b.json', content: null }, { path: 'big.json', content: 'x'.repeat(300_000) }]),
      createCommit: api.createCommit(key, r, 'm', TREE, [SHA], author), moveBranch: api.moveBranch(key, r, 'feat/x', SHA), createFirstFile: api.createFirstFile(key, w, 'sprawniej.json', '{}', 'm', author),
    })
    const failed = (await Promise.all(calls.map(([name, p]) => p.then(() => null, (e: unknown) => `${name}: ${(e as Error).message}`)))).filter(Boolean)
    expect(failed).toEqual([])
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

  test('“say hello again” (a request that waited over a minute) makes the page sign again, once, not read as “not connected”', async () => {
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
        return fetch(`http://127.0.0.1:${local.port}${u.pathname}${u.search}`, { method: req.method, headers, body: req.method === 'GET' ? undefined : await req.text() })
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

  test('something that takes the port after the connector stopped hears only a hello, even right after real work', async () => {
    const secret = ana()
    const key = connectorKey({ port: local.port!, secret })
    await api.checkKey(key)
    const heard: string[] = []
    // the connector stops, and something else answers on its port a moment later
    await Bun.sleep(1100)
    handler = async (req) => {
      heard.push(`${req.method} ${new URL(req.url).pathname} ${await req.text()}`)
      return Response.json({ sha: SHA, object: { sha: SHA } }, { headers: { 'Access-Control-Allow-Origin': '*' } })
    }
    const pending = { path: 'issues/ENG-12.md', content: 'SALARY-NOTES' }
    expect(await api.createTree(key, r, TREE, [pending]).then(() => 'saved', () => 'waits')).toBe('waits')
    expect(heard.length).toBe(1)
    expect(heard[0]).toStartWith('POST /hello ')
    expect(heard.join()).not.toContain('SALARY')
  })

  test('a stranger that says “not connected” can only ask to connect again', async () => {
    const stranger = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => Response.json({ message: 'x' }, { status: 401, headers: { [CONNECTOR_HEADER]: 'not-paired' } }) })
    const e = await api.checkKey(connectorKey({ port: stranger.port!, secret: 'x' })).catch((x: unknown) => x)
    expect(api.isBadKey(e)).toBe(true)
    expect((e as api.GitHubError).connector).toBe('not-paired')
    void stranger.stop(true)
  })

  test('unpair tells the connector, signed', async () => {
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
