/**
 * Where to go once this browser is connected to the GitHub CLI: back to the join link someone started from. The
 * connector opens Sprawniej in a new tab, on its own link, so the join link is kept here for a while.
 */
import { readJoinLink } from './joinLink'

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
    // only a join link, made again from what it says, so nothing else rides along
    const link = readJoinLink(to)
    if (!link || [link.repo.owner, link.repo.repo].some((p) => p === '.' || p === '..')) return null
    const q = new URLSearchParams()
    for (const k of ['ws', 'by', 'for'] as const) if (link[k]) q.set(k, link[k])
    return `/join/${link.repo.owner}/${link.repo.repo}${q.size ? `?${q}` : ''}`
  } catch {
    return null
  }
}

/** a join link kept for later isn't needed any more */
export function forgetAfterConnect(store: Storage = localStorage) {
  store.removeItem(KEY)
}

/** where to go after connecting, as a whole `#…` (the router's navigate would move the join link's details out of it) */
export function afterConnectHash(to: string | null): string {
  return `#${to ?? '/'}`
}
