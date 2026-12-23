/**
 * Where the sign-in is kept in this browser (localStorage), read with care. A browser can fail to hand it over (an
 * error, or a value it can't give back), for example just after the computer starts. That must never read as "signed
 * out": the app would show the welcome screen and the next change would save an empty sign-in over the real one.
 * So it is kept twice while signed in (the second copy goes away on signing out), and while it can't be read nothing
 * is written over it.
 */
import { create } from 'zustand'
import type { StateStorage } from 'zustand/middleware'

export const SESSION_KEY = 'sprawniej-session'
/** the same, a second time, in case one of them goes missing */
export const SESSION_COPY_KEY = `${SESSION_KEY}-copy`
const copyOf = (name: string) => `${name}-copy`

/** a saved sign-in that holds a key (signing out leaves one without) */
function hasKey(text: string): boolean {
  try {
    return !!(JSON.parse(text) as { state?: { token?: unknown } }).state?.token
  } catch {
    return false
  }
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/**
 * How the last read of the saved sign-in went. `unreadable`: it couldn't be read, and nothing is saved over it.
 * `nothingSaved`: there was none at all, not even one without a key (signing out leaves that).
 */
export const useSessionRead = create<{ unreadable: boolean; nothingSaved: boolean }>(() => ({ unreadable: false, nothingSaved: false }))

/** the storage for the session store: `store` is called each time, as reaching localStorage itself can fail */
export function keptSession(store: () => Store): StateStorage {
  /** what is saved under `key`: the text, null when nothing is, 'bad' when it can't be read or isn't whole */
  const look = (key: string): string | null | 'bad' => {
    try {
      const v = store().getItem(key)
      if (v === null) return null
      JSON.parse(v)
      return v
    } catch {
      return 'bad'
    }
  }
  /** the second copy follows the first while it holds a key, and goes away once it doesn't (signed out) */
  const follow = (name: string, first: string) => {
    try {
      const copy = store().getItem(copyOf(name))
      if (!hasKey(first)) {
        if (copy !== null) store().removeItem(copyOf(name))
      } else if (copy !== first) store().setItem(copyOf(name), first)
    } catch {
      /* the first one is there */
    }
  }
  const said = (unreadable: boolean, nothingSaved = false) => {
    const now = useSessionRead.getState()
    if (now.unreadable !== unreadable || now.nothingSaved !== nothingSaved) useSessionRead.setState({ unreadable, nothingSaved })
  }
  return {
    getItem(name) {
      const first = look(name)
      if (first !== null && first !== 'bad') {
        said(false)
        // saved before there was a second copy, or by an older version that keeps only the first
        follow(name, first)
        return first
      }
      const second = look(copyOf(name))
      if (second !== null && second !== 'bad') {
        said(false)
        try {
          store().setItem(name, second)
        } catch {
          /* read from the copy next time too */
        }
        return second
      }
      if (first === null && second === null) return (said(false, true), null)
      said(true)
      throw new Error('The sign-in saved in this browser couldn’t be read.')
    },
    setItem(name, value) {
      if (useSessionRead.getState().unreadable) return
      store().setItem(name, value)
      follow(name, value)
    },
    removeItem(name) {
      if (useSessionRead.getState().unreadable) return
      for (const key of [name, copyOf(name)])
        try {
          store().removeItem(key)
        } catch {
          /* gone or out of reach */
        }
    },
  }
}

/** sign in again after all, writing over what couldn't be read */
export function giveUpOnSavedSession() {
  useSessionRead.setState({ unreadable: false, nothingSaved: false })
}

/** this browser holds workspace copies (signing out removes them), from the names of its IndexedDB databases */
export function hasWorkspaceCopies(dbs: { name?: string }[]): boolean {
  return dbs.some((d) => d.name?.startsWith('sprawniej:'))
}
