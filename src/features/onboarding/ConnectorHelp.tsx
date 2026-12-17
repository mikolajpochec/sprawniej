/** How to sign in through the GitHub CLI (connector/gh-sprawniej): the usual way, with no key kept in the browser. */
import { ExternalLink } from 'lucide-react'
import { CONNECTOR_INSTALL, CONNECTOR_START } from '@/config'

const Command = ({ children }: { children: string }) => <code className="mt-1.5 block w-fit max-w-full overflow-x-auto rounded-lg border bg-sidebar px-3 py-2 font-mono text-sm whitespace-nowrap text-foreground select-all">{children}</code>

export function ConnectorHelp() {
  return (
    <div className="text-sm text-muted-foreground">
      <p>
        Sprawniej talks to GitHub through the <b className="text-foreground">GitHub CLI</b>, GitHub’s own app for your computer. Your sign-in stays there, and no GitHub key is
        kept in this browser. You set it up once, in a terminal (Terminal on a Mac, PowerShell on Windows).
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
          Add Sprawniej to it.
          <Command>{CONNECTOR_INSTALL}</Command>
        </li>
        <li>
          Start it. The first time, it offers to start by itself whenever you log in to your computer (on a Mac or Linux). Say yes, so your work is always saved. Then it opens
          Sprawniej to connect your browser (if it asks, press Enter). If it opens a different browser, copy the link it shows into this one.
          <Command>{CONNECTOR_START}</Command>
        </li>
      </ol>
      <p className="mt-4">Use Chrome, Edge or Firefox. Your browser may ask whether Sprawniej can reach apps on this device. Choose Allow.</p>
    </div>
  )
}
