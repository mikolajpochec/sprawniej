/**
 * Where the connector's link lands (`#/connect/<port>/<code>`). One button connects this browser. Chrome then asks
 * whether the page may reach this computer, so it has to come from a click, with a word of warning before it.
 */
import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'wouter'
import { ArrowRight, Copy, Loader2 } from 'lucide-react'
import { checkKey, isOffline, plainError, toPerson } from '@/github/api'
import { ConnectorNotRunning, isConnector, pair, readConnectLink, unpair } from '@/github/connector'
import { useSession } from '@/session'
import { restartTabsOf } from '@/sync/tabs'
import { afterConnectHash, takeAfterConnect } from './afterConnect'
import { connectorBlocked } from './signInWay'
import { Button } from '@/ui/button'
import { Problem, Step } from './Step'

const again = (typed: boolean) => `Run “gh sprawniej” in a terminal for a new ${typed ? 'code' : 'link'}.`

export function ConnectScreen() {
  const [, navigate] = useLocation()
  // the published app talks only to the connector's own port; a development build to any
  const [link] = useState(() => readConnectLink(location.hash, import.meta.env.DEV))
  /** the code was typed on the sign-in screen (whose button was the click this needs), not a link opened */
  const [typed] = useState(() => (history.state as { typed?: boolean } | null)?.typed === true)
  const AGAIN = again(typed)
  const { user, token, signIn } = useSession()
  const [busy, setBusy] = useState(false)
  // Safari never lets the page reach the connector; the link is still good in another browser
  const [blocked] = useState(() => connectorBlocked())
  const [copied, setCopied] = useState(false)
  const [problem, setProblem] = useState<string | undefined>(link ? undefined : `This link isn’t complete. ${again(false)}`)
  /** connected already, but GitHub didn't answer: the code is used up, so only the rest is tried again */
  const [key, setKey] = useState<string>()
  /** connected half way and then left: the connector forgets this browser again */
  const unused = useRef<string | undefined>(undefined)
  /** signed in with it: it is in use from now on */
  const used = useRef(false)
  useEffect(() => {
    unused.current = key
  }, [key])
  useEffect(() => {
    const leave = () => {
      if (unused.current && !used.current) void unpair(unused.current)
      unused.current = undefined
    }
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [])

  async function connect() {
    if (!link) return
    setBusy(true)
    setProblem(undefined)
    try {
      let k = key
      if (!k) {
        const got = await pair(link.port, link.code)
        if (got === 'gh-signed-out') return setProblem(`The GitHub CLI is signed out. Run “gh auth login” in a terminal. ${AGAIN}`)
        if (!got) return setProblem(`${typed ? 'This code doesn’t match, was used already, or is too old.' : 'This link was used already, or it’s too old.'} ${AGAIN}`)
        if (user && user.login.toLowerCase() !== got.login.toLowerCase()) {
          void unpair(got.key)
          return setProblem(`The GitHub CLI is signed in as @${got.login}, but here you’re @${user.login}. Sign out of Sprawniej first, or run “gh auth switch”. ${AGAIN}`)
        }
        k = got.key
        setKey(k)
      }
      const { user: me, hasRepoScope } = await checkKey(k)
      // the account GitHub names, not only the one the connector said
      if (me.login.toLowerCase() !== (user?.login ?? me.login).toLowerCase()) {
        void unpair(k)
        setKey(undefined)
        return setProblem(`The GitHub CLI is signed in as @${me.login}, but here you’re @${user!.login}. Sign out of Sprawniej first, or run “gh auth switch”. ${AGAIN}`)
      }
      if (!hasRepoScope) return setProblem('The GitHub CLI isn’t allowed to open private workspaces. Run “gh auth refresh --scopes repo” in a terminal, then try again.')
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
    } catch (e) {
      setProblem(
        e instanceof ConnectorNotRunning
          ? 'We couldn’t reach the connector. Run “gh sprawniej” in a terminal to start it, and check that this browser lets Sprawniej reach apps on this device (the icon next to the address).'
          : isOffline(e)
            ? 'GitHub can’t be reached right now. Try again in a moment.'
            : plainError(e),
      )
    } finally {
      setBusy(false)
    }
  }

  // a typed code connects at once, once; after a reload the button is there instead
  const started = useRef(false)
  useEffect(() => {
    if (!typed || started.current || !link || blocked) return
    started.current = true
    history.replaceState(null, '', location.hash)
    void connect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <Step
      title="Connect this browser"
      footer={
        <>
          {blocked ? (
            <Button
              size="lg"
              disabled={!link}
              onClick={() => void navigator.clipboard.writeText(location.href).then(() => setCopied(true))}
            >
              <Copy /> {copied ? 'Copied' : 'Copy this link'}
            </Button>
          ) : (
            <Button size="lg" disabled={!link || busy} onClick={() => void connect()}>
              {busy && <Loader2 className="animate-spin" />} Connect <ArrowRight />
            </Button>
          )}
          <Button
            variant="ghost"
            onClick={() => {
              // connected half way: the connector forgets this browser again
              if (key) void unpair(key)
              navigate('/', { replace: true })
            }}
          >
            Not now
          </Button>
        </>
      }
    >
      <p>Sprawniej will open and save your workspaces through the GitHub CLI on this computer, as the account it is signed in to.</p>
      {token && !isConnector(token) && <p className="mt-3">It takes the place of the GitHub key saved in this browser. If you don’t need that key anywhere else, delete it on GitHub.</p>}
      {blocked ? (
        <p className="mt-3">
          {blocked === 'safari' ? 'Safari can’t talk to the GitHub CLI.' : 'This needs a computer.'} Copy this link, open it in Chrome, Edge or Firefox on the computer
          where you ran “gh sprawniej”, and connect there.
        </p>
      ) : (
        <p className="mt-3 text-muted-foreground">
          Only press Connect right after you ran “gh sprawniej” yourself. Your browser may then ask whether Sprawniej can reach apps on this device. Choose Allow. If
          this isn’t the browser you use Sprawniej in, copy this page’s address into that one instead.
        </p>
      )}
      <Problem>{problem}</Problem>
    </Step>
  )
}
