/**
 * Where Sprawniej is published. Join links point here. Set VITE_PUBLIC_URL when building to use your own domain
 * (e.g. VITE_PUBLIC_URL=https://sprawniej.example.com bun run build); otherwise the address the app is served from.
 */
const PUBLIC_URL = (import.meta.env.VITE_PUBLIC_URL as string | undefined)?.trim()

/** what installs the connector (connector/gh-sprawniej): its builds are released in a `gh-…` repository, as gh installs only from one */
export const CONNECTOR_INSTALL = 'gh extension install mikolajpochec/gh-sprawniej'
export const CONNECTOR_START = 'gh sprawniej'
/** the step-by-step guide to the connector, for teammates (docs/connector-setup.md) */
export const CONNECTOR_GUIDE = 'https://github.com/mikolajpochec/sprawniej/blob/main/docs/connector-setup.md'

const isLocal = (host: string) => host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.local')

/** The app's public address, ending in "/". Null while running on this computer: such links wouldn't work for anyone else. */
export function publicAppUrl(): string | null {
  if (isLocal(location.hostname)) return null
  if (PUBLIC_URL) return PUBLIC_URL.endsWith('/') ? PUBLIC_URL : `${PUBLIC_URL}/`
  return `${location.origin}${location.pathname}`
}
