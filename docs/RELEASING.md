# Releasing Rove

Rove versioning + changelog are managed with [Changesets](https://github.com/changesets/changesets). The published package is `@sma1lboy/rove` (`packages/rove`). `packages/branding` is `private` and never published.


## The flow

### 1. While working — add a changeset per user-facing change

When you land a change that affects what the published package *does* (a feature, fix, or behaviour change), record it as a changeset:

```bash
bun run changeset
```

This prompts for the bump type (**patch** / **minor** / **major**) and a summary, then writes a `.changeset/<random-name>.md` file. **Commit that file with your change.** Because each change is its own file, two parallel branches never collide on `CHANGELOG.md` the way appending to a shared `[Unreleased]` section did.

- The summary is the **user-facing changelog line** — write it in product voice, present tense ("Add X", "Fix Y", or a short narrative). It lands verbatim under the next release.
- **The summary opens with the clients it is for**: one or more of `[web]` `[tui]` `[ios]` `[android]` `[cli]` `[daemon]`, e.g. `[web][ios] On a phone, …` or `[tui] Press / in the Files pane …`. `[daemon]` is for a change every client sees through the daemon; `[cli]` for `rove` commands and `rove api`. `pre-pr` fails an added changeset without a valid tag (pending ones from before the rule are not checked; `--empty` ones are exempt). `.changeset/changelog.mjs` writes the tags into the changelog line as `**web · ios**` after the PR and commit links, and the clients read them back (`packages/rove-core/src/lib/pure/release-note-clients.ts`): the TUI shows entries for `tui`, `cli` and `daemon` first, the web (and the iOS app, which shows the web) those for `web`, `ios` and `daemon`, both with untagged entries, and the rest fold under one "Also in this release" line that expands.
- **Attribution is automatic.** The changelog generator is `.changeset/changelog.mjs` (`.changeset/config.json`), a wrapper around [`@changesets/changelog-github`](https://github.com/changesets/changesets/tree/main/packages/changelog-github): at `changeset version` time it looks up the commit that ADDED each changeset file, resolves the squash-merged PR and its author via the GitHub API, and writes the entry as `[#PR] [commit] summary — [@author]` (the wrapper moves the mod's `Thanks [@author]! -` preamble to the end of the line). Nothing to do per-changeset. To credit someone other than the PR author (an external reporter, a co-contributor), add `author: @handle` on its own line at the TOP of the changeset summary — the generator consumes that line and thanks the named handle(s) instead. This is also the override lane if a PR were ever authored by a bot account: point `author:` at the human. `pr: #N` and `commit: <sha>` lines are consumed the same way when the auto-detected ones are wrong (e.g. a changeset added in a follow-up commit).
- The API lookup needs a `GITHUB_TOKEN`: the Changesets workflow passes its Actions token; `scripts/release.sh` takes `gh auth token`. No token → `changeset version` fails loudly rather than shipping uncredited entries.
- A pure tooling / docs / CI change that doesn't touch the published package needs **no** changeset. If you want to record "intentionally nothing to release", run `bun run changeset -- --empty`.
- Bump type: default to `patch` for every change, including features and pre-1.0 breaking changes. Use `minor` or `major` only when the maintainer explicitly requests that bump for the change being released.
- The frontmatter must name a **publishable workspace package** — today `"@sma1lboy/rove"` or `"@sma1lboy/rove-mod-sdk"`. Do not copy retired package names from historical changesets.

Validate before committing:

```bash
bun run changeset:check         # all pending changesets
bun run hooks:install           # once per clone — runs the same check on commit
```

Worth the two seconds: the same check (`scripts/check-changeset.mjs`) runs in `pre-pr` and in `pr-gates.yml`. Once a bad package name merges, it checks every pending changeset, so **`pre-pr` on every branch cut from main fails** until someone retargets that line (PR #445, 2026-08-15). The pre-commit hook exists to move that discovery from "everyone else's CI" to "your keyboard".

### 1b. Checking the frozen commit

Pick the commit on `main` that will be released and stop merging. Then start three things at once; none of them waits for another:

1. **The full CI**: `scripts/ci-run-for-sha.sh <commit>`. It prints the run id.
2. **Browser walks** (`browser-walks.yml`): the whole list in Chromium and WebKit, once. PRs run only their own walks in Chromium, so this is where WebKit is checked.
3. **Upgrade and go back**: last stable → this commit → last stable → this commit, in a throwaway home. It uses the package from the CI run in step 1, not the `next` build on npm: the `clean-linux-install` job uploads it as the `rove-package` artifact about two minutes in, long before the run ends (`gh run download <run id> -n rove-package`, kept 7 days). Its version is `X.Y.(Z+1)-next.<CI run number>`, stamped the way `next.yml` does it. That number is not on npm, and `gitHead` in its `package.json` names the commit.

Tag when CI is green and the other two show nothing new that loses data, drops a session, fails to install or fails to open. Anything else goes under known issues or into the next release.

- A red CI job is rerun once. If it passes, or the last release fails the same way, note it and go on.
- A red walk is first compared with the last release. Rerun only the group that was red, not every walk.
- While a release is frozen, GitHub's machines serve it first. Walks for the next release wait until it is out.

### 2. Cutting a release — on demand

**Merging a PR banks its changeset; it does not cut a stable release.** A release happens when someone runs [`changesets.yml`](../.github/workflows/changesets.yml) (Actions → Changesets → Run workflow), and it consumes every changeset banked since the last one. The workflow:

1. Runs the full `ci.yml` suite on main's HEAD and waits for it (`scripts/ci-run-for-sha.sh`: it reuses a run already going for that commit, else dispatches one; a red or cancelled run releases nothing — land the fix and run the workflow again).
2. Runs the same regeneration `release.sh` does (`changeset version` + lockfile refresh + lint:fix), verifies with `bun install --frozen-lockfile` + the lint gate, commits `chore: release — X.Y.Z`, tags it `vX.Y.Z`, and pushes it. PRs may keep merging while the workflow runs: if main moved, the release commit joins it by a merge (`chore: release — X.Y.Z (with main)`), the tag stays on the commit CI passed, and what landed meanwhile keeps its changesets for the next release.
3. Dispatches `release.yml` on the tag (a GITHUB_TOKEN tag push never fires tag triggers — the dispatch is explicit), which re-runs every publish gate from the tag checkout before `npm publish`.

With no pending changesets and a committed but untagged version, the workflow resumes instead: it skips step 1, tags HEAD if the tag is missing, and dispatches `release.yml`. Unlike `release.sh`'s resume mode it does not wait for `ci.yml` first; only `release.yml`'s own gates run.

This used to fire on every push to `main`, which meant ~10 published versions on a busy day: no two users were on the same build, and no released combination of changes had been exercised as a whole before shipping. Batching is the point — the accumulated set is what you decide to release.

Between releases, `main` still ships continuously on the **`next` and nightly channels** (below), so anyone who wants the unbatched stream can opt into it.

### 2b. Cutting a release from your machine

```bash
scripts/release.sh
```

Same pipeline, interactive confirm — this is the usual path when you're at a terminal anyway. Don't run it while the workflow's `tag` job is mid-flight on the same version (both would race to push the same tag; harmless when identical, noisy when not).

> **The one standing direct push.** Development lands on `main` via pull
> requests (AGENTS.md "How work lands on `main`"; skipping one needs the owner's
> word that turn); the `chore: release — X.Y.Z` commit + tag that `release.sh`
> pushes is the one sanctioned direct push — it only consumes changesets that
> already passed their PR's gate (the owner's local `pre-pr`, others' cloud CI).

This first runs the release gate — lint, typecheck, unit tests, build, and the **behavior** suite — and aborts before touching anything if it fails. It is a subset of what `release.yml` makes `publish` wait on (behavior, render-track, visual-ground-truth): the render and visual suites run only in the `ci.yml` wait below, before any tag. A check that only ran in CI after tagging would be discovered by the *tag*, and a tag that fails to publish burns its version number for good. The local gate is a fast-fail, **not the verdict**: it runs on the operator's macOS while CI publishes from ubuntu, and a platform-dependent red (v0.8.66 — a darwin-only code path's test) only shows up on CI. That's why tagging is two-phase (below).

With a green gate, it consumes every pending `.changeset/*.md`:

1. `changeset version` — computes the next version from the pending bump types, rewrites `packages/rove/package.json`, and prepends the collected notes to `CHANGELOG.md` (then deletes the consumed changesets).
2. Runs `bun install`, then `bun install --frozen-lockfile`, so `bun.lock` matches the workspace package versions before the release commit is made.
3. Runs `bun run lint:fix` (Biome `--write` over every path the root lint covers, not only the touched `package.json` / `CHANGELOG.md`) so the generated JSON formatting can't fail the lint gate (Changesets and the release script both reserialize `package.json`, which used to re-expand the single-line `files` array). This step is no longer error-swallowed — a `lint:fix` failure stops the release.
4. Commits `chore: release — X.Y.Z`. **No tag yet.**
5. (After confirming) pushes the release commit to `main`, then **runs the full `ci.yml` suite on it and waits** (`scripts/ci-run-for-sha.sh`) — typecheck-and-test, behavior, render-track, visual-ground-truth on real CI hardware, the same set `release.yml` makes `publish` wait on. Only when it's green does the script tag `vX.Y.Z` and push the tag.

If CI comes back red, **no tag exists and the version number is not burned**: `package.json` on `main` already carries X.Y.Z, so land the fix on `main` (no new changeset needed) and re-run `scripts/release.sh` — with zero pending changesets and an untagged committed version it enters **resume mode**: waits for CI at the fixed HEAD, then tags the same `vX.Y.Z` there. The same resume path covers answering `N` at the push prompt, a CI run cancelled by a newer main push, and any failure of the tag step itself (v0.9.61 hit `fatal: no tag message?` on a machine with `tag.gpgSign = true`, since a signed tag must be annotated — the script now tags with `-a -m`).

The push triggers `.github/workflows/release.yml`, which gates on **lint + typecheck + unit tests (fast + socket) + build**, waits on the same **behavior** suite `ci.yml` runs on main, publishes `@sma1lboy/rove`, and extracts the new `CHANGELOG.md` section as the GitHub release body. The CLI publish is idempotent. npm is the sole distribution channel — standalone binaries were dropped 2026-08-02 (nothing consumed them; `packages/rove/scripts/compile.ts` still builds one locally on demand). The same publish job also piggyback-publishes **`@sma1lboy/rove-mod-sdk`** whenever its independently changeset-versioned version isn't on npm yet. The SDK has no tag of its own; an SDK-only release still rides the next Rove release.

**`@sma1lboy/rove-pty-win32` is published only by running [`publish-pty-win32.yml`](../.github/workflows/publish-pty-win32.yml) by hand; no release, `next` or nightly run publishes it.** It is an empty package (`packages/rove-pty-win32`) marked `"os": ["win32"]` that depends on `node-pty`, so npm and bun install `node-pty` only on Windows. Its version equals the `node-pty` version it pins, and `@sma1lboy/rove` lists that exact version in `optionalDependencies`. Republish only when upgrading `node-pty`: set the same new version in the wrapper's `version` and its `node-pty` dependency, merge that, run `gh workflow run publish-pty-win32.yml` (it skips a version already on npm), then point `@sma1lboy/rove` at it in a follow-up PR. Never name it in a changeset.

The same job translates that section into Simplified Chinese (`scripts/translate-release-notes.mjs`, `claude -p` on the repo's `CLAUDE_CODE_OAUTH_TOKEN`) and attaches it to the release as `release-notes.zh.md`. The update page, What's New and the versions page read that asset when Rove's language is Chinese and fall back to the English body without it. The script rejects a translation that drops a PR reference, a client tag or a backtick span, and the step is `continue-on-error`, so a failed translation never blocks a release. When the asset is missing, the run's summary says so, and the translation step's log has what `claude` printed. To add or redo one by hand: `node scripts/translate-release-notes.mjs en.md release-notes.zh.md && gh release upload vX.Y.Z release-notes.zh.md --clobber`.

After either path, check the registry: `npm view @sma1lboy/rove@X.Y.Z version` (it can lag a few minutes). A tag and a changelog entry do not mean it was published.

## Rove UI — its own button

Rove UI (`packages/rove-ui`) is not on npm. It ships source through a shadcn registry at https://ui.rove.run , so its release is a deploy of `packages/rove-ui-docs`: the site plus the `/r/*.json` files the shadcn CLI reads. Nothing deploys on a push to `main`; what people install changes only when someone runs **Actions → Release Rove UI → Run workflow** (`.github/workflows/release-rove-ui.yml`), or `gh workflow run release-rove-ui.yml`.

The run builds from `main`, deploys to the Vercel project `rove-ui`, checks that `https://ui.rove.run/r/button.json` answers, then tags `rove-ui-vYYYY.MM` and adds a GitHub release that is not marked latest. The version is the month; a second run in the same month gets `YYYY.MM.1`, then `.2`. It needs no changeset and does not touch the CLI's version. Cut one when the owner asks, at most monthly otherwise.

## Style rule — no soft wraps inside bullets or paragraphs

GitHub renders release bodies with GFM's hard-break extension: every single newline inside a list item or paragraph becomes a `<br>`, which makes the release page look like a narrow column broken every ~70 chars. **Write each changeset bullet (and each paragraph) as one long line.** Editors can soft-wrap at display time. KOB-13 has the rationale; the [`changelog-generator`](../.claude/skills/changelog-generator/SKILL.md) skill knows this rule.

## Breaking releases — the reset gate

A release whose state/daemon/session format is incompatible with older installs must be added to `BREAKING_VERSIONS` in [`packages/rove-core/src/version.ts`](../packages/rove-core/src/version.ts) **in the same PR that ships the break** (the version you add is the one about to be released — confirm it against the pending changesets' bump). The changeset summary must say what breaks and that `rove reset` is required.

What the list drives:

- **Boot gate** (`src/cli/reset-gate.ts`): `state.json` remembers the last version that ran; when a launch crosses a `BREAKING_VERSIONS` entry (upgrade *or* downgrade), the TUI/web entrances refuse to start and print the `rove reset` instructions. A completed `rove reset` re-stamps the gate.
- **`rove update` warning**: installing a target across a breaking version prints a heads-up before the script runs; `rove update --list` marks breaking versions.

Worktrees are never part of a reset — the gate's cost to the user is daemon/session teardown (plus the task index only if they choose `--hard`).

## Release channels

Three npm dist-tags of `@sma1lboy/rove`:

| Channel | dist-tag | Published | Version | Gate before publish |
|---|---|---|---|---|
| **stable** | `latest` | by hand only: `changesets.yml` / `scripts/release.sh` | `X.Y.Z` (tagged, `chore: release` commit) | the FULL `ci.yml` suite (behavior, render, visual, cross-OS), then `release.yml` re-runs its gates from the tag |
| **next** | `next` | automatically on every push to `main` that changes the package ([`next.yml`](../.github/workflows/next.yml)) | `X.Y.(Z+1)-next.<run number>` | the fast tier only: lint, typecheck, package and unit tests, build |
| **nightly** | `nightly` | 09:00 UTC daily, if `main` moved ([`nightly.yml`](../.github/workflows/nightly.yml)) | `X.Y.(Z+1)-nightly.<date>` | behavior + render + visual, then lint/typecheck/unit/build |

```mermaid
flowchart LR
  PR[PR merged to main] --> N[next.yml: fast checks] --> NT[(next)]
  PR --> C[banked changeset]
  CRON[09:00 UTC] --> NI[nightly.yml: full gates] --> NG[(nightly)]
  C --> M[owner: changesets.yml / release.sh] --> CI[full ci.yml] --> R[release.yml] --> L[(latest)]
```

`next` and nightly overlap — both publish `main` as an unreviewed prerelease; they differ in latency (minutes vs. a day) and rigor (fast tier vs. the full gates). Nightly was kept deliberately for the users who want the slower, fuller-gated stream.

### The `next` channel

[`next.yml`](../.github/workflows/next.yml) runs on every push to `main` that touches what the package is built from (`packages/rove`, `rove-daemon`, `rove-bridge`, `rove-web`, `rove-harness`, `rove-mod-sdk`, `rove-weixin`, the bundled skill, the voice sidecar, `vendor/opentui`, `vendor/relay-kit`, `bun.lock`); a push that changes only docs, the landing page, the native apps or other workflows starts no run. It runs the fast tier, stamps the version into the checkout (`scripts/next-version.mjs`: the highest pending changeset bump of `@sma1lboy/rove`, else the current version +patch, plus `-next.<run number>`) and publishes to `next`. Runs queue per ref (a running run finishes; only the newest waiting one is kept), and a run publishes nothing once a newer push has changed the package, unless `next` is already 30 minutes old: then it publishes anyway, so a long burst of merges cannot keep `next` from moving. Runs publish in push order, so `next` never moves backwards. The `chore: release` commit pushed with `GITHUB_TOKEN` fires no `next` run. It leaves no commit, never moves `latest`, and publishes only `@sma1lboy/rove`. OpenTUI JS changes in `vendor/opentui` ship bundled inside `@sma1lboy/rove`'s `dist/cli/` on every channel; native Zig library builds publish separately as `@sma1lboy/opentui-rove-*` from `Sma1lboy/opentui-rove`, and CI plus `scripts/release.sh` verify `vendor/opentui` is initialized before installing or building.

Each published build also gets its own entry on the GitHub Releases page: a prerelease tagged `v<version>` (`v0.9.292-next.273`), listing the changesets it adds over the previous build. It is never marked Latest, so the stable releases stay the numbered line and the `next` builds sit between them. The tag is created with `GITHUB_TOKEN`, which fires no workflow, so `release.yml` never runs for it; the landing changelog skips prereleases and the app's release lists take `vX.Y.Z` only. If that step fails the run still passes: the npm publish is what the channel is.

Dry-run the version locally: `node scripts/next-version.mjs 42`.

## The nightly channel

[`nightly.yml`](../.github/workflows/nightly.yml) publishes today's `main` to the npm `nightly` dist-tag every morning (09:00 UTC), behind the same behavior + render + visual gates a release passes. It is less baked by virtue of *what it contains* — unbatched, unreviewed-as-a-set changes — not by skipping verification.

Users opt in and out with the CLI or Settings → General → Updates:

```bash
rove update --next      # every merge to main, fast checks only
rove update --nightly   # install the nightly and follow it
rove update --stable    # go back to stable
rove update             # newest build on the channel you follow
curl -fsSL https://rove.run/install.sh | sh -s -- --nightly   # fresh machine (also --next)
```

The channel an install follows is state.json `update.channel` (`src/state/prefs/update-channel.ts`), written when Settings picks a channel and after an install of a picked channel succeeds (`rove update --next`). Unset, it falls back to the running build: a nightly carries a `-nightly.<date>` tail and a next build a `-next.<N>` tail, so `channelOf()` reports `nightly` / `next`. The update check, the Update page, Settings' check button and a bare `rove update` all resolve against that one value, so none of them can offer one channel and install another.

**Stable releases need the owner.** A stable release is cut only when the owner asks for one in that conversation (`changesets.yml` or `release.sh`); nothing in CI cuts one on its own. `next` and the nightly are the only automatic publishes.

Three properties worth knowing before changing any of this:

- **A nightly leaves no tag and no commit.** Its version (`X.Y.(Z+1)-nightly.<date>`) exists only inside the workflow's checkout, so the changeset ledger is untouched and tomorrow's real release still computes its number as if nightlies never happened.
- **`latest` never moves.** `npm i @sma1lboy/rove` and every existing install keep resolving to the stable line.
- **A nightly sorts *below* the release it anticipates** (semver §11), which is what you want: when `X.Y.(Z+1)` really ships, every nightly of it is older, so nightly users roll forward onto the stable build instead of being stranded above it.

That ordering is why `isNewerSemver` compares prerelease tails while `compareSemver` deliberately does not — see the note on each in [`src/version.ts`](../packages/rove-core/src/version.ts). The split is load-bearing in both directions: without the tail, consecutive nightlies compare equal and nightly users never see an update; with the tail in `compareSemver`, a nightly carrying a breaking change would stop tripping the `rove reset` boot gate.

## Prereleases

A prerelease tag (`v0.7.0-experimental.0`) publishes to an npm dist-tag named after the prerelease identifier (`experimental`), so `latest` stays on the stable line while testers opt in with `npm i @sma1lboy/rove@experimental`. Use Changesets' [prerelease mode](https://github.com/changesets/changesets/blob/main/docs/prereleases.md) (`changeset pre enter experimental` … `changeset pre exit`) to generate those versions.

This is the manual, one-off cousin of the nightly channel: same dist-tag mechanism, but tagged and versioned through `main` rather than cut daily into a throwaway tree.
