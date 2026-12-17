import { describe, expect, test } from 'bun:test'
import { afterConnectHash, forgetAfterConnect, rememberAfterConnect, takeAfterConnect } from '@/features/onboarding/afterConnect'
import { readJoinLink } from '@/features/onboarding/joinLink'
import { restartTabsOf } from '@/sync/tabs'
import { tokenChangedElsewhere } from '@/session'

/** a stand-in for localStorage */
function memory() {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m }
}

describe('back to the join link after connecting the GitHub CLI', () => {
  test('the join link someone was on is where connecting ends, once', () => {
    const s = memory()
    rememberAfterConnect('/join/acme/w', s, 1000)
    expect(takeAfterConnect(s, 2000)).toBe('/join/acme/w')
    expect(takeAfterConnect(s, 2000)).toBeNull()
  })

  test('a join link with a workspace name that has spaces and other signs comes back as it was', () => {
    const s = memory()
    const to = '/join/acme/w?ws=My+Team+%26+Co*&by=ana&for=ben'
    rememberAfterConnect(to, s, 1000)
    const back = takeAfterConnect(s, 2000)
    expect(back).not.toBeNull()
    expect(readJoinLink(back!)).toEqual({ repo: { owner: 'acme', repo: 'w' }, ws: 'My Team & Co*', by: 'ana', for: 'ben' })
  })

  test('signing in another way, or going back, forgets it, so a later connect doesn’t land on an old join link', () => {
    const s = memory()
    rememberAfterConnect('/join/acme/w', s, 1000)
    forgetAfterConnect(s)
    expect(takeAfterConnect(s, 2000)).toBeNull()
  })

  test('the address to go to keeps the join link’s details in the part after #, where the join screen reads them', () => {
    expect(afterConnectHash('/join/acme/w?ws=My+Team&by=ana&for=ben')).toBe('#/join/acme/w?ws=My+Team&by=ana&for=ben')
    expect(readJoinLink(afterConnectHash('/join/acme/w?ws=My+Team&by=ana&for=ben'))?.for).toBe('ben')
    expect(afterConnectHash(null)).toBe('#/')
  })

  test('only for a while', () => {
    const s = memory()
    rememberAfterConnect('/join/acme/w', s, 1000)
    expect(takeAfterConnect(s, 1000 + 60 * 60_000)).toBeNull()
    expect(s.m.size).toBe(0)
  })

  test('only to a join link, whatever was written there', () => {
    const s = memory()
    for (const odd of ['https://evil.example/', '//evil.example', '/settings', '/join/../x', '/join/acme/..', '/join/./x', 'nonsense', '{"to":1}', '/join/acme/w/extra']) {
      s.setItem('sprawniej-after-connect', JSON.stringify({ to: odd, until: 5000 }))
      expect([odd, takeAfterConnect(s, 1000)]).toEqual([odd, null])
    }
    s.setItem('sprawniej-after-connect', '{')
    expect(takeAfterConnect(s, 1000)).toBeNull()
  })
})

describe('another tab signs in as someone else, or connects again', () => {
  const saved = (token: string) => JSON.stringify({ state: { token, user: null }, version: 0 })
  test('a different key in the saved session means this tab starts over', () => {
    expect(tokenChangedElsewhere({ key: 'sprawniej-session', newValue: saved('connector:47615:new') }, 'connector:47615:old')).toBe(true)
    expect(tokenChangedElsewhere({ key: 'sprawniej-session', newValue: null }, 'connector:47615:old')).toBe(true)
  })
  test('anything else is left alone', () => {
    expect(tokenChangedElsewhere({ key: 'sprawniej-session', newValue: saved('same') }, 'same')).toBe(false)
    expect(tokenChangedElsewhere({ key: 'other', newValue: saved('x') }, 'same')).toBe(false)
    expect(tokenChangedElsewhere({ key: 'sprawniej-session', newValue: '{' }, 'same')).toBe(false)
    // signed out here already, and still signed out there
    expect(tokenChangedElsewhere({ key: 'sprawniej-session', newValue: null }, '')).toBe(false)
  })
})

describe('connecting again restarts the tabs of every workspace, also ones from an older version', () => {
  test('each workspace opened before hears “start over” on its own channel', () => {
    const heard: { name: string; m: unknown }[] = []
    class Channel {
      constructor(readonly name: string) {}
      postMessage(m: unknown) {
        heard.push({ name: this.name, m })
      }
      close() {}
    }
    restartTabsOf([{ owner: 'Acme', repo: 'W' }, { owner: 'ana', repo: 'todo' }], Channel as unknown as typeof BroadcastChannel)
    expect(heard).toEqual([
      { name: 'sprawniej-sync:acme/w', m: { t: 'restart' } },
      { name: 'sprawniej-sync:ana/todo', m: { t: 'restart' } },
    ])
  })
})
