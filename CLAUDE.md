# Sprawniej: working rules

Sprawniej is our internal tool for planning and tracking work: issues, teams, projects and views with emojis, in a
list or on a board. It is a
static web app (GitHub Pages). **The workspace is a GitHub repo**: every issue, comment and view is a small file
in it, and the app saves by committing and pushing. There is no server of our own. Sign-in goes through the GitHub
CLI, by a small connector on each person's computer (`connector/gh-sprawniej`), with a classic GitHub token as the
fallback where it can't run (phones, Safari). Either way your GitHub account is your Sprawniej account.

Read before changing things:
- [docs/architecture.md](docs/architecture.md): how the pieces fit, how saving and syncing work, merge rules
- [docs/data-format.md](docs/data-format.md): every file in a workspace repo
- [docs/design.md](docs/design.md): how screens should look
- [docs/linear-import.md](docs/linear-import.md): what the Linear import brings over
- [docs/user-guide.md](docs/user-guide.md): the guide for teammates (also the in-app Help page)
- [docs/gh-connector.md](docs/gh-connector.md): how the GitHub CLI connector works, what it lets through and why
- [docs/connector-setup.md](docs/connector-setup.md): setting the connector up, for teammates (linked from the app)

## Golden rules
- **No Save buttons, ever.** Every change saves by itself. If something seems to need one, it needs auto-save instead.
- **Every change goes through `src/data/actions.ts`.** Components never write files, call git or set the data store
  themselves. One path means "always saved" stays true.
- **One file per thing, one writer per file where we can.** That is what keeps merges painless. A new kind of data
  gets its own folder of small files, not a field in a shared file.
  The one exception is the archive: archived issues are packed into one file per team and month, read only when
  needed, so old work doesn't slow anything down (docs/architecture.md, "Archive").
- **The repo format is a promise.** Changing what a file means or where it lives is a MAJOR release with a migration.
  Unknown fields must survive a read and write (schemas use `.passthrough()`).
- **Every format change is backwards compatible.** Older versions of the app stay open for days (an update waits
  until the person clicks Update or closes every tab) and read and write the same repo. So:
  - Only add optional fields, files or folders; never put a value in an existing field that an older schema
    rejects. An older version skips a file it can't read, and when it rewrites an archive month file it drops the
    lines it can't read: that loses data.
  - When a field needs a new kind of value, write a value older versions understand there and the new one in a new
    field next to it (see the stand-in statuses: `status: canceled` + `customStatus`, in `src/data/files.ts`).
  - An older version editing and saving must not lose what a newer one wrote, and its own edits must win where they
    conflict.
  - Before releasing a format change, run the old (`main`) and new builds side by side on a throwaway workspace,
    edit from the old one, and check the new one still sees everything (docs/architecture.md, "Older versions").
- **Statuses work like Linear's** (`src/model/status.ts`). Priorities, the built-in status ids and the categories
  (Triage, Backlog, Unstarted, Started, Completed, Canceled, Duplicate) are fixed; there are no custom categories and a
  status never changes category. Each team has a workflow: built-in statuses (renamed or reordered for everyone in
  `builtin-statuses/`, left out per team with `hiddenIn`), statuses of the workspace's own (`statuses/`, per team), a
  default status, triage and automations (in `team.json`). The Linear import brings all of it.
- **Classic tokens only.** No fine-grained tokens, no OAuth app, no proxy server. The one exception is the GitHub CLI
  connector (`connector/gh-sprawniej`, see [docs/gh-connector.md](docs/gh-connector.md)). It is a proxy that runs only
  on the person's own computer and uses the GitHub CLI's own sign-in, so there is still no server and no OAuth app of
  ours.
- **No agents or AI features.**

## Code map
`src/app` frame and routes · `src/model` schemas and statuses · `src/data` store, selectors, actions ·
`src/features/<area>` screens · `src/components` small shared pieces · `src/ui` shadcn components (generated with
`bunx --bun shadcn@latest add <name>`; fix the `cn` import to `@/lib/utils` after adding) · `src/github` every call to
GitHub (straight with a key, or through the connector in `src/github/connector.ts`) · `src/sync` the local copy, saving,
pulling and merging · `src/session.ts` who is signed in · `connector/gh-sprawniej` the GitHub CLI connector, a `gh`
extension in its own repository (`mikolajpochec/gh-sprawniej`), included as a git submodule. Clone with
`--recurse-submodules` (or run `git submodule update --init`). The app imports `@connector/protocol.ts`; the
connector's own tests and checks run in its repository, and `tests/connector.test.ts` here tests the page talking to
it, with its fake GitHub (`@connector/tests/harness.ts`). A change to the connector is a commit there first, then a
commit here that moves the submodule to it.

