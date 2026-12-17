/** How to sign in through the GitHub CLI (connector/gh-sprawniej): the usual way, with no key kept in the browser. */
import { useState } from 'react'
import { ArrowRight, ExternalLink, Loader2 } from 'lucide-react'
import { CONNECTOR_INSTALL, CONNECTOR_START } from '@/config'
import { readTypedCode } from '@/github/connector'
import { Button } from '@/ui/button'
import { Input } from '@/ui/input'
import { useConnect } from './useConnect'

const Command = ({ children }: { children: string }) => <code className="mt-1.5 block w-fit max-w-full overflow-x-auto rounded-lg border bg-sidebar px-3 py-2 font-mono text-sm whitespace-nowrap text-foreground select-all">{children}</code>

/** the short code `gh sprawniej` shows, typed here; it connects right on this screen, so a wrong one is fixed in place */
function TypeCode({ onConnected }: { onConnected?: () => void }) {
  const [typed, setTyped] = useState('')
  const { connect, busy, problem, setProblem } = useConnect({
    wrong: 'That code doesn’t work. It may be used already or too old, so check the newest one in the terminal.',
    again: 'Then type the new code here.',
  })
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const to = readTypedCode(typed)
    if (!to) return setProblem('That isn’t the code “gh sprawniej” shows. It has 8 letters and digits, like K7F2-QXM9.')
    // this was the click Chrome needs before the page reaches the connector
    void connect(to.port, to.code).then((ok) => ok && onConnected?.())
  }
  return (
    <form onSubmit={submit} className="mt-3 flex flex-col gap-1.5">
      <div className="flex gap-2">
        <Input
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value)
            setProblem(undefined)
          }}
          placeholder="Code, like K7F2-QXM9"
          aria-label="The code “gh sprawniej” shows"
          aria-invalid={!!problem}
          autoComplete="off"
          spellCheck={false}
          className="w-52 font-mono uppercase placeholder:normal-case placeholder:font-sans"
        />
        <Button type="submit" variant="outline" disabled={!typed.trim() || busy}>
          {busy && <Loader2 className="animate-spin" />} Connect <ArrowRight />
        </Button>
      </div>
      {problem && (
        <p role="alert" className="text-destructive">
          {problem}
        </p>
      )}
    </form>
  )
}

/** `onConnected`: a code typed here connected this browser (the screen showing it may go on) */
export function ConnectorHelp({ onConnected }: { onConnected?: () => void } = {}) {
  return (
    <div className="text-sm text-muted-foreground">
      <p>
        By default Sprawniej talks to GitHub through the <b className="text-foreground">GitHub CLI</b> (<code>gh</code>), using a small connector installed on your
        computer. Your sign-in stays in gh, and this browser keeps no GitHub key. Set it up once in a terminal.
      </p>
      <ol className="mt-4 flex list-decimal flex-col gap-4 pl-5">
        <li>
          Install the GitHub CLI from{' '}
          <a href="https://cli.github.com" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-foreground underline underline-offset-2">
            cli.github.com <ExternalLink className="size-3" />
          </a>{' '}
          and sign in to GitHub with it. Skip this if you use it already.
          <Command>gh auth login</Command>
        </li>
        <li>
          Install the connector.
          <Command>{CONNECTOR_INSTALL}</Command>
        </li>
        <li>
          Start it. The first time, it offers to start by itself whenever you log in to your computer (on a Mac or Linux). Say yes, so your work is always saved. It keeps
          running in the background, then shows a link and a code. Open the link, or type the code here.
          <Command>{CONNECTOR_START}</Command>
          <TypeCode onConnected={onConnected} />
        </li>
      </ol>
      <p className="mt-4">Use Chrome, Edge or Firefox. Your browser may ask whether Sprawniej can reach apps on this device. Choose Allow.</p>
    </div>
  )
}
