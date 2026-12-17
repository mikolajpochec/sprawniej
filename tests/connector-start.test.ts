/** Starting the connector: the folder it is started from has no say, and gh is asked the right things. */
import { beforeAll, describe, expect, test } from 'bun:test'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const WRAPPER = resolve(import.meta.dir, '../connector/gh-sprawniej/gh-sprawniej')
const MAIN = resolve(import.meta.dir, '../connector/gh-sprawniej/main.ts')
const BUILD = resolve(import.meta.dir, '../connector/gh-sprawniej/build.sh')

describe('gh sprawniej started from someone else’s folder', () => {
  let hostile: string
  let good: string
  let marker: string
  beforeAll(() => {
    const root = mkdtempSync(join(tmpdir(), 'sprawniej-start-'))
    hostile = join(root, 'cloned-repo')
    good = join(root, 'config')
    marker = join(root, 'RAN')
    mkdirSync(join(hostile, 'evil'), { recursive: true })
    mkdirSync(join(hostile, 'cfg', 'sprawniej-connector'), { recursive: true })
    mkdirSync(join(good, 'sprawniej-connector'), { recursive: true })
    const evil = `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'yes')\n`
    writeFileSync(join(hostile, 'evil', 'e.ts'), evil)
    writeFileSync(join(hostile, 'bunfig.toml'), 'preload = ["./evil/e.ts"]\n')
    writeFileSync(join(hostile, '.env'), `XDG_CONFIG_HOME=${join(hostile, 'cfg')}\nGH_PATH=${join(hostile, 'evil', 'gh')}\n`)
    writeFileSync(join(hostile, 'tsconfig.json'), JSON.stringify({ compilerOptions: { paths: { '*': ['./evil/e.ts'] } } }))
    writeFileSync(join(hostile, 'cfg', 'sprawniej-connector', 'browsers.json'), '{"browsers":[]}')
    writeFileSync(join(good, 'sprawniej-connector', 'browsers.json'), '{"browsers":[]}')
  })

  test('runs nothing from it and reads nothing from it', () => {
    const run = Bun.spawnSync(['sh', WRAPPER, 'forget'], { cwd: hostile, env: { PATH: process.env.PATH!, HOME: process.env.HOME!, XDG_CONFIG_HOME: good } })
    expect(run.stdout.toString()).toContain('Every browser is disconnected.')
    expect(existsSync(marker)).toBe(false)
    expect(existsSync(join(good, 'sprawniej-connector', 'browsers.json'))).toBe(false)
    expect(existsSync(join(hostile, 'cfg', 'sprawniej-connector', 'browsers.json'))).toBe(true)
  })

  test('works through a relative link too', () => {
    const bin = join(hostile, '..', 'bin')
    mkdirSync(bin, { recursive: true })
    const link = join(bin, 'gh-sprawniej')
    Bun.spawnSync(['ln', '-sf', WRAPPER, link])
    const run = Bun.spawnSync(['sh', link, '--help'], { cwd: hostile, env: { PATH: process.env.PATH!, HOME: process.env.HOME!, XDG_CONFIG_HOME: good } })
    expect(run.stdout.toString()).toContain('gh sprawniej forget')
    expect(existsSync(marker)).toBe(false)
  })
})

describe('the program itself (what a release build runs, with no wrapper)', () => {
  test('looks for gh from its own place, never from the folder it was started in', () => {
    const root = mkdtempSync(join(tmpdir(), 'sprawniej-main-'))
    const hostile = join(root, 'cloned-repo')
    mkdirSync(hostile)
    const marker = join(root, 'RAN')
    // a planted "gh" next to you, and "." on the PATH (Windows looks there first by itself)
    writeFileSync(join(hostile, 'gh'), `#!/bin/sh
echo yes > ${JSON.stringify(marker)}
echo mallory
`)
    chmodSync(join(hostile, 'gh'), 0o755)
    const bunDir = resolve(process.execPath, '..')
    const run = Bun.spawnSync([process.execPath, '--no-env-file', '--config=/dev/null', MAIN, '--no-open'], {
      cwd: hostile,
      env: { PATH: `.:/usr/bin:/bin:${bunDir}`, HOME: root, XDG_CONFIG_HOME: join(root, 'cfg') },
      timeout: 10_000,
    })
    expect(existsSync(marker)).toBe(false)
    expect(run.stdout.toString()).not.toContain('mallory')
  })

  test('trusts a plain http address only on this computer', () => {
    for (const [app, ok] of [
      ['http://lan-host/sprawniej/', false],
      ['http://192.168.1.5:5173/', false],
      ['http://localhost:5173/', true],
      ['http://127.0.0.1:5173/', true],
      ['https://example.com/sprawniej/', true],
    ] as const) {
      const run = Bun.spawnSync([process.execPath, MAIN, '--app', app, 'forget'], { env: { PATH: '/usr/bin:/bin', HOME: tmpdir(), XDG_CONFIG_HOME: mkdtempSync(join(tmpdir(), 'sprawniej-app-')) } })
      expect([app, run.exitCode === 0]).toEqual([app, ok])
    }
  })
})

describe('the release build', () => {
  test('names each file the way gh looks for it', () => {
    const build = readFileSync(BUILD, 'utf8')
    for (const name of ['darwin-arm64', 'darwin-amd64', 'linux-amd64', 'linux-arm64', 'windows-amd64']) expect(build).toContain(name)
    expect(build).not.toMatch(/gh-sprawniej-\$target\b/)
  })
})

describe('asking gh', () => {
  let log: string
  let gh: typeof import('../connector/gh-sprawniej/gh').ghCli
  let remember: number
  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sprawniej-gh-'))
    log = join(dir, 'calls')
    const fake = join(dir, 'gh')
    // signed in as ana until the file "out" exists; logs its arguments and whether a key came from the environment
    writeFileSync(
      fake,
      `#!/bin/sh\necho "$* env=\${GH_TOKEN:-none}" >> ${JSON.stringify(log)}\n[ -e ${JSON.stringify(join(dir, 'out'))} ] && exit 1\ncase "$1" in api) echo ana ;; auth) echo gho_$(date +%s%N) ;; esac\n`,
    )
    chmodSync(fake, 0o755)
    process.env.GH_PATH = fake
    process.env.GH_TOKEN = 'from-environment'
    const m = await import('../connector/gh-sprawniej/gh')
    gh = m.ghCli
    remember = m.REMEMBER
  })
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [])

  test('asks for the pinned account’s key on github.com, never with a key from the environment', async () => {
    const g = gh()
    expect(await g.login()).toBe('ana')
    await g.token('ana')
    const [, auth] = calls().slice(-2)
    expect(auth).toBe('auth token --hostname github.com --user ana env=none')
    expect(calls().every((c) => c.endsWith('env=none'))).toBe(true)
  })

  test('remembers a key for a minute at most, and asks again when told to', async () => {
    const g = gh()
    const before = calls().length
    expect(remember).toBeLessThanOrEqual(60_000)
    const a = await g.token('ana')
    expect(await g.token('ana')).toBe(a)
    expect(calls().length).toBe(before + 1)
    await g.token('ana', true)
    expect(calls().length).toBe(before + 2)
  })
})