## Releasing
`main` deploys to GitHub Pages and **real people use it**.
- Work on a branch (`git switch -c feat/<name>`); push to `main` only a complete, tested feature.
- Before merging: `bunx tsc -b`, `bun test`, `bun run lint`, `bun run build`, and drive the real flow in a browser.
- Every merge into `main` is a release. Pick the version bump in `src/version.ts` **before** merging, add an entry at
  the top of `CHANGELOG` there (date = the day it ships), mirror the version in `package.json`, and run
  `bun scripts/changelog.ts`. Notes are for the people using Sprawniej ("Drag issues between columns"), not commit titles.
  - PATCH: fixes, wording, speed. Nothing new to learn.
  - MINOR: a new feature, or a visible change to how something works.
  - MAJOR: the repo format changes, or people's habits break.
- Source-only work (docs, tests, invisible refactors) doesn't bump anything.
- **The connector goes first.** It passes on only the calls the app makes (`connector/gh-sprawniej/rules.ts`). A new
  call to GitHub, a call with other parameters or body, or a new top folder in a workspace (`OURS`) needs a rule in the
  connector and a connector release (a `v*` tag in `mikolajpochec/gh-sprawniej`) before the app that uses it is
  merged, or people's saves get refused. Point the submodule at the released commit (docs/gh-connector.md, "Before a
  release").

## Commits
Title line only, plain words. No AI attribution trailers.

## Testing
- `bun test` for logic (`tests/`): selectors, merging, ordering, import mapping. Keep logic in plain functions so it can be tested.
  It runs only `tests/` (`bunfig.toml`); the connector's own tests run with `bun test` inside `connector/gh-sprawniej`.
- Browser checks: **never drive the user's own Chrome.** Use a private headless browser: `bun add playwright-core`
  in a scratch folder, `chromium.launchPersistentContext('<scratch>/profile', { channel: 'chrome', headless: true,
  serviceWorkers: 'block' })` against `bunx vite preview --port 5299` of a fresh `bun run build`. Blocking the
  service worker stops the PWA cache from serving an older build.
- Browser checks sign in **through the connector**, as people do. Run this checkout's connector on a port of its own
  with throwaway settings, never the user's own (port 47615, `~/.config/sprawniej-connector`), and always with
  `--no-open`, so it never opens the user's browser:
  `XDG_CONFIG_HOME=<scratch>/cfg bun connector/gh-sprawniej/main.ts --no-open --port 47617 --app http://localhost:5299/`.
  It starts in the background and prints a link. A built app talks only to port 47615, so the test browser sends
  `http://127.0.0.1:47615/*` on to the test port (`context.route`, keeping `Host` and `Content-Length`), and opens the
  link with 47615 in it. Stop it afterwards with the same `XDG_CONFIG_HOME` and `main.ts stop --port 47617`.
- A GitHub key is still the fallback (phones, Safari). When a change touches signing in, check it with a key too.
- Two people at once: two origins (ports 5298 and 5297) have separate storage. Two tabs on the same origin share
  one leader (docs/architecture.md, "Several tabs"); test both. Each person gets a connector of their own (its own
  port, `--app` and `XDG_CONFIG_HOME`). A link connects the account gh uses when it is made, so sign gh in to both
  test accounts (`gh auth login` twice) and `gh auth switch` before making each link.
- Sync tests use a throwaway repo, never a real team's workspace.
- `window.sprawniej` has `data` (the store), `actions` (everything a person can do) and `sync` (`status`, `workspace()`),
  so a script can drive and check the app without clicking through every screen. Call `sync.workspace().syncNow()` to
  sync at once instead of waiting 30 s (in a follower tab it asks the leader, which skips checks closer than 5 s apart).
- Never write a GitHub key into a file (scripts, `.env`, the repo). Pass it as an environment variable for one command.
  The connector needs none, it uses gh's own sign-in.

## Design
Follow [docs/design.md](docs/design.md). Use a shadcn component before writing a new one. Bright colours are only for
meaning (statuses, priorities, labels); everything else is neutral grey.

## Writing
- Simple, friendly words everywhere: UI, docs, changelog. Many teammates are not technical.
- **Don't compare Sprawniej to other products** ("like in Linear") in the app, the user guide or the README. It is
  its own tool and should explain itself. The one exception is the Linear import, which has to name what it imports from.
- **No em dashes** anywhere. Use a comma, colon, parentheses or a new sentence.
- Screens that teammates see never say commit, push, pull, merge, repo or token. Say "saved", "updated with your
  teammates' changes", "where your workspace is stored", "GitHub key".
- Every new feature updates `docs/user-guide.md` and gives its empty list a helpful empty state (what goes here + one button).
