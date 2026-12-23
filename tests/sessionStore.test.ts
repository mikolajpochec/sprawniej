import { beforeEach, describe, expect, test } from 'bun:test'
import { createStore } from 'zustand/vanilla'
import { createJSONStorage, persist } from 'zustand/middleware'
import { giveUpOnSavedSession, hasWorkspaceCopies, keptSession, SESSION_COPY_KEY, SESSION_KEY, useSessionRead } from '@/sessionStore'

/** a stand-in for localStorage that can be made to fail */
function browser() {
  const m = new Map<string, string>()
  const b = {
    m,
    failing: false,
    getItem: (k: string) => {
      if (b.failing) throw new Error('The operation is insecure.')
      return m.get(k) ?? null
    },
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  }
  return b
}

const saved = (token: string) => JSON.stringify({ state: { token, user: { login: 'ana' } }, version: 0 })

beforeEach(() => useSessionRead.setState({ unreadable: false, nothingSaved: false }))

describe('the sign-in saved in this browser', () => {
  test('is read back as it was saved', () => {
    const b = browser()
    b.m.set(SESSION_KEY, saved('k1'))
    expect(keptSession(() => b).getItem(SESSION_KEY)).toBe(saved('k1'))
    expect(useSessionRead.getState().unreadable).toBe(false)
  })

  test('read from the first copy, it makes the second one when it is missing or differs', () => {
    const b = browser()
    b.m.set(SESSION_KEY, saved('k1'))
    keptSession(() => b).getItem(SESSION_KEY)
    expect(b.m.get(SESSION_COPY_KEY)).toBe(saved('k1'))
    b.m.set(SESSION_KEY, saved('k2'))
    keptSession(() => b).getItem(SESSION_KEY)
    expect(b.m.get(SESSION_COPY_KEY)).toBe(saved('k2'))
  })

  test('is saved twice', () => {
    const b = browser()
    keptSession(() => b).setItem(SESSION_KEY, saved('k1'))
    expect(b.m.get(SESSION_KEY)).toBe(saved('k1'))
    expect(b.m.get(SESSION_COPY_KEY)).toBe(saved('k1'))
  })

  test('comes from the second copy when the first is missing, and the first is put back', () => {
    const b = browser()
    b.m.set(SESSION_COPY_KEY, saved('k1'))
    expect(keptSession(() => b).getItem(SESSION_KEY)).toBe(saved('k1'))
    expect(b.m.get(SESSION_KEY)).toBe(saved('k1'))
    expect(useSessionRead.getState().unreadable).toBe(false)
  })

  test('comes from the second copy when the first is damaged', () => {
    const b = browser()
    b.m.set(SESSION_KEY, '{"state":')
    b.m.set(SESSION_COPY_KEY, saved('k1'))
    expect(keptSession(() => b).getItem(SESSION_KEY)).toBe(saved('k1'))
    expect(useSessionRead.getState().unreadable).toBe(false)
  })

  test('nothing saved at all is simply signed out', () => {
    const b = browser()
    expect(keptSession(() => b).getItem(SESSION_KEY)).toBeNull()
    expect(useSessionRead.getState()).toEqual({ unreadable: false, nothingSaved: true })
  })

  test('signing out leaves a saved sign-in without a key, which is not the same as nothing saved', () => {
    const b = browser()
    const s = keptSession(() => b)
    expect(s.getItem(SESSION_KEY)).toBeNull()
    s.setItem(SESSION_KEY, saved(''))
    expect(s.getItem(SESSION_KEY)).toBe(saved(''))
    expect(useSessionRead.getState()).toEqual({ unreadable: false, nothingSaved: false })
  })

  test('the browser failing to hand it over is not signed out: nothing is written over it', () => {
    const b = browser()
    b.m.set(SESSION_KEY, saved('k1'))
    b.m.set(SESSION_COPY_KEY, saved('k1'))
    b.failing = true
    const s = keptSession(() => b)
    expect(() => s.getItem(SESSION_KEY)).toThrow()
    expect(useSessionRead.getState().unreadable).toBe(true)
    s.setItem(SESSION_KEY, saved(''))
    s.removeItem(SESSION_KEY)
    expect(b.m.get(SESSION_KEY)).toBe(saved('k1'))
    expect(b.m.get(SESSION_COPY_KEY)).toBe(saved('k1'))
  })

  test('reaching localStorage itself failing counts the same', () => {
    const s = keptSession(() => {
      throw new Error('SecurityError')
    })
    expect(() => s.getItem(SESSION_KEY)).toThrow()
    expect(useSessionRead.getState().unreadable).toBe(true)
  })

  test('a damaged value with no second copy is unreadable, not signed out', () => {
    const b = browser()
    b.m.set(SESSION_KEY, 'not json')
    expect(() => keptSession(() => b).getItem(SESSION_KEY)).toThrow()
    expect(useSessionRead.getState().unreadable).toBe(true)
    expect(b.m.get(SESSION_KEY)).toBe('not json')
  })

  test('a later read that works lets saving go on', () => {
    const b = browser()
    b.m.set(SESSION_KEY, saved('k1'))
    b.failing = true
    const s = keptSession(() => b)
    expect(() => s.getItem(SESSION_KEY)).toThrow()
    b.failing = false
    expect(s.getItem(SESSION_KEY)).toBe(saved('k1'))
    expect(useSessionRead.getState().unreadable).toBe(false)
    s.setItem(SESSION_KEY, saved('k2'))
    expect(b.m.get(SESSION_KEY)).toBe(saved('k2'))
  })

  test('signing in again after all writes over what could not be read', () => {
    const b = browser()
    b.m.set(SESSION_KEY, 'not json')
    const s = keptSession(() => b)
    expect(() => s.getItem(SESSION_KEY)).toThrow()
    giveUpOnSavedSession()
    expect(useSessionRead.getState().unreadable).toBe(false)
    s.setItem(SESSION_KEY, saved('k2'))
    expect(b.m.get(SESSION_KEY)).toBe(saved('k2'))
    expect(b.m.get(SESSION_COPY_KEY)).toBe(saved('k2'))
  })

  test('signing out keeps the first copy without a key and removes the second', () => {
    const b = browser()
    const s = keptSession(() => b)
    s.setItem(SESSION_KEY, saved('k1'))
    s.setItem(SESSION_KEY, saved(''))
    expect(b.m.get(SESSION_KEY)).toBe(saved(''))
    expect(b.m.has(SESSION_COPY_KEY)).toBe(false)
  })

  test('a second copy left over after signing out (an older version keeps only the first) is removed on the next read', () => {
    const b = browser()
    b.m.set(SESSION_KEY, saved(''))
    b.m.set(SESSION_COPY_KEY, saved('k1'))
    expect(keptSession(() => b).getItem(SESSION_KEY)).toBe(saved(''))
    expect(b.m.has(SESSION_COPY_KEY)).toBe(false)
  })

  test('no second copy is made while signed out', () => {
    const b = browser()
    b.m.set(SESSION_KEY, saved(''))
    keptSession(() => b).getItem(SESSION_KEY)
    expect(b.m.has(SESSION_COPY_KEY)).toBe(false)
  })

  test('removing takes out both copies', () => {
    const b = browser()
    const s = keptSession(() => b)
    s.setItem(SESSION_KEY, saved('k1'))
    s.removeItem(SESSION_KEY)
    expect(b.m.size).toBe(0)
  })

  test('in the session store, a failed read leaves the saved sign-in alone through later changes', async () => {
    const b = browser()
    b.m.set(SESSION_KEY, saved('k1'))
    b.m.set(SESSION_COPY_KEY, saved('k1'))
    b.failing = true
    const store = createStore<{ token: string; toured: boolean }>()(
      persist(() => ({ token: '', toured: false }), { name: SESSION_KEY, storage: createJSONStorage(() => keptSession(() => b)) }),
    )
    await Promise.resolve()
    expect(store.getState().token).toBe('')
    expect(useSessionRead.getState().unreadable).toBe(true)
    store.setState({ toured: true })
    expect(b.m.get(SESSION_KEY)).toBe(saved('k1'))
    // read again once the browser hands it over
    b.failing = false
    await store.persist.rehydrate()
    expect(store.getState().token).toBe('k1')
    expect(useSessionRead.getState().unreadable).toBe(false)
  })
})

describe('workspace copies left in this browser', () => {
  test('are told apart from other databases by name', () => {
    expect(hasWorkspaceCopies([{ name: 'sprawniej:acme/workspace-sprawniej-w' }])).toBe(true)
    expect(hasWorkspaceCopies([{ name: 'something-else' }, {}])).toBe(false)
    expect(hasWorkspaceCopies([])).toBe(false)
  })
})
