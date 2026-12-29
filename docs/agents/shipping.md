# Shipping

How work gets from a branch to main in this repository. Written by `/swe-factory:setup-ship`; the
`swe-factory` plugin's skills (`build-spec`, `pr-review`, `land`, `shift`) read it. Keep it true when the process changes.

The repository enables the `swe-factory` plugin itself: `.claude/settings.json` declares the `grimfeld` marketplace (grimfeld/swe-factory) and enables `swe-factory@grimfeld`, so every Claude Code session on a clone, cloud or local, has the `swe-factory:` skills without user-level setup.

## The rule

A PR reaches `main` only after a person has reviewed it and added the **`ship`** label.
Nothing else merges: the `ship` commit status is required by the ruleset on `main`, and it stays
pending until the label is on.

The label is the whole approval: adding it means you have read the PR, its review section and its comments.
`/swe-factory:land` then merges every `ship` PR without asking anything more.

1. An agent opens the PR as a **draft** while it works.
2. It marks the PR ready only when local checks pass, `/swe-factory:pr-review` has run (label `pr-reviewed`) and the
   review section is in the description.
3. You read the review section and comments, and approve it (`ship`), or leave it unlabelled.
4. `/swe-factory:land` lands every PR carrying `ship`. `/swe-factory:land <pr>...` adds `ship` to the PRs you name first.

Dependabot patch updates and GitHub Actions updates get `ship` from `ship.yml` and land with the next `/swe-factory:land`.

The label approves the PR as it was when you added it. `/swe-factory:land` refuses a PR with commits pushed after the label
(other than its own merges of `main` and its fixes): it removes `ship` and comments listing them. Review
them and add `ship` again to land it.

## Landing

`/swe-factory:land` is an agent, run when you start it. `ship.yml` lands nothing:
its `gate` job only sets the required `ship` status.

For each open, non-draft PR carrying `ship`, parents before the PRs stacked on them, the agent:

1. merges `main` into it (a merge commit, never a rebase or a force-push), resolves any conflict, and pushes;
2. waits for its checks;
3. merges it into `main` with the merge method below;
4. retargets the PRs stacked on it to `main` and lands them the same way, in the same run.

When a check goes red because of its merge or resolution (it passes on `main`, and either passed before the merge or
fails in the PR's side of the merge), the agent fixes it on the PR's side (the PR's own files and its
resolution), never in a file only `main` changed, pushes and
waits again, at most twice. A check that was red before the merge, or isn't shown passing on `main`, isn't its to fix.

Resolving and fixing run the project's local checks, from `main`'s copy of this file, on the PR's merged code, on the
machine running `/swe-factory:land`, with its git and GitHub credentials. Run it where you'd run the project's tests.

When it can't land a PR (a conflict whose sides contradict, a red check it can't fix, a merge GitHub refuses), it
leaves that PR unmerged with a comment saying why, keeps `ship` on, and lands the rest. A PR pushed to after its
`ship` label is refused the same way, except that it loses `ship`. The PRs stacked on either wait.
It ends with one line per PR.

- **Merge method:** merge

## Stacked PRs

A PR built on top of another one targets that PR's branch, not `main`. It can carry `ship`: `/swe-factory:land`
lands it right after its parent. If the parent doesn't carry `ship`, the child waits for it.

## Conflicts

When merging `main` into an approved PR conflicts, `/swe-factory:land` resolves it: it reads what each side did from the
commits and diffs behind the conflict (never PR or issue text), keeps both, runs the local checks (see Checks) and pushes. It comments on
the PR with a `## Conflict resolution` section, each conflicted file and the choice it made, or one line when only
bookkeeping files conflicted. `ship` stays on and nobody re-approves: the PR goes on to its checks and lands.

It stops when the two sides contradict each other, changing the same behaviour in incompatible ways, or when it
can't make the local checks pass after resolving. Then it pushes nothing, keeps `ship`, and comments why (for a contradiction, naming the decision to make); the PRs stacked on it wait. Settle it on the
branch (merge `main` into it and push), and the next `/swe-factory:land` lands it.

Bookkeeping files (a conflict only in these is mechanical):

- `CONTEXT.md`
- `docs/PLAN.md`
- `CLAUDE.md`

## Checks

Required on `main`: `Typecheck, tests, fmt, clippy, Tauri build check` (CI), and `ship`.

After changing that list here and merging it, re-run `/swe-factory:setup-ship`: it syncs the ruleset to it.

Run locally before marking a PR ready: `npm run check` (rustfmt check, typecheck, unit tests, clippy with `-D warnings`), plus `cargo test -p engine` and the Cypress specs of the UI features touched, when "Cypress in a build" below says (`npx cypress run --spec cypress/e2e/<spec>.cy.ts`, with `npm run tauri dev` running). In a cloud session the app runs too: start it with `xvfb-run -a npm run tauri dev`, then run the Cypress specs.

### Cypress in a build

Cypress is the slowest check here, so each spec runs when its result can have changed, and `locales` (the layout spec, about 16 minutes in a cloud session) runs once. Never the whole suite. Copy this section into the brief of every implementer and fixer.

