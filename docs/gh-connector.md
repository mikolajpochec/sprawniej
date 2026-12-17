# The GitHub CLI connector

An alternative to GitHub keys for people who already use `gh`. Status is a working prototype on a branch, not released.

A small program on the person's computer, installed as a `gh` extension, sits between the Sprawniej page and GitHub.
It adds the GitHub CLI's own key to each request. The page never sees that key, and there is no key to make, paste
or renew. GitHub keys keep working as before, and the files in a workspace don't change.

```
Sprawniej page  --->  connector on 127.0.0.1:47615  --->  api.github.com
 signs requests        checks page, signature,            sees gh's key
 checks answers        request, workspace; signs answers
```

## Using it

```sh
gh sprawniej            # starts it; the first time it opens Sprawniej to connect the browser
gh sprawniej forget     # disconnects every browser, also while it runs
```

From this repository, `gh extension install .` inside `connector/gh-sprawniej` installs it (needs Bun). For a local
build of the app, start it with `gh sprawniej --app http://localhost:5173/`. A development build accepts a link to
any port (`--port`); the published app only to 47615.

## How a browser is connected

1. `gh sprawniej` opens `#/connect/47615/<code>`. The code connects as the account gh used when it was made and works
   once, for ten minutes. Wrong tries don't end it (it is 32 random bytes; a limit would only let anything on the
   computer stop people from connecting). The link never goes into a program's arguments, where other
   people on the computer could read it (`open.ts`): macOS gets it through AppleScript's input, Windows through
   PowerShell's, Linux opens a page only the person can read, which moves on to the link.
2. The person presses Connect. The page trades the code for a random secret of its own, and the terminal prints
   "A browser connected as @login".
3. The browser keeps `connector:<port>:<secret>` where the GitHub key would be (`token` in the session). `request` in
   `src/github/api.ts` sees the prefix and asks the connector instead of GitHub. Nothing else in the app changes.

From then on the secret never travels (`protocol.ts`, shared by both sides):

1. **Hello.** Before anything else the page sends `POST /hello` with the pairing's id and a fresh nonce. The
   connector answers with `boot`, a random value made when it started, and an HMAC of nonce and boot under the
   secret. The page sends nothing more until that checks out, and greets again before anything sent more than a
   second later, so a program that takes the port after the connector stopped hears only a hello.
2. **Requests.** Each one is signed with a session key, `HMAC(secret, boot)`: the time, a nonce, the method, the
   address, the headers passed on to GitHub (`Accept`, `Content-Type`, `If-None-Match`, `X-GitHub-Api-Version`) and
   a hash of the body. The connector refuses a signature that is wrong, more than a minute off, used before, or made
   for an earlier start of it. Checking the nonce and noting it happen in one step, so copies sent at once can't
   both get in. It reads a body only once it knows the pairing.
3. **Answers.** Each carries an HMAC under the session key over the nonce, status, the headers the page reads and the
   body, and the page believes no answer without it.

Two unsigned answers are allowed. "Not connected" (401, an unknown pairing) can only lead to connecting again.
"Say hello again" (409) makes the page drop the boot it knew, greet again and sign the request once more; a second
one in a row reads as a stopped connector. Restarting the connector therefore needs nothing from the person.

A browser unused for 30 days is forgotten. Signing out of Sprawniej, connecting again, "Not now" after a half done
connect, and "Use a GitHub key instead" tell the connector to forget the old one.

## What keeps it safe

- It listens on 127.0.0.1 only and checks the `Host` header, so a web address pointed at this computer gets nothing.
  It answers browsers only on Sprawniej's origin (other programs can send any `Origin`, so this binds browsers only).
- A program that takes the port while the connector is off gets only a hello, which shows nothing it can use, and
  can't answer in a way the page believes. The page treats it like a stopped connector: changes wait, unseen.
- It passes on only the requests the app makes, each with the exact body the app sends, rebuilt from what was
  checked (`rules.ts`). A request with a query string other than paging on a read is refused.
- Everything that reads inside a repository or writes to it is for Sprawniej workspaces only: a repository with
  `sprawniej.json` at the top (reading also works on an empty one). The first file only goes into an empty one.
- Files are plain files with ordinary names; folders, links, executables and any path with a `.github` or `.git`
  folder in it are refused, and a branch only moves to a version whose top GitHub lists in full (`truncated: false`)
  with no `.github` folder. Saves never force.
- Collaborators are added only with "push". Nothing about organization members, teams or moving a workspace is
  passed on, as the app doesn't do those.
- GraphQL accepts only the two queries the app sends, word for word, about a workspace.
- GitHub's short-lived clone key (`temp_clone_token`) is taken out of every answer that names it, however deep and
  whatever type the answer claims. An answer that names it and can't be read is not passed on.
