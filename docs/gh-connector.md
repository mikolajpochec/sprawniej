# The GitHub CLI connector

An alternative to GitHub keys for people who already use `gh`. Status is a working prototype on a branch, not released.

A small program on the person's computer, installed as a `gh` extension, sits between the Sprawniej page and GitHub.
It is a local proxy. It adds the GitHub CLI's own key to each request, which is usually the key of gh's OAuth app
(`gho_…`) or a classic key the person gave gh. The page never sees that key, and there is no key to make, paste or
renew. GitHub keys keep working as before, and the files in a workspace don't change.

```
Sprawniej page  --->  connector on 127.0.0.1:47615  --->  api.github.com
 seals requests        opens and checks the request,       sees gh's key
 opens answers         the page, the workspace; seals
                       the answer
```

## It conflicts with a project rule

CLAUDE.md says, word for word, "**Classic tokens only.** No fine-grained tokens, no OAuth app, no proxy server."
The connector is a proxy (on the person's own computer, not a server of ours), and the key it uses is usually an
OAuth app's (gh's, not one of ours). Whether that fits the rule is a decision to make before a release. If it is
accepted, these need rewording to match: CLAUDE.md (the sign-in sentence and the rule above, plus `connector/` in the
code map), `README.md` ("Sign in with your GitHub account" next to "No server"), and `docs/architecture.md` (the
opening "There is no server of ours" and "You paste a classic GitHub token" under Signing in).

## Using it

```sh
gh sprawniej            # starts it; if no browser is connected yet, it opens Sprawniej to connect one
gh sprawniej forget     # disconnects every browser (while it runs or not)
```

When it starts it asks gh which account is signed in, and links it makes connect that account. Pressing Enter in its
terminal makes a new link. From this repository, `gh extension install .` inside `connector/gh-sprawniej` installs
it (needs Bun). For a local build of the app, start it with `gh sprawniej --app http://localhost:5173/`. A
development build accepts a link to any port (`--port`); the published app only to 47615.

People also find it in the join steps. Under the key step, "Sign in with it" shows the two commands, and once the
browser is connected Sprawniej goes back to the join link (kept in `localStorage` for 30 minutes, join links only,
`src/features/onboarding/afterConnect.ts`).

## How a browser is connected

1. `gh sprawniej` opens `#/connect/47615/<code>`. The code connects as the account gh used when it was made and works
   once, for ten minutes. Wrong tries don't end it (it is 16 random bytes; a limit would only let anything on the
   computer stop people from connecting). On macOS and Linux the link never goes into a program's arguments, where
   other people on the computer could read it (`open.ts`). macOS gets it through AppleScript's input, Linux opens a
   page only the person can read, which moves on to the link. On Windows PowerShell gets it through its input, but
   then has to hand it to the browser as an argument.
