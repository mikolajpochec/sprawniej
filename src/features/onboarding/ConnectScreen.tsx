/**
 * Where the connector's link lands (`#/connect/<port>/<code>`). One button connects this browser. Chrome then asks
 * whether the page may reach this computer, so it has to come from a click, with a word of warning before it.
 * A typed code never comes here: it connects on the sign-in screen (ConnectorHelp).
 */
import { useState } from 'react'
import { useLocation } from 'wouter'
import { ArrowRight, Copy, Loader2 } from 'lucide-react'
import { isConnector, readConnectLink } from '@/github/connector'
import { useSession } from '@/session'
import { connectorBlocked } from './signInWay'
import { useConnect } from './useConnect'
import { Button } from '@/ui/button'
import { Problem, Step } from './Step'

const AGAIN = 'Run “gh sprawniej” in a terminal for a new link.'

export function ConnectScreen() {
  const [, navigate] = useLocation()
  // the published app talks only to the connector's own port; a development build to any
  const [link] = useState(() => readConnectLink(location.hash, import.meta.env.DEV))
  const { token } = useSession()
  const { connect, busy, problem, drop } = useConnect({ wrong: `This link was used already, or it’s too old. ${AGAIN}`, again: AGAIN })
  // Safari never lets the page reach the connector; the link is still good in another browser
  const [blocked] = useState(() => connectorBlocked())
  const [copied, setCopied] = useState(false)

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
            <Button size="lg" disabled={!link || busy} onClick={() => link && void connect(link.port, link.code)}>
              {busy && <Loader2 className="animate-spin" />} Connect <ArrowRight />
            </Button>
          )}
          <Button
            variant="ghost"
            onClick={() => {
              // connected half way: the connector forgets this browser again
              drop()
              navigate('/', { replace: true })
            }}
          >
            Not now
          </Button>
        </>
      }
    >
      <p>Sprawniej will save your work through the GitHub CLI on this computer.</p>
      {token && !isConnector(token) && <p className="mt-3">It takes the place of the GitHub key saved in this browser. If you don’t need that key anywhere else, delete it on GitHub.</p>}
      {blocked ? (
        <p className="mt-3">
          {blocked === 'safari' ? 'Safari can’t talk to the GitHub CLI.' : 'This needs a computer.'} Copy this link, open it in Chrome, Edge or Firefox on the computer
          where you ran “gh sprawniej”, and connect there.
        </p>
      ) : (
        <p className="mt-3 text-muted-foreground">
          Press Connect only if you just ran “gh sprawniej” yourself. If your browser asks whether Sprawniej can reach apps on this device, choose Allow.
        </p>
      )}
      <Problem>{link ? problem : `This link isn’t complete. ${AGAIN}`}</Problem>
    </Step>
  )
}
