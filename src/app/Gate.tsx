/**
 * What to show before the app itself: the join wizard, sign-in, choosing a workspace, downloading it, or setting
 * it up. Once a workspace is open, the app (children) takes over.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'wouter'
import { Loader2, RefreshCw } from 'lucide-react'
import { GitHubError, isOffline, listPeople, plainError, repoKey } from '@/github/api'
import { ConnectorNotRunning, isConnector, unpair } from '@/github/connector'
import { introduceMe, tidyArchive, tidyInbox } from '@/data/actions'
import { setCollaborators } from '@/data/project'
import { useData } from '@/data/store'
import { ConnectScreen } from '@/features/onboarding/ConnectScreen'
import { JoinWizard } from '@/features/onboarding/JoinWizard'
import { ConnectorHelp } from '@/features/onboarding/ConnectorHelp'
import { KeyStep } from '@/features/onboarding/KeyStep'
import { connectorBlocked } from '@/features/onboarding/signInWay'
import { PickWorkspace } from '@/features/onboarding/PickWorkspace'
import { SetupWorkspace } from '@/features/onboarding/SetupWorkspace'
import { Problem, Step } from '@/features/onboarding/Step'
import { Welcome } from '@/features/onboarding/Welcome'
import { setWorkspace, useSync, workspace, Workspace } from '@/sync/engine'
import { useSession } from '@/session'
import { giveUpOnSavedSession, hasWorkspaceCopies, useSessionRead } from '@/sessionStore'
import { Button } from '@/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/ui/dialog'

type Load = { state: 'loading' } | { state: 'ready' } | { state: 'failed'; message: string; noAccess?: boolean; retry?: boolean }

function OpenWorkspace({ children }: { children: ReactNode }) {
  const repo = useSession((s) => s.workspace)
  const user = useSession((s) => s.user)
  // a fresh component per workspace and person, so nothing from the last one lingers
  return (
    <Loader key={`${repo ? repoKey(repo) : ''}:${user?.login ?? ''}`}>{children}</Loader>
  )
}

function Loader({ children }: { children: ReactNode }) {
  const { token, user, workspace: repo, close } = useSession()
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  /** "Try again" after the connector was started */
  const [attempt, setAttempt] = useState(0)
  const progress = useSync((s) => s.progress)
  const hasWorkspaceFile = useData((s) => !!s.workspace)
  useEffect(() => {
    if (!repo || !user) return
    let stop = false
    const giveUp = new AbortController()
    Workspace.open(repo, token, user, giveUp.signal).then(
      (ws) => {
        if (stop) return ws.close()
        setWorkspace(ws)
        setLoad({ state: 'ready' })
        listPeople(token, repo).then(
          (list) => setCollaborators(list.map((c) => ({ login: c.login, githubId: c.id, name: c.login, avatarUrl: c.avatar_url }))),
          () => {},
        )
      },
      (e: unknown) => {
        if (stop) return
        if (e instanceof GitHubError && e.status === 404) setLoad({ state: 'failed', noAccess: true, message: `You don't have access to ${repoKey(repo)}, or it doesn't exist.` })
        else if (e instanceof ConnectorNotRunning) setLoad({ state: 'failed', message: plainError(e), retry: true })
        else if (isOffline(e)) setLoad({ state: 'failed', message: 'You seem to be offline, and this workspace hasn’t been opened on this device before.' })
        else setLoad({ state: 'failed', message: plainError(e) })
      },
    )
    return () => {
      stop = true
      giveUp.abort()
      setWorkspace(null)
    }
  }, [repo, token, user, attempt])

  // keep your people/ file in step with your GitHub profile, and old inbox notes from piling up
  useEffect(() => {
    if (load.state !== 'ready' || !hasWorkspaceFile || !user) return
    introduceMe(user)
    tidyInbox()
  }, [load.state, hasWorkspaceFile, user])

  // once a day, after the first sync: archive issues finished long ago (actions.tidyArchive)
  useEffect(() => {
    if (load.state !== 'ready' || !hasWorkspaceFile || !repo) return
    const key = `sprawniej:archived:${repoKey(repo)}`
    const run = () => {
      const last = Number(localStorage.getItem(key) ?? 0)
      if (Date.now() - last < 20 * 3_600_000) return true
      localStorage.setItem(key, String(Date.now()))
      void tidyArchive()
      return true
    }
    // only once teammates' latest changes are in, so nothing is archived from an old copy
    const ready = (s: { state: string; synced?: boolean }) => s.state === 'saved' && !!s.synced
    if (ready(useSync.getState()) && run()) return
    const stop = useSync.subscribe((s) => ready(s) && run() && stop())
    return stop
  }, [load.state, hasWorkspaceFile, repo])

  if (load.state === 'loading') {
    return (
      <Step title="Opening your workspace…">
        <p className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> {progress ?? 'Just a moment.'}
        </p>
      </Step>
    )
  }
  if (load.state === 'failed') {
    return (
      <Step
        title="We couldn't open this workspace"
        footer={
          <>
            {load.retry && (
              <Button
                onClick={() => {
                  setLoad({ state: 'loading' })
                  setAttempt((a) => a + 1)
                }}
              >
                <RefreshCw /> Try again
              </Button>
            )}
            <Button variant={load.retry ? 'ghost' : 'default'} onClick={close}>
              Choose another workspace
            </Button>
          </>
        }
      >
        <Problem>{load.message}</Problem>
        {load.noAccess && <p className="mt-4 text-muted-foreground">If someone invited you, open the join link they sent you.</p>}
      </Step>
    )
  }
  if (!hasWorkspaceFile) return <SetupWorkspace hasOtherFiles={(workspace()?.paths().length ?? 0) > 0} />
  return (
    <>
      {children}
      <BadKeyDialog />
    </>
  )
}