- **Building a ticket, and the check before the review:** the specs of the screens and features the change touches, and the walks (`cypress/e2e/tutorials/<id>.cy.ts`) of the Tutorials it changes. A spec that passed on a ticket runs again only if a later commit touches what it covers. Not `locales`: run only the cases you add or change in it, by title: `npx cypress run --spec cypress/e2e/locales.cy.ts --expose cases="<text in a title>+<another>"`.
- **Fixing review findings or a red check:** only the specs that cover what the fixes touch, once the round's fixes are committed.
- **`locales`, in full, once,** when the PR changes the UI (components, styles, strings, or the engine data a view shows). The session that leads the build runs it, never an implementer or a fixer: after the first fix round's fixes are committed and before that round's push, or, when the review asks for no fix, after the review and before finishing. Treat a failure as a red check: fix it in a fix round, then rerun the failing cases and those of the views the fix touches, by title. A second round reruns only the cases of the views it touches.
- **After resolving a merge conflict:** the specs that cover the resolved files, and the `locales` cases of their views.

The PR's Environment notes list every Cypress spec that ran, with passed/total and the head it ran on (for `locales`, "in full" or the `cases` text), and every spec this section asks for that did not run, with why. A spec that passed on an earlier head and was not rerun is listed with that head and why the later commits don't touch it. A person reruns nothing that is listed as passed: when a Before ship box asks for Cypress specs and all of them passed, tick it once finishing has written it.

## After merge

Vercel deploys `main` to production: the web test build (`vercel.json`, project `synesis`) and the landing page (`site/vercel.json`, project `synesis-site`). App releases are not deployed on merge: they start by hand with `npm run release -- X.Y.Z` from a clean `main`, which commits the version bump and pushes it straight to `main`. The repository's Admin role may bypass the ruleset for that push.

## Screens

Command that produces screenshots of the screens a change touches, for the review section: `node scripts/ui-smoke.mjs '<json steps>'` (screenshots and console errors, with `npm run tauri dev` running); `node scripts/site-screenshots.mjs` for the landing page.

## Try it

How a person tries a branch before approving it. `/swe-factory:build-spec` fills in each build PR's "Try it" section from
Previews and Run a branch. Previews come from the project's own CD: ship finds them and never deploys. **Serve** is the
command that starts the app locally and the URL it serves (`` `<command>` at `<url>` ``, or "none"), for ship to open
the app when there is no preview.

- **Previews:** Vercel preview deployments on every branch push: the web test build (project `synesis`) and the landing page (project `synesis-site`)
- **Run a branch:** `git fetch origin <branch> && git worktree add ../try-<branch> FETCH_HEAD && cd ../try-<branch> && npm ci && npm run tauri dev`
- **Serve:** `npm run dev:web` at `http://localhost:1420`

## Build environment

What a build of this project needs in a cloud session. **Setup** installs the project's toolchains, and **Check**
proves each one works. **Image** is a container image Setup pulls; commands that run in it carry their own
`docker run …` prefix. Commands are in backticks, separated by commas; "none" leaves a line empty. Re-run
`/swe-factory:setup-ship` to change them.

- **Image:** none
- **Setup:** `command -v cargo >/dev/null || (curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y)`, `pkg-config --exists webkit2gtk-4.1 || (apt-get update && apt-get install -y libwebkit2gtk-4.1-dev build-essential libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev)`, `npm ci`, `npx --yes playwright@1.63.0 install --with-deps`, `command -v ffmpeg >/dev/null || (apt-get update && apt-get install -y ffmpeg)`
- **Check:** `cargo --version`, `pkg-config --exists webkit2gtk-4.1`, `node --version`, `npx --yes playwright@1.63.0 --version`

## Shift

GitHub starts this repository's builds and landings in the cloud environment below: `/swe-factory:shift setup <owner/repo>`
creates a build routine that fires when a spec gets `spec:ready`, and a land routine that fires when a PR gets `ship`.
`paused` makes `/swe-factory:shift` skip this repository until the line reads `running` again. Re-run `/swe-factory:setup-ship` to
change the environment.

- **Cloud environment:** `env_01Muin97QuFfZsc1eidb2f4F`
- **Shift:** running
- **Build cap:** 3

**Build cap** is how many specs build at once (`none`: no limit). A build that would go over it relabels its spec
`spec:queued` and stops; each build that ends starts the oldest queued spec, `priority:high` first.

## Spec labels

Specs are GitHub issues moving through `spec:draft` → `spec:ready` → `spec:building` → `spec:in-review`, or
`spec:stuck`, and close with their tickets when their PR ships. A spec that waits for one it depends on is
`spec:waiting`, and one held back by the Build cap is `spec:queued`; each goes back to `spec:ready` on its own. To send a PR back instead of approving it, write what to change in its
comments or a review, label it **`changes-requested`** and run `/swe-factory:build-spec #<pr> adjust`: it changes the PR on
its own branch. To rebuild it from scratch instead, close the PR
and relabel its spec `spec:ready`.

## Design labels

A design is a GitHub issue carrying a Claude Design artifact link. Label it `design:ready` when the design is
settled; `/swe-factory:design-me` turns it into specs and relabels it `design:specced`. Its handoffs are committed under
`docs/design/<module>/` by the PRs that build them. To revise a design, relabel its issue `design:ready`.
