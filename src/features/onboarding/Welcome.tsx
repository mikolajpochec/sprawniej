/** First screen for someone who opens Sprawniej without a join link. Signing in goes through the GitHub CLI; a key is the fallback. */
import { useState } from 'react'
import { useSession } from '@/session'
import { Button } from '@/ui/button'
import { ConnectorHelp } from './ConnectorHelp'
import { KeyStep } from './KeyStep'
import { KeyInstead, WhyKey } from './SignInWays'
import { connectorBlocked } from './signInWay'
import { Step } from './Step'

export function Welcome() {
  const signIn = useSession((s) => s.signIn)
  const [blocked] = useState(() => connectorBlocked())
  const [stage, setStage] = useState<'hello' | 'key' | 'connector'>('hello')
  if (stage === 'connector') {
    return (
      <Step title="Sign in with GitHub" wide footer={<Button variant="ghost" onClick={() => setStage('hello')}>Back</Button>}>
        <ConnectorHelp />
        <KeyInstead onPick={() => setStage('key')} />
      </Step>
    )
  }
  if (stage === 'key') {
    return (
      <Step
        title="Sign in with a GitHub key"
        wide
        footer={
          <>
            {!blocked && <Button variant="outline" onClick={() => setStage('connector')}>Use the GitHub CLI instead</Button>}
            <Button variant="ghost" onClick={() => setStage('hello')}>
              Back
            </Button>
          </>
        }
      >
        <WhyKey blocked={blocked} />
        <KeyStep onDone={signIn} />
      </Step>
    )
  }
  return (
    <Step
      title="Welcome to Sprawniej"
      footer={
        <Button size="lg" onClick={() => setStage(blocked ? 'key' : 'connector')}>
          Sign in with GitHub
        </Button>
      }
    >
      <p>Plan and track your team's work: issues, projects and views, on a list or a board. Everything is kept on GitHub, in a place your team owns.</p>
      <p className="mt-3 text-muted-foreground">
        <b className="text-foreground">Got a join link from a teammate?</b> Open that link instead; it takes you straight to your team.
      </p>
    </Step>
  )
}
