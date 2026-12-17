/** How to use Sprawniej with the GitHub CLI's sign-in instead of a key (connector/gh-sprawniej). */
import { CONNECTOR_INSTALL, CONNECTOR_START } from '@/config'

const Command = ({ children }: { children: string }) => <code className="mt-1.5 block w-fit max-w-full overflow-x-auto rounded-lg border bg-sidebar px-3 py-2 font-mono text-sm whitespace-nowrap text-foreground select-all">{children}</code>

export function ConnectorHelp() {
  return (
    <div className="text-sm text-muted-foreground">
      <p>
        For people who use GitHub’s command line tool, <b>gh</b>. A small connector on your computer talks to GitHub for Sprawniej, so no key is kept in this browser. It
        signs in as the account the GitHub CLI uses. Sprawniej saves while the connector runs.
      </p>
      <ol className="mt-4 flex list-decimal flex-col gap-4 pl-5">
        <li>
          Install it once.
          <Command>{CONNECTOR_INSTALL}</Command>
        </li>
        <li>
          Start it. It opens Sprawniej to connect your browser.
          <Command>{CONNECTOR_START}</Command>
        </li>
      </ol>
      <p className="mt-4">Works in Chrome, Edge and Firefox. Safari doesn’t let a page talk to a program on your computer.</p>
    </div>
  )
}
