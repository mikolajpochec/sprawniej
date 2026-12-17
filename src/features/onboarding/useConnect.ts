/**
 * Connecting this browser to the connector with a code from `gh sprawniej`: the link's (on the connect screen) or the
 * short one typed on the sign-in screen. Both need a click first, as Chrome then asks whether the page may reach this
 * computer.
 */
import { useEffect, useRef, useState } from 'react'
import { checkKey, isOffline, plainError, toPerson } from '@/github/api'
import { ConnectorNotRunning, isConnector, pair, unpair } from '@/github/connector'
import { useSession } from '@/session'
import { restartTabsOf } from '@/sync/tabs'
import { afterConnectHash, takeAfterConnect } from './afterConnect'

/** what went wrong with a code, in the words of the screen it was used on */
export interface ConnectWords {
  /** the code doesn't match, was used or is too old */
  wrong: string
  /** how to get a new one, after other problems */
  again: string
}

export function useConnect(words: ConnectWords) {
  const { user, token, signIn } = useSession()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  /** connected already, but GitHub didn't answer: the code is used up, so only the rest is tried again */
  const half = useRef<{ code: string; key: string } | undefined>(undefined)
  /** signed in with it: it is in use from now on */
  const used = useRef(false)
  useEffect(() => {
    // connected half way and then left: the connector forgets this browser again
    const leave = () => {
      if (half.current && !used.current) void unpair(half.current.key)
      half.current = undefined
    }
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [])

  /** forget a half-made connection (the person goes back, or tries another code) */
  function drop() {
    if (half.current) void unpair(half.current.key)
    half.current = undefined
  }

  /** true once signed in; otherwise `problem` says why not */
  async function connect(port: number, code: string): Promise<boolean> {
    const { wrong, again } = words
    setBusy(true)
    setProblem(undefined)
    try {
      if (half.current && half.current.code !== code) drop()
      let k = half.current?.key
      if (!k) {
        const got = await pair(port, code)
        if (got === 'gh-signed-out') return (setProblem(`The GitHub CLI is signed out. Run “gh auth login” in a terminal. ${again}`), false)
        if (!got) return (setProblem(wrong), false)
        if (user && user.login.toLowerCase() !== got.login.toLowerCase()) {
          void unpair(got.key)
          return (setProblem(`The GitHub CLI is signed in as @${got.login}, but here you’re @${user.login}. Sign out of Sprawniej first, or run “gh auth switch”. ${again}`), false)
        }
        k = got.key
        half.current = { code, key: k }
      }
      const { user: me, hasRepoScope } = await checkKey(k)
      // the account GitHub names, not only the one the connector said
      if (me.login.toLowerCase() !== (user?.login ?? me.login).toLowerCase()) {
        drop()
        return (setProblem(`The GitHub CLI is signed in as @${me.login}, but here you’re @${user!.login}. Sign out of Sprawniej first, or run “gh auth switch”. ${again}`), false)
      }
      if (!hasRepoScope) return (setProblem('The GitHub CLI isn’t allowed to open private workspaces. Run “gh auth refresh --scopes repo” in a terminal, then try again.'), false)
      if (isConnector(token) && token !== k) void unpair(token) // this browser's earlier connection ends
      used.current = true
      // what other tabs saved meanwhile (the workspaces they opened), so their tabs are told to start over too
      await useSession.persist.rehydrate()
      signIn(k, toPerson(me))
      // tabs left open, also of an older version, start over with the new connection instead of saving the old one back
      restartTabsOf(useSession.getState().recent)
      // back to the join link this started from, if it did, with everything after # (the router's navigate would move
      // the join link's details out of it); the join screen then goes on by itself
      history.replaceState({ connected: true }, '', afterConnectHash(takeAfterConnect()))
      dispatchEvent(new HashChangeEvent('hashchange'))
      return true
    } catch (e) {
      setProblem(
        e instanceof ConnectorNotRunning
          ? 'We couldn’t reach the connector. Run “gh sprawniej” in a terminal to start it, and check that this browser lets Sprawniej reach apps on this device (the icon next to the address).'
          : isOffline(e)
            ? 'GitHub can’t be reached right now. Try again in a moment.'
            : plainError(e),
      )
      return false
    } finally {
      setBusy(false)
    }
  }

  return { connect, busy, problem, setProblem, drop }
}