2. The person presses Connect. The connector makes a random secret for this browser and gives it to the page in
   exchange for the code (`POST /pair`, the one request that isn't sealed, as nothing is shared yet). It reads at
   most 4 KiB of that request, and none of it when it is bigger or doesn't say its size. The terminal prints
   "A browser connected as @login".
3. The browser keeps `connector:<port>:<secret>` where the GitHub key would be (`token` in the session). `request` in
   `src/github/api.ts` sees the prefix and asks the connector instead of GitHub. Every other part of the app that
   talks to GitHub goes through `request`, so it works the same either way.

From then on the secret never travels (`protocol.ts`, shared by both sides):

1. **Hello.** Before anything else the page sends `POST /hello` with the pairing's id and a fresh nonce. The
   connector answers with `boot`, a random value made when it started, and an HMAC of nonce and boot under the
   secret. The page sends nothing more until that checks out. It keeps the boot until something about the connector
   doesn't check out, and then greets again. Each request waits for the hello with its own time limit, so one request
   giving up doesn't end it for the others; a hello that takes more than 10 seconds reads as a stopped connector.
2. **Requests.** Each one is sealed with AES-GCM under a key for this start of the connector, made from
   `HMAC(secret, boot)`. The sealed part holds everything: the time, the method, the address with its query, the one
   header passed on (`If-None-Match`) and the body. On the wire it is always `POST /r` with the pairing id and a
   nonce in a header, and a body nobody else can read or change. The connector refuses one it can't open, one more
   than a minute off, one whose nonce it has seen, or one sealed for an earlier start of it. Checking the nonce and
   noting it happen in one step, so copies sent at once can't both get in. It reads a body only once it knows the
   pairing.
3. **Answers.** Sealed the same way for the request they answer (the nonce and direction are part of the seal), with
   the status, the headers the page reads and the body. The page believes no answer it can't open.

Two answers aren't sealed. "Not connected" (401, an unknown pairing) can only lead to connecting again. "Say hello
again" (409) makes the page drop the boot it knew, greet again and seal the request once more; a second one in a row
reads as a stopped connector. Restarting the connector therefore needs nothing from the person.

The connector sets the headers GitHub gets itself (`Accept: application/vnd.github+json`,
`X-GitHub-Api-Version: 2022-11-28`, and `Content-Type: application/json` when there is a body), whatever the page
asks for.

A browser unused for 30 days is forgotten. Signing out of Sprawniej, connecting again, "Not now" after a half done
connect, and "Use a GitHub key instead" tell the connector to forget the old one, when it is running. When it isn't,
the pairing stays in its file until it expires or `gh sprawniej forget` runs.

When another tab connects again or signs in with a key, the saved session changes, and every other tab of Sprawniej
reloads to use the new one (`watchOtherTabs` in `src/session.ts`). "Try again" in the "Connect to GitHub again"
dialog also picks up a connection made in another tab.

## What keeps it safe

- It listens on 127.0.0.1 only, never shares the port with another program (`reusePort: false`; a second connector
  says the port is taken), and checks the `Host` header, so a web address pointed at this computer gets nothing.
  It answers browsers only on Sprawniej's origin (other programs can send any `Origin`, so this binds browsers only).
- A program that takes the port while the connector is off hears hellos and sealed requests it can't open, and
  can't answer in a way the page believes. The page treats it like a stopped connector: changes wait, unseen. It can
  answer "not connected", which only makes the page ask to connect again (see below for what a connect link from it
  could do).
- It passes on only the requests the app makes, each with the exact body the app sends, rebuilt from what was
  checked (`rules.ts`). Query strings must hold exactly the parameters the app sends, each with a value the app uses
  (`per_page=100`, a page number, `sort=updated`, the `affiliation` list, `recursive=1`, `per_page=300` on a
  compare), and nothing on writes. GraphQL history asks for 100 entries at most. A new commit has exactly one parent.
- Everything that reads inside a repository or writes to it is for Sprawniej workspaces only: a repository with
  `sprawniej.json` at the top. Reading a branch, the people who can be assigned and the invitations sent also work on
  an empty repository, as setting up a workspace needs them. The first file only goes into an empty one. A request
  about another repository is refused as `not-workspace`, and the page says "Through the GitHub CLI, Sprawniej opens
  only its own workspaces, or empty places to start one."
- Files are plain files with ordinary names. Folders, links and executables are refused, and so is any path with a
  part that some file system would read as `.git…` or `.github` (any case, `GIT~1` style short names, a trailing dot
  or space, characters that are left out of names such as zero width ones). A branch only moves to a version whose
  top GitHub lists in full (`truncated: false`) with no such entry at the top. Saves never force. This stops GitHub
  Actions workflows from being added through the connector. Files other services read (`.gitlab-ci.yml`,
  `.circleci/`, and so on) are not refused, as GitHub doesn't run them.
- Collaborators are added only with "push". Nothing about organization members, teams or moving a workspace is
  passed on, as the app doesn't do those.
- GraphQL accepts only the two queries the app sends, word for word, about a workspace.
- GitHub's short-lived clone key (`temp_clone_token`) is taken out of every answer, however deep and whatever type the
  answer claims, also when its name is written with JSON escapes. Text that only mentions the name stays. An answer
  that names it and can't be read as JSON is not passed on.
- The connector reaches GitHub only over checked TLS, even when the environment says not to check
  (`NODE_TLS_REJECT_UNAUTHORIZED=0`).
- A browser keeps the account it was connected as, so `gh auth switch` can't make someone save as another person.
  The page also checks that the account GitHub names is the one already signed in, and says to start the connector
  again for a new link when it isn't.
- `gh sprawniej` (the wrapper script) calls no program by name before it leaves the folder it was started in. It
  drops `BUN_OPTIONS`, `BUN_BE_BUN` and `NODE_OPTIONS`, keeps only absolute folders on `PATH`, follows at most 40
  links to find itself, then runs Bun from its own folder with `--no-env-file --config=/dev/null` and its own
  `tsconfig.json`. So a `bunfig.toml`, `.env`, `tsconfig.json` or a program planted in the folder it is started from
  has no effect. The program then moves to the home folder, and finds `gh` and the link opener by full path
  (`GH_PATH` from gh, or an absolute folder on `PATH`). The release build (`build.sh`) turns the config files off too.
- `--app` over plain http works only for localhost.
- `GH_TOKEN` and `GITHUB_TOKEN` are not passed to gh. gh's key is remembered in memory for a minute at most. When gh
  isn't installed, it says so and where to get it, apart from gh being signed out.
- Pairings are in `$XDG_CONFIG_HOME/sprawniej-connector/browsers.json` (`~/.config/…` when that isn't set or isn't an
  absolute path). The folder and file are made readable by the person only when read. A folder or file that is a
  link, belongs to someone else or stays open to others is never read or written, and the connector won't start with
  it. Changes are made under a lock (a folder made only if it isn't there, taken over after 10 seconds), so the
  connector and `forget` can't undo each other. Saving goes through a fresh file so a planted link isn't followed, and
  anything half written is removed under the lock. On Windows the owner and permission checks are skipped (`chmod`
  does little there; the folder is in the person's profile). A damaged file means browsers connect again and never
  crashes the connector. A folder it can't write to does stop it with an error.

What it doesn't solve:
- While connected, the page can still read every workspace and change them as the app does. It can see the names of
  all repositories and organizations, the basic details of any repository it can see, the person's own profile with
  its private fields (`GET /user`, as with a key) and anyone's public profile (`GET /users/<login>`). It can create
  private repositories in the person's account or organizations and make them workspaces, as the app does when
  setting one up.
- **Collaborators.** The page can add any account as a collaborator with push access to a workspace the person can
  administer. That account can then push anything, `.github` workflows included, outside the connector. The app needs
  this call to invite teammates, so it stays; a page that misuses the connection could use it to hand a workspace to
  someone. The same holds for a GitHub key today.
- It accepts any repository invitation sent to the person, moves any branch of a workspace (not only the default),
  and author name and email in a commit are free text, as with a key.
- Every page on `mikolajpochec.github.io` shares one origin, so another project published there could use the
  connection (the same goes for keys kept in the browser today). Chrome's permission to reach this computer is also
  per origin. An address of its own for Sprawniej fixes both.
- The pairings file holds the secrets, because the connector needs them to open requests. Programs running as the same
  person can read it, as they can ask `gh` for its key anyway. Anything else running as the person (environment,
  shell startup files, another program on `PATH` before Bun) is out of scope for the same reason.
- Someone on the same computer who holds the port while the connector is off can send a link that pairs the browser
  with their own program, if the person presses Connect. From then on that program would get what the page sends it
  (it never gets gh's key). The connect screen says to press Connect only right after starting `gh sprawniej`.
- An older version of the app open in another tab doesn't know the connector. It says the key stopped working, and
  it sends `connector:…` to GitHub as if it were a key (GitHub refuses it; the secret is useless away from this
  computer). If an older version that doesn't know the connector leads the tabs (docs/architecture.md, "Several
  tabs"), a newer tab that follows it can't save through the connector until it is reloaded.

## Limits

- **Safari doesn't work.** It blocks an https page from calling http://127.0.0.1 (WebKit bug 171934, still open when
  checked 2026-12-16). Phones don't work either, as there is no `gh` there.
- **Chrome asks once** whether the page may reach apps on this device (Local Network Access). That is why connecting
  starts with a click.
- **It has to run.** While it's stopped, changes wait in the browser, the save chip says "Connector is off", and they
  go out when it's back.
- gh's default login asks GitHub for `repo`, `read:org` and `gist`, and over HTTPS often `workflow` too. The rules
  pass on only the calls the app makes, but the connector itself holds that key.
- It needs gh 2.40 or newer (`gh auth token --user`). That isn't checked yet; an older gh fails when the browser
  connects. When gh is signed in with a fine-grained key, GitHub sends no scopes header, and the page says the GitHub
  CLI isn't allowed to open private workspaces.

## Before a release

1. Decide the CLAUDE.md rule above, and update the places it lists.
2. Publish `connector/gh-sprawniej` as its own repository, `mikolajpochec/gh-sprawniej` (the name gh needs, and what
   `CONNECTOR_INSTALL` in `src/config.ts` points at), and release it before merging the app. Release only `build.sh`
   builds, named as gh looks for them (`gh-sprawniej-darwin-arm64`, `-darwin-amd64`, `-linux-amd64`,
   `-linux-arm64`, `-windows-amd64.exe`), from CI with a pinned Bun version and build attestations, with protected
   tags, so nobody needs Bun and an install can be checked (`gh attestation verify`). Say what `--pin` means for
   updates: a pinned install doesn't upgrade, so the "update the connector" message has to mention it.
3. `protocol.ts` is then copied into the app. Add a test that fails when the two copies differ, and a protocol version
   in the hello so either side can say the other is too old.
4. Agree how versions may differ. Every API call the app adds needs a rule in the connector first, so release the
   connector before the app that uses the call. Add a test that runs every call in `src/github/api.ts` through
   `rules.ts` across repositories of each kind, so a new call without a rule fails in CI.
5. Start it at login (a LaunchAgent on macOS, a user service on Linux), or people will forget to. Then the Enter key
   for a new link won't reach it; give it another way, and keep pairing links out of its log.
6. Try saving on a throwaway workspace with a real account, and the checks against real GitHub: a workspace's
   `contents/sprawniej.json`, an empty repository's `commits` answering 409, a big tree's `truncated`. So far only a
   made-up GitHub was used.
7. Drive it in real browsers: Chrome's Local Network Access prompt, Edge, Firefox, and two tabs at once. Try opening
   the link on Linux (including a browser installed as a snap) and Windows (PowerShell's input, the path). Only macOS
   was checked. Check that gh sets `GH_PATH` for extensions on each.
8. Pick the version and add the changelog entry. The user guide already has a section.