- A browser keeps the account it was connected as, so `gh auth switch` can't make someone save as another person.
  The page also checks that the account GitHub names is the one already signed in.
- `gh sprawniej` moves to its own folder and runs Bun with `--no-env-file --config=/dev/null` and its own
  `tsconfig.json`, so a `bunfig.toml`, `.env` or `tsconfig.json` in the folder it is started from has no effect. The
  program then moves to the home folder, and finds `gh` and the link opener by full path (`GH_PATH` from gh, or an
  absolute folder on `PATH`), never in the folder it was started from. The release build (`build.sh`) turns the
  config files off too.
- `--app` over plain http works only for localhost.
- `GH_TOKEN` and `GITHUB_TOKEN` are not passed to gh. gh's key is remembered in memory for a minute at most.
- Pairings are in `~/.config/sprawniej-connector/browsers.json`. Loading makes the folder and file readable by the
  person only, saving goes through a fresh file so a planted link isn't followed (and removes it if the save fails),
  and `forget` removes half written copies too. A damaged file means browsers connect again; it never crashes the
  connector.

What it doesn't solve:
- While connected, the page can still read every workspace and change them as the app does, and see the names of
  all repositories and organizations and the basic details of any repository it can see.
- **Collaborators.** The page can add any account as a collaborator with push access to a workspace the person can
  administer. That account can then push anything, `.github` workflows included, outside the connector. The app needs
  this call to invite teammates, so it stays; a page that misuses the connection could use it to hand a workspace to
  someone. The same holds for a GitHub key today.
- It accepts any repository invitation sent to the person, moves any branch of a workspace (not only the default),
  and author name and email in a commit are free text, as with a key.
- Every page on `mikolajpochec.github.io` shares one origin, so another project published there could use the
  connection (the same goes for keys kept in the browser today). Chrome's permission to reach this computer is also
  per origin. An address of its own for Sprawniej fixes both.
- The pairings file holds the secrets, because the connector needs them to check signatures. Programs running as the
  same person can read it, as they can ask `gh` for its key anyway.
- Someone on the same computer who holds the port while the connector is off can send a link that pairs the browser
  with their own program, if the person presses Connect. The connect screen says to press it only right after
  starting `gh sprawniej`.
- An older version of the app open in another tab doesn't know the connector. It says the key stopped working, and
  it sends `connector:…` to GitHub as if it were a key (GitHub refuses it; the secret is useless away from this
  computer, and without a hello it signs nothing).

## Limits

- **Safari doesn't work.** It blocks an https page from calling http://127.0.0.1 (WebKit bug 171934, still open when
  checked 2026-12-16). Phones don't work either, as there is no `gh` there.
- **Chrome asks once** whether the page may reach apps on this device (Local Network Access). That is why connecting
  starts with a click.
- **It has to run.** While it's stopped, changes wait in the browser, the save chip says "Connector is off", and they
  go out when it's back.
- gh's default login asks GitHub for `repo`, `read:org` and `gist`, and over HTTPS often `workflow` too. The rules
  keep all but the workspace calls away from the page, but the connector itself holds that key.
- It needs gh 2.40 or newer (`gh auth token --user`).

## Before a release

1. Decide whether this fits "GitHub keys only, no proxy server" in CLAUDE.md, and reword that rule if it does. Add
   `connector/` to the code map there.
2. Publish `connector/gh-sprawniej` as its own repository, `mikolajpochec/gh-sprawniej` (the name gh needs, and what
   `CONNECTOR_INSTALL` in `src/config.ts` points at). Release only `build.sh` builds, named as gh looks for them
   (`gh-sprawniej-darwin-arm64`, `-darwin-amd64`, `-linux-amd64`, `-linux-arm64`, `-windows-amd64.exe`), from CI with
   build attestations, with protected tags, so nobody needs Bun and an install can be checked
   (`gh attestation verify`, `--pin`).
3. `protocol.ts` is then copied into the app. Add a test that fails when the two copies differ.
4. Agree how versions may differ. Every API call the app adds needs a rule in the connector first, so release the
   connector before the app that uses the call, and let the app tell "update the connector" from "refused" (it
   already says so for `refused`).
5. Start it at login (a LaunchAgent on macOS, a user service on Linux), or people will forget to. Then the Enter key
   for a new link won't reach it; give it another way, and keep pairing links out of its log.
6. Try saving on a throwaway workspace with a real account, and the checks against real GitHub: a workspace's
   `contents/sprawniej.json`, an empty repository's `commits` answering 409, a big tree's `truncated`. So far only a
   made-up GitHub was used.
7. Try opening the link on Linux (including a browser installed as a snap) and Windows (PowerShell's input, the
   path). Only macOS was checked. Check that gh sets `GH_PATH` for extensions on each.
8. Pick the version, add the changelog entry, and a section in `docs/user-guide.md`.
