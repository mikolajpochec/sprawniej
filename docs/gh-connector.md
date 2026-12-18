# The GitHub CLI connector

The usual way to sign in to Sprawniej on a computer. GitHub keys stay as the fallback for phones, Safari and computers
where nothing can be installed; the app marks them as the less safe way and says they will stop being accepted in a
future version. Status is a working prototype on a branch, not released.

A small program on the person's computer, installed as a `gh` extension, sits between the Sprawniej page and GitHub.
It is a local proxy. It adds the GitHub CLI's own key to each request, which is usually the key of gh's OAuth app
(`gho_…`) or a classic key the person gave gh. The page never sees that key, and there is no key to make, paste or
renew. GitHub keys keep working, and the files in a workspace don't change.

```
Sprawniej page  --->  connector on 127.0.0.1:47615  --->  api.github.com
 seals requests        opens and checks the request,       sees gh's key
 opens answers         the page, the workspace; seals
                       the answer
```

## The project rule

CLAUDE.md says "**Classic tokens only.** No fine-grained tokens, no OAuth app, no proxy server." The connector is
written there as the one exception (decided 2026-12-17). It is a proxy on the person's own computer, not a server of
ours, and the key it uses is the GitHub CLI's own; we register no OAuth app and keep no secret. CLAUDE.md also says
how sign-in works now, where the connector's code lives, that it is released before the app that needs it, and that
browser checks sign in through it.

Making keys go away later (the warning in the app promises it) needs its own decision, including what phones and
Safari get then.

## Using it

```sh
gh extension install mikolajpochec/gh-sprawniej   # once
gh sprawniej            # connects a browser; starts the connector in the background first when it doesn't run
gh sprawniej stop       # stops the connector running in the background
gh sprawniej setup      # the question again (start at login)
gh sprawniej forget     # disconnects every browser (while it runs or not)
```

The first `gh sprawniej` in a terminal asks one question (none on Windows), npm style, answered with Enter for
the default (`setup.ts`). Ctrl+C there stops it with nothing changed. Starting at login (default yes) writes a LaunchAgent on macOS
(`~/Library/LaunchAgents/io.github.mikolajpochec.sprawniej-connector.plist`, started with `launchctl bootstrap
gui/<uid>`) or a systemd user service on Linux (`~/.config/systemd/user/sprawniej-connector.service`, `systemctl
--user enable --now`). Both run `gh sprawniej serve` by full path (the release program itself, or Bun with
`--no-install --no-env-file --config=/dev/null` and `main.ts`), set `HOME`, a short `PATH`, `GH_PATH` and
`XDG_CONFIG_HOME`, and start it again if it stops with an error (`service.ts`). launchd and systemd add what the
person set for their whole session (`launchctl setenv`, `environment.d`), and the wrapper's clean-up of
`BUN_OPTIONS` doesn't apply, as the service runs Bun itself; that is the person's own environment, out of scope as
below. Windows isn't offered this yet. Answering no stops it, removes the file and tells systemd to forget it; a
service that fails to start is taken away the same way. A folder it can't write to (some managed Macs lock
`~/Library/LaunchAgents`) is said, and the answers are still kept. The answer is in `settings.json` next to the pairings (an `open` field
from an older version is ignored, and dropped when the question is asked again). Runs without a terminal (scripts)
ask nothing.

`serve` is the connector alone. It shows no link (on macOS what it says goes to
`~/Library/Logs/sprawniej-connector.log`, where links must not end up). A running connector notes its process in
`running-<port>.json`.