/** the key was revoked or expired: ask for a new one without leaving the page (nothing unsaved is lost) */
function BadKeyDialog() {
  const bad = useSync((s) => s.state === 'bad-key')
  const why = useSync((s) => s.detail)
  const { signIn, token } = useSession()
  /** they'd rather make a key now than use the GitHub CLI */
  const [useKey, setUseKey] = useState(false)
  const [blocked] = useState(() => connectorBlocked())
  if (isConnector(token) && !useKey)
    return (
      <Dialog open={bad}>
        <DialogContent showCloseButton={false}>
          <DialogTitle>Connect to GitHub again</DialogTitle>
          <DialogDescription>{why} Your changes are safe on this device and will be saved once you do.</DialogDescription>
          <div className="flex gap-3">
            <Button
              onClick={() => {
                // connected again in another tab: take that connection
                void Promise.resolve(useSession.persist.rehydrate()).then(() => {
                  if (useSession.getState().token !== token) location.reload()
                  else void workspace()?.syncNow()
                })
              }}
            >
              <RefreshCw /> Try again
            </Button>
            <Button variant="ghost" onClick={() => setUseKey(true)}>
              Use a GitHub key instead
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    )
  // a key that stopped working: the GitHub CLI first, so there's no key to renew again
  if (!isConnector(token) && !useKey && !blocked)
    return (
      <Dialog open={bad}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl" showCloseButton={false}>
          <DialogTitle>Your GitHub key stopped working</DialogTitle>
          <DialogDescription>
            Keys expire after a while. Sign in through the GitHub CLI instead, and there’s no key to renew. Your changes are safe on this device and will be saved once you do.
          </DialogDescription>
          <ConnectorHelp />
          <Button variant="ghost" className="w-fit" onClick={() => setUseKey(true)}>
            Make a new key instead
          </Button>
        </DialogContent>
      </Dialog>
    )
  return (
    <Dialog open={bad}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl" showCloseButton={false}>
        {isConnector(token) ? (
          <>
            <DialogTitle>Sign in with a GitHub key</DialogTitle>
            <DialogDescription>Make a key and paste it below. Your changes are safe on this device and will be saved once you do.</DialogDescription>
          </>
        ) : (
          <>
            <DialogTitle>Your GitHub key stopped working</DialogTitle>
            <DialogDescription>Keys expire after a while. Make a new one and paste it below. Your changes are safe on this device and will be saved once you do.</DialogDescription>
          </>
        )}
        <KeyStep
          intro={<></>}
          onDone={async (t, me) => {
            const old = token
            signIn(t, me)
            if (old && old !== t) await unpair(old) // a connection to the connector ends too
            workspace()?.restartOtherTabs() // they pick up the new key too
            location.reload()
          }}
        />
        {useKey && !blocked && (
          <Button variant="ghost" className="w-fit" onClick={() => setUseKey(false)}>
            Back to the GitHub CLI
          </Button>
        )}
      </DialogContent>
    </Dialog>
  )
}

/**
 * No sign-in saved at all (signing out leaves one without a key), yet workspace copies are here (signing out removes
 * them): the browser lost the sign-in, or didn't hand it over. 'checking' while the copies are looked for.
 */
function useLostSignIn(nothingSaved: boolean): boolean | 'checking' {
  /** whether workspace copies are here; null until looked */
  const [copies, setCopies] = useState<boolean | null>(null)
  useEffect(() => {
    if (!nothingSaved || copies !== null) return
    let stop = false
    Promise.resolve(indexedDB.databases?.() ?? [])
      .then(hasWorkspaceCopies, () => false)
      .then((found) => !stop && setCopies(found))
    return () => {
      stop = true
    }
  }, [nothingSaved, copies])
  return nothingSaved ? (copies ?? 'checking') : false
}

/** the sign-in saved in this browser couldn't be read: try again rather than start over, which would save over it */
function SignInUnreadable() {
  return (
    <Step
      title="We couldn’t read your sign-in"
      footer={
        <>
          <Button onClick={() => location.reload()}>
            <RefreshCw /> Try again
          </Button>
          <Button variant="ghost" onClick={giveUpOnSavedSession}>
            Sign in again
          </Button>
        </>
      }
    >
      <p className="text-muted-foreground">
        This browser didn’t give Sprawniej the sign-in it saved. This can happen just after the computer starts. Nothing is lost, so try again in a moment.
      </p>
    </Step>
  )
}

export function Gate({ children }: { children: ReactNode }) {
  const [loc] = useLocation()
  const { token, user, workspace: repo } = useSession()
  const unreadable = useSessionRead((s) => s.unreadable)
  const lost = useLostSignIn(useSessionRead((s) => s.nothingSaved) && !token)
  if (loc.startsWith('/join/')) return <JoinWizard />
  // a new link in the same tab (the connector opened another) starts the screen over
  if (loc.startsWith('/connect/')) return <ConnectScreen key={loc} />
  if (unreadable || lost === true) return <SignInUnreadable />
  if (!token || !user) return lost === 'checking' ? null : <Welcome />
  if (!repo) return <PickWorkspace />
  return <OpenWorkspace>{children}</OpenWorkspace>
}
