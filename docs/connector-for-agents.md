# Connecting the connector in an automated browser

For AI agents (and scripts) that check Sprawniej in a browser. People use the GitHub CLI connector to sign in
(docs/gh-connector.md), so browser checks sign in through it too. This is how to do that without touching the
person's own setup.

## Never

- Drive the person's own Chrome, or open their default browser. Every connector run gets `--no-open`.
- Use or stop their connector (port 47615), their installed `gh sprawniej`, or their settings in
  `~/.config/sprawniej-connector`. Run this checkout's connector on a port of its own, with settings in a scratch
  folder.
- Sign gh in or out, or switch its account, unless the person asked for it. If gh isn't signed in to an account that
  can reach a throwaway workspace, ask.
- Use a real team's workspace, or write a GitHub key into a file.

## 1. Get the connector and a fresh build

The connector is a git submodule. Then build and serve the app:

```sh
git submodule update --init
bun install && bun run build
bunx vite preview --port 5299 --strictPort
```

## 2. Start this checkout's connector

Use a scratch folder (`$S` below) for its settings and a free port (`47617`; a second person gets `47618`):

```sh
XDG_CONFIG_HOME=$S/cfg bun connector/gh-sprawniej/main.ts --no-open --port 47617 --app http://localhost:5299/ > $S/connector.out 2>&1 &
```

- It starts the connector in the background and prints a link, then waits until a browser uses it (10 minutes at
  most) and ends. The connector itself goes on.
- `--app` must be the page's origin exactly as the browser sees it (`localhost`, not `127.0.0.1`, if the page is
  opened on `localhost`). Anything else is refused as "Only the Sprawniej page can use this."
- It uses the account gh is signed in to. To check only the connecting itself, with no GitHub account, point
  `GH_PATH` at a made-up `gh` that prints a login for `api user` and any key for `auth token`. Connecting then works,
  and the first request stops at GitHub, which says the GitHub CLI is signed out.

## 3. Connect a private browser

A built app talks only to port 47615, so the test browser sends what goes there on to the test port, with `Host`
set to the test port (the connector checks it). The link has the test port in it; open it with 47615 instead.

```js
import { chromium } from 'playwright-core' // `bun add playwright-core` in a scratch folder
import { readFileSync } from 'node:fs'

const TEST_PORT = 47617
const printed = readFileSync(`${S}/connector.out`, 'utf8')
const link = printed.match(/http:\/\/localhost:5299\/#\/connect\/\d+\/[\w-]+/)[0].replace(`/connect/${TEST_PORT}/`, '/connect/47615/')

const ctx = await chromium.launchPersistentContext(`${S}/profile`, { channel: 'chrome', headless: true, serviceWorkers: 'block' })
await ctx.route(/^http:\/\/(127\.0\.0\.1|localhost):47615\//, async (route) => {
  const r = route.request()
  const u = new URL(r.url())
  const res = await route.fetch({ url: `http://127.0.0.1:${TEST_PORT}${u.pathname}${u.search}`, headers: { ...r.headers(), host: `127.0.0.1:${TEST_PORT}` } })
  await route.fulfill({ response: res })
})
const page = await ctx.newPage()
await page.goto(link)
await page.getByRole('button', { name: 'Connect' }).click()
```

After that the page is signed in, and `window.sprawniej` (CLAUDE.md, "Testing") drives and checks it as usual. The
connector's log (`$S/cfg/sprawniej-connector/connector.log`) says when a browser connected.

A development build (`bun dev`) accepts a link with any port, so it needs no routing: open the printed link as it is.
Browser checks before a merge still use a fresh build.

## Two people at once

Each gets their own page origin (ports 5298 and 5297), connector (`--port`, `--app` and `XDG_CONFIG_HOME` of its
own), browser profile and route to its own connector. A link connects the account gh uses when the link is made, so
gh needs both test accounts signed in, with `gh auth switch` before each link (only if the person set that up).

## 4. Stop it

Stop only the connectors you started, with the same settings folder and port:

```sh
XDG_CONFIG_HOME=$S/cfg bun connector/gh-sprawniej/main.ts stop --port 47617 --app http://localhost:5299/
```

## When something is off

- **"Only the Sprawniej page can use this."** (403). `--app` isn't the page's origin, or `Host` wasn't set to the
  test port.
- **The page says the connector isn't running.** The route doesn't match, or the connector stopped
  (`lsof -iTCP:47617`).
- **"This page of Sprawniej is older than the connector."** The build is older than the submodule's connector. Build
  again.
- **"Port 47617 is taken."** Something else holds it. Pick another free port; never stop a program you didn't start.

The connector's own tests run in its repository: `cd connector/gh-sprawniej && bun install && bun test`.