`gh sprawniej` never runs the connector in its own terminal. Right after setup it waits up to 5 seconds for the one
started at login. Then it asks the port (`POST /hello` with the app's origin, never trusting the note alone): when
no connector answers, it starts `serve` in the background (a process of its own, detached from the terminal, with
the same `--app` and `--port`, what it says going to `connector.log` next to the pairings) and waits until it
answers, or says the port is taken when it ends. A connector for another address (`--app`) on the port is said, with
how to stop it. Either way it then only makes a link. It makes one at once (run by a script, only when no browser
is connected yet), Enter makes a new one, and Ctrl+C closes it and ends the link, while the connector goes on. Only
then it says how to stop the connector. `gh sprawniej stop` ends the process named in `running-<port>.json` with
SIGTERM, only when a connector answers on the port and `ps` shows that process runs `serve` (a number reused by
another program is left alone). With `--app` it stops only a connector for that address; the hint shown as the link
closes repeats the `--app` and `--port` of the run (`stopCommand` in `flow.ts`). It ends cleanly, so launchd and systemd don't start it again before the next login. It writes the code into the pairings file,
which the running connector reads on each request, opens the link, and waits until a browser used it ("A browser
connected as @login") or the person presses Ctrl+C, which ends the link. Enter makes a new link and ends the one
before. Run by a script with a browser connected already, it makes none. A link connects the account gh is signed
in to when `gh sprawniej` started. A connector that can't get the port (the one at login while one started by hand
runs) ends with an error and leaves the other's link alone. launchd and systemd keep starting it again every
few seconds until it gets the port, which writes a line to its log each time.

From a checkout, `gh extension install .` inside `connector/gh-sprawniej` installs it (needs Bun). Starting at
login then runs `main.ts` from this checkout, whatever branch is checked out. For a local build of the app, start
it with `gh sprawniej --app http://localhost:5173/`. The first run asks its questions with `--app` or `--port`
too. Starting at login then uses that address and port, so the question names them. The Vite
development server accepts a link to any port (`--port`); a build, also in `vite preview`, only to 47615.

From a checkout, `gh extension install .` inside `connector/gh-sprawniej` installs it (needs Bun). For a local
build of the app, start it with `gh sprawniej --app http://localhost:5173/`. A development build accepts a link to
any port (`--port`); the published app only to 47615.

In the app, "Sign in with GitHub" on the first screen and the sign-in step of a join link show the steps (install
the GitHub CLI and `gh auth login`, add the extension, run it). Once the browser is connected Sprawniej goes back to
the join link (kept in `localStorage` for 30 minutes, rebuilt from what `readJoinLink` reads,
`src/features/onboarding/afterConnect.ts`). Below the steps, "Sign in with a GitHub key" leads to the key, with a
yellow warning (`KeyWarning` in `KeyStep.tsx`). On a phone or tablet, and in Safari, the key is shown straight away
with the reason (`signInWay.ts`). A key that stops working shows the GitHub CLI's steps first, and Settings shows
key users the warning and "Switch to the GitHub CLI" (or, on a phone or in Safari, why not).

Keys go away slowly and keep working meanwhile. Someone signed in with a key, where the GitHub CLI can be used, is
asked once to switch, a few seconds after a workspace opens and never over another dialog (`src/app/KeyNudge.tsx`).
"Remind me later" asks again the next day; "Keep using the key" turns it into a gentler reminder a week later, and
each reminder closed puts the next one another week off. When to ask next is kept in this browser's
`localStorage` per GitHub account (`sprawniej:key-nudge:<login>`, `src/features/onboarding/keyNudge.ts`), never in a
workspace, so every browser asks on its own. A time more than a week ahead (the clock was set back) counts as due. A connect link opened
in Safari or on a phone shows "Copy this link" instead of Connect, to open it in another browser. Signing in with a
key, or going back, forgets the join link kept for after connecting.

To remove it, run `gh sprawniej setup`, answer no to starting at login, then `gh extension remove sprawniej`.
Removing the extension alone leaves the LaunchAgent or service, which then fails at every login.

## How a browser is connected

1. `gh sprawniej` shows `#/connect/47615/<code>` in the terminal. The code connects as the account gh used when it
   was made and works once, for ten minutes. Wrong tries don't end it (it is 16 random bytes; a limit would only let
   anything on the computer stop people from connecting). It never opens the browser itself: the default browser may
   not be the one Sprawniej is open in, and opening it would put the link in a program's arguments, where other
   people on the computer could read it. The person opens the link where Sprawniej is, or types the short code.

   Next to the link it shows a short code for the same thing (8 letters and digits from Crockford's base 32, shown as
   `K7F2-QXM9`, made by `newShortCode` in `protocol.ts`), to type on the sign-in screen when opening the link isn't
   handy. Only its hash is kept, with the link's code. Using either one uses both. As 40 bits could be guessed, the
   short code stops working after 10 wrong tries of any code (the link's goes on); a program on the computer can
   use that to spoil it, never to connect. A typed code always goes to port 47615, so with `--port` only the link is
   shown. The code connects right on the sign-in screen (the form's button is the click Chrome needs), so a wrong one is
   said under the box and fixed there; it never goes to the connect screen (`useConnect` in
   `src/features/onboarding`, shared with that screen).
2. The person presses Connect (or typed the code). The connector makes a random secret for this browser and gives it to the page in
   exchange for the code (`POST /pair`, the one request that isn't sealed, as nothing is shared yet). It reads at
   most 4 KiB of that request, and none of it when it is bigger or doesn't say its size. A code made before the
   connector last got the port doesn't work (something else may have held it meanwhile). The page gives up on an
   answer after 30 seconds, longer than the connector waits for gh (15 seconds, which may be showing a keychain
   question).
3. The browser keeps `connector:<port>:<secret>` where the GitHub key would be (`token` in the session). `request` in
   `src/github/api.ts` sees the prefix and asks the connector instead of GitHub. Every other part of the app that
   talks to GitHub goes through `request`, so it works the same either way.

From then on the secret stays in the browser (`protocol.ts`, shared by both sides; the one exception is an older
version of the app in another tab, see below):

1. **Hello.** Before anything else the page sends `POST /hello` with the pairing's id, a fresh nonce and the version
   of the protocol it speaks (`X-Sprawniej-Protocol`, `PROTOCOL` in `protocol.ts`). The connector answers with
   `boot`, a random value made when it started, its own version, and an HMAC of nonce, boot and version under the
   secret. The page sends nothing more until that checks out. A connector whose signed version is below
   `OLDEST_CONNECTOR` (or names none) makes the page say to update it (`gh extension upgrade sprawniej`, then
   `gh sprawniej stop` and `gh sprawniej`); changes wait meanwhile, as with a stopped connector. A page below
   `OLDEST_PAGE` gets an unsigned "page too old" (426), which only makes it ask for a reload. Each side keeps working
   with a newer other side; raise `PROTOCOL` for any change the other side has to know about, and the oldest values
   only when the other side can't work at all without it. It keeps the boot until something about the connector
   doesn't check out, and then greets again. Each request waits for the hello with its own time limit, so one request
   giving up doesn't end it for the others; a hello that takes more than 10 seconds reads as a stopped connector.
2. **Requests.** Each one is sealed with AES-GCM under a key for this start of the connector, made from
   `HMAC(secret, boot)`. The sealed part holds everything: the time, the method, the address with its query, the one
   header passed on (`If-None-Match`) and the body. On the wire it is always `POST /r` with the pairing id and a
   nonce in a header, and a body nobody else can read or change. The connector refuses one it can't open, one more
   than a minute off, one whose nonce it has seen, or one sealed for an earlier start of it. Checking the nonce and
   noting it happen in one step, so copies sent at once can't both get in. The header also carries an HMAC, under
   this start's key, of the pairing, the nonce and the body's size, so the connector reads no body before it knows
   the page sealed it, at that size, and only once (the pairing's id alone is no secret). A used nonce is forgotten
   only once both the computer's clock and one that never jumps say its request is too old, and then nothing sealed
   at or before that time is taken any more, so setting the clock back can't bring a request back (or make the
   connector seal a second answer under the same nonce). After the clock is set back by more than a minute, requests
   are refused until it catches up again.
3. **Answers.** Sealed the same way for the request they answer (the nonce and direction are part of the seal), with
   the status, the headers the page reads and the body. The page believes no answer it can't open, and reads at most
   16 KiB of a hello or refusal and 160 MiB of an answer, so something else on the port can't fill its memory.

Apart from `/pair`, the signed hello and the browser's CORS preflight, three answers of its own aren't sealed. "Not
connected" (401, an unknown pairing) can only lead to connecting again. "Page too old" (426) can only ask for a
reload. "Say hello again" (409) makes the page drop
the boot it knew, greet again and seal the request once more; a second one in a row reads as a stopped connector.
Restarting the connector therefore needs nothing from the person. A request from another page or with another
`Host` gets a plain 403, a body over 64 MiB Bun's own 413, and a failure inside the connector (such as the pairings
file staying busy) a plain 500. The page treats all three as a stopped connector.

The connector sets the headers GitHub gets itself (`Accept: application/vnd.github+json`,
`X-GitHub-Api-Version: 2022-11-28`, and `Content-Type: application/json` when there is a body), whatever the page
asks for.

A browser unused for 30 days is forgotten. Signing out of Sprawniej, connecting again, "Not now" after a half done
connect, and signing in with a key after "Use a GitHub key instead" tell the connector to forget the old one, when
it is running. When it isn't,
the pairing stays in its file until it expires or `gh sprawniej forget` runs.

When another tab connects again or signs in with a key, the saved session changes, and every other tab of Sprawniej
reloads to use the new one (`watchOtherTabs` in `src/session.ts`). Connecting also tells the tabs of every workspace
opened before to start over (`restartTabsOf` in `src/sync/tabs.ts`, with the list of workspaces read again first,
so ones opened in other tabs meanwhile count), which older versions understand too, so one of them can't save its
old key back. A tab of an older version that has no workspace open (the workspace list, the first screen) hears
nothing, and choosing a workspace there writes its old key back; every newer tab then reloads with it. "Try again"
in the "Connect to GitHub again" dialog also picks up a connection made in another tab. Leaving the connect screen
after the code was used but before signing in tells the connector to forget that browser; when the tab closes, that
seldom gets through (two requests while the page goes away), and the unused pairing stays until it expires.

## What keeps it safe

- It listens on 127.0.0.1 only, never shares the port with another program (`reusePort: false`, `listen.ts`; a
  program asking for `SO_REUSEPORT` later can't join it), and checks the `Host` header, so a web address pointed at
  this computer gets nothing. It answers browsers only on Sprawniej's origin, and a pairing only on the origin it was
  made from (other programs can send any `Origin`, so this binds browsers only). Bodies over 64 MiB are refused.
- A program that takes the port while the connector is off hears hellos and sealed requests it can't open, and
  can't answer in a way the page believes. The page treats it like a stopped connector: changes wait, unseen. It can
  answer "not connected", which only makes the page ask to connect again (see below for what a connect link from it
  could do).
- It passes on only the requests the app makes, each with the exact body the app sends, rebuilt from what was
  checked (`rules.ts`). Query strings must hold exactly the parameters the app sends, each with a value the app uses
  (`per_page=100`, a page number, `sort=updated`, the `affiliation` list, `recursive=1`, `per_page=300` on a
  compare), and nothing on writes. GraphQL history asks for exactly 100 entries. A new commit has exactly one parent.
  A save holds at most 50,000 files.
- The connector only touches repositories named as the app names workspaces, `workspace-sprawniej-…` (any capitals,
  `isWorkspaceName` in `rules.ts`). A request about any other repository is refused before GitHub is asked anything.
  Among those, everything that reads inside a repository or writes to it, and its details (`GET /repos/…`), is for
  Sprawniej workspaces only: a repository with `sprawniej.json` at the top (remembered for 10 minutes once seen).
  Reading its details, a branch and the people who can be assigned also work on an empty repository, as setting up a
  workspace needs them. The first file only goes into an empty one. A request about another repository is refused as
  `not-workspace`, and the page says "Through the GitHub CLI, Sprawniej opens only its own workspaces, or empty places
  to start one."
- Lists are cut down before the page gets them. The list of the person's repositories (`/user/repos`) has only
  workspaces and empty repositories named as one: the connector reads every page at once (up to 10) when the page
  asks for the first, keeps the names that fit, and asks GitHub which of those are workspaces or empty in a few
  GraphQL questions (50 repositories each, `isEmpty` and `HEAD:sprawniej.json`). Later pages come back empty, so the
  page stops. If GitHub can't answer, nothing is listed. The list of invitations has only those to repositories named
  as workspaces, and accepting one is checked against GitHub's own list first (before accepting, the person can't
  look inside a private repository, so only its name is checked). A new workspace can only get a name
  the app gives (`workspace-sprawniej-` and lowercase letters, digits and dashes), so never one GitHub gives a
  meaning of its own (`.github`, `<name>.github.io`, the account's own name), however GitHub reads it.
- Files are plain files in Sprawniej's own places: `sprawniej.json`, or inside `people/`, `labels/`, `statuses/`,
  `builtin-statuses/`, `teams/`, `projects/`, `views/`, `inbox/`, `state/` and `assets/` (`OURS` in `rules.ts`, the
  same as `classify` in `src/data/files.ts`). Anything else at the top, like `package.json`, `.vscode/`, a
  `Makefile` or `.github/`, could be run by GitHub, a codespace or a workflow already in the workspace, so it is never
  written. Folders, links and executables are refused, and so is any path with a part that some file system would
  read as `.git…` or `.github` (any case, `GIT~1` style short names also with a stream or extension after them, a
  trailing dot or space, characters Windows doesn't allow or reads as a stream such as `:`, control characters, and
  characters left out of names such as zero width ones), and `.devcontainer`. The app's own file names never use any
  of these. A branch only moves to a version whose top GitHub lists in full (`truncated: false`), where every entry
  that isn't one of Sprawniej's own places is exactly as it is where the branch is now (name, kind and content). So
  a workspace with a README, a `.github` folder or a `.gitignore` keeps saving but can't change them through the
  connector. A save that would is refused as `not-clean`, and the page says the workspace has files Sprawniej
  doesn't look after. A save made before someone changed them gets GitHub's own "not a fast forward" instead, so
  the page pulls and saves again. Saves never force.
- Collaborators are added only with "push". Nothing about organization members, teams or moving a workspace is
  passed on, as the app doesn't do those.
- GraphQL accepts only the two queries the app sends, word for word, about a workspace.
- GitHub's short-lived clone key (`temp_clone_token`) is taken out of every answer, however deep and whatever type the
  answer claims, also when its name is written with JSON escapes. Text that only mentions the name stays. An answer
  that may name it and can't be read as JSON (or is nested too deep to read) is not passed on.
- When GitHub answers that a workspace moved, the connector follows only to the same request at its new address
  (`/repositories/<id>` plus the same rest), at most 3 times, and only on GitHub. It waits 60 seconds for each call
  to GitHub. A save with its checks makes several calls, and the page gives up after 60 seconds and says the
  connector is off, while the save may still go through; the next save sees it.
- The connector reaches GitHub only over checked TLS, even when the environment says not to check
  (`NODE_TLS_REJECT_UNAUTHORIZED=0`).
- A browser keeps the account it was connected as, so `gh auth switch` can't make someone save as another person.
  The page also checks that the account GitHub names is the one already signed in, and says to run `gh sprawniej`
  again for a new link when it isn't. gh is given 15 seconds to answer.
- `gh sprawniej` (the wrapper script) calls no program by name before it leaves the folder it was started in. It
  drops `BUN_OPTIONS`, `BUN_BE_BUN` and `NODE_OPTIONS`, keeps only absolute folders on `PATH`, follows at most 40
  links to find itself, then runs Bun from its own folder with `--no-env-file --config=/dev/null` and its own
  `tsconfig.json`, and with `--no-install`, so it never fetches a package. So a `bunfig.toml`, `.env`,
  `tsconfig.json` or a program planted in the folder it is started from has no effect. The program then moves to the
  home folder, and finds `gh` and the link opener by full path (`GH_PATH` from gh, or an absolute folder on `PATH`).
  The release build (`build.sh`) turns the config files off too, refuses any Bun but the pinned version, and builds
  the x64 programs for older processors too (baseline).
- `--app` over plain http works only for localhost.
- `GH_TOKEN` and `GITHUB_TOKEN` are not passed to gh. gh's key is remembered in memory for a minute at most. When gh
  isn't installed, it says so and where to get it, apart from gh being signed out.
- Pairings are in `$XDG_CONFIG_HOME/sprawniej-connector/browsers.json` (`~/.config/…` when that isn't set or isn't an
  absolute path). The folder and file are made readable by the person only when read. A folder or file that is a
  link, belongs to someone else or stays open to others is never read or written, and the connector won't start with
  it. Changes are made under a lock (a folder made only if it isn't there, naming the program that holds it), so the
  connector, `gh sprawniej` and `forget` can't undo each other. A lock is taken over only when its program has
  ended, when it names nobody after 10 seconds, or when it is 10 minutes old, and only by one program at a time
  (under a second, short lock). Each program lets go only of its own, and after 5 seconds of waiting it says another
  connector is busy. A program that ended while its number was given to a new one keeps others waiting until the lock
  is 10 minutes old. Saving goes through a fresh file so a planted link isn't followed, and anything half written is
  removed under the lock. On Windows the owner and permission checks are skipped (`chmod` does little there; the folder is in the
  person's profile). A damaged file means browsers connect again and never
  crashes the connector. A folder it can't write to does stop it with an error.

What it doesn't solve:
- While connected, the page can still read every workspace and change them as the app does. It can see the names of
  the person's organizations and workspaces (no other repository's name or details), the person's own profile with
  its private fields (`GET /user`, as with a key) and anyone's public profile (`GET /users/<login>`). It can create
  private repositories in the person's account or organizations and make them workspaces, as the app does when
  setting one up.
- **Collaborators.** The page can add any account as a collaborator with push access to a workspace the person can
  administer. That account can then push anything, `.github` workflows included, outside the connector. The app needs
  this call to invite teammates, so it stays; a page that misuses the connection could use it to hand a workspace to
  someone. The same holds for a GitHub key today.
- It accepts any invitation to a repository named as a workspace, moves any branch of a workspace (not only the default),
  and author name and email in a commit are free text, as with a key.
- Every save moves a branch, so workflows already in a workspace run as they would for any push. They can't be
  changed through the connector, and nothing at the top outside Sprawniej's places can be either, but a workflow
  that reads files inside those places (an unusual one) reads what the page wrote.
- GitHub reads some objects by their sha across a fork network (GraphQL `object(oid)`, compare, blobs). A workspace
  that is part of a fork network could have objects of the other repositories read, given their sha.
- Every page on `mikolajpochec.github.io` shares one origin, so another project published there could use the
  connection (the same goes for keys kept in the browser today). Chrome's permission to reach this computer is also
  per origin. An address of its own for Sprawniej fixes both.
- The pairings file holds the secrets, because the connector needs them to open requests. Programs running as the same
  person can read it, as they can ask `gh` for its key anyway. Anything else running as the person (environment,
  shell startup files, another program on `PATH` before Bun) is out of scope for the same reason.
- Someone on the same computer who holds the port while the connector is off can send a link that pairs the browser
  with their own program, if the person presses Connect. That program then is the connector as far as the page
  knows. It can answer as any account it likes (for someone not signed in yet), show made-up workspaces, and gets
  everything the page sends it, including what the person types (it never gets gh's key). The connect screen says
  to press Connect only right after starting `gh sprawniej`; starting at login keeps the port taken by the real one.
- When the port is taken, `gh sprawniej` trusts that the connector named in `running-<port>.json` holds it. If that
  one has stopped, its number went to another program, and something else took the port, the link goes to that
  program (the case above).
- A link in the pairings file works on any connector that reads it, also one on another port, until it is used,
  replaced, ended with Ctrl+C or 10 minutes old.
- `--app` makes any https address the trusted page. Only give it addresses you trust.
- An older version of the app open in another tab doesn't know the connector. It says the key stopped working, and
  it sends `connector:…` to GitHub as if it were a key (GitHub refuses it; the secret is useless away from this
  computer). If an older version that doesn't know the connector leads the tabs (docs/architecture.md, "Several
  tabs"), a newer tab that follows it can't save through the connector until it is reloaded.

## Limits

- **Safari doesn't work.** It blocks an https page from calling http://127.0.0.1 (WebKit bug 171934, still open when
  checked 2026-12-16). Phones don't work either, as there is no `gh` there. A connect link opened in Safari says
  to open it in another browser.
- **Chrome asks once** whether the page may reach apps on this device (Local Network Access). That is why connecting
  starts with a click. Edge and Firefox are expected to work but were not tried yet; only Chrome on macOS was.
- **It has to run.** Starting at login takes care of that on macOS and Linux. While it's stopped, changes wait in the
  browser, the save chip says "Connector is off", and they go out when it's back.
- gh's default login asks GitHub for `repo`, `read:org` and `gist`, and over HTTPS often `workflow` too. The rules
  pass on only the calls the app makes, but the connector itself holds that key.
- It needs gh 2.40 or newer (`gh auth token --user`). That isn't checked yet; with an older gh the page says the
  GitHub CLI is signed out. When gh is signed in with a fine-grained key, GitHub sends no scopes header, and the
  page says the GitHub CLI isn't allowed to open private workspaces.
- An install from the source starts the checkout's `main.ts` at login, whatever branch is checked out then.

## Before a release

1. The connector is its own repository, `mikolajpochec/gh-sprawniej` (gh installs an extension only from a
   repository named `gh-…`, and `CONNECTOR_INSTALL` in `src/config.ts` points at it), included here as a git submodule
   at `connector/gh-sprawniej`. The app imports `protocol.ts` from it as `@connector/protocol.ts`, and its tests of the
   page talking to the connector (`tests/connector.test.ts`) use the connector's own fake GitHub
   (`@connector/tests/harness.ts`), so nothing is copied. Make the repository public and push it, with protected
   `v*` and `beta-*` tags. Its Release workflow runs on a tag: tests, builds with `build.sh` and a pinned Bun, attests the builds
   (`gh attestation verify <file> --repo mikolajpochec/gh-sprawniej` checks an install) and publishes them as a
   release, named as gh looks for them (`gh-sprawniej-darwin-arm64`, `-darwin-amd64`, `-linux-amd64`,
   `-linux-arm64`, `-windows-amd64.exe`). Release it before merging the app, and point the submodule here at the
   released commit. Say what `--pin` means for updates. A pinned install doesn't upgrade, so the "update the
   connector" message has to mention it.
2. Agree how versions may differ. Every API call the app adds, and every new top folder in a workspace (`OURS`),
   needs a rule in the connector first, so release the connector before the app that uses it. `tests/connector.test.ts`
   ("every request Sprawniej makes gets through") runs every call in `src/github/api.ts` through the real connector,
   and fails when `api.ts` gains a call it doesn't try, so a new call without a rule fails in CI.
3. Try starting at login for real on macOS and Linux (a login after `gh sprawniej`, `launchctl` and `systemctl`
   answers, the log), and decide whether Windows gets it (a Scheduled Task or the Run key). The tests only check the
   files and commands.
4. Try saving on a throwaway workspace with a real account, and the checks against real GitHub: a workspace's
   `contents/sprawniej.json`, an empty repository's `commits` answering 409, a big tree's `truncated`. So far only a
   made-up GitHub was used.
5. Drive it in real browsers: Chrome's Local Network Access prompt, Edge, Firefox, and two tabs at once. Try opening
   the link on Linux (including a browser installed as a snap) and Windows (PowerShell's input, the path). Only macOS
   was checked. Check that gh sets `GH_PATH` for extensions on each.
6. Decide when keys stop being accepted (the app already warns), what phones and Safari get then, and plan that
   release on its own.
7. Pick the version and add the changelog entry. The user guide already has a section.
