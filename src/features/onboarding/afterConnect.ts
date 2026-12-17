/**
 * Where to go once this browser is connected to the GitHub CLI: back to the join link someone started from. The
 * connector opens Sprawniej in a new tab, on its own link, so the join link is kept here for a while.
 */
const KEY = 'sprawniej-after-connect'
/** time enough to install the connector and start it */
const LASTS = 30 * 60_000

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>

export function rememberAfterConnect(to: string, store: Storage = localStorage, now = Date.now()) {
  store.setItem(KEY, JSON.stringify({ to, until: now + LASTS }))
}

/** the join link to go back to, once; null when there is none, it's too old, or it isn't a join link */
export function takeAfterConnect(store: Storage = localStorage, now = Date.now()): string | null {
  const raw = store.getItem(KEY)
  store.removeItem(KEY)
  try {
    const { to, until } = JSON.parse(raw ?? 'null') as { to?: unknown; until?: unknown }
    if (typeof to !== 'string' || typeof until !== 'number' || now > until) return null
    // only a path of this app, only a join link
    return /^\/join\/[\w.-]+(?:\/[\w.~%-]*)*(?:\?[\w=&.%~-]*)?$/.test(to) && !to.split('/').includes('..') ? to : null
  } catch {
    return null
  }
}
