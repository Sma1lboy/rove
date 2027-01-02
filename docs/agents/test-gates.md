# Which tests run where

A PR needs one green cloud check, `unit-gate`; then it merges. Before it opens, `bun run pre-pr` runs here. A suite that is in neither is found broken only on `main` or at release. Add a new suite to this table and to one of those two.

- Open a draft while you still push: a draft runs no `unit-gate`, and marking it ready starts it. Push finished work once. Do not start `unit-gate` by hand on a branch that has a PR.
- Do not run `ci.yml` per PR or per group of PRs, and do not make temporary `ci/` branches for it. It runs on `main` every two hours and before a release. A red scheduled run is fixed, or the PR behind it reverted, at once.
- One exception: a PR that changes stored files, upgrades, a protocol or how an engine starts gets one full run by hand before it merges (`gh workflow run ci.yml --ref <branch>`).
- A `[routine]` PR has AI-authored commits, and GitHub's default squash message credits them on `main`. Merge it with `gh pr merge <N> --squash --subject "<title> (#<N>)" --body "<what changed>"`, and check first that the body has no `Co-authored-by: Claude` line.
- A rove unit shard on GitHub that runs longer than 5 minutes is stopped and red. Its log then ends with the tests that had not finished and the processes that were running (`scripts/unit-shard.mjs`). Find the cause there before you rerun it.
- Browser walks: see [below](#browser-walks-on-github).

- **pre-pr**: `bun run pre-pr` (fast tier). **--full**: `bun run pre-pr -- --full`.
- **unit-gate**: `unit-gate.yml`, every PR to `main` that is not a draft. "rove" means only when `scripts/pre-pr-rove-tests.mjs` finds rove or harness inputs changed.
- **Next**: `next.yml`, a push to `main` that changes the package.
- **ci.yml**: `main`'s scheduled batch, the dispatch before a release, and other people's PRs.

| Suite | pre-pr | --full | unit-gate | Next | ci.yml |
|---|---|---|---|---|---|
| rove-harness unit (`packages/rove-harness/test`) | yes | yes | yes | yes | yes |
| rove-web, rove-bridge, rove-client, rove-weixin, rove-lark | yes | yes | yes | yes | yes |
| rove-mod-sdk, rove-relay, rove-landing, promo-kit | if touched | if touched | yes | yes | yes |
| rove-desktop | if touched | if touched | no | no | no |
| rove unit (`test:fast`) | affected | yes | rove | yes | yes |
| rove architecture guards (part of rove unit; they scan every package) | yes | yes | yes | yes | yes |
| rove daemon socket (`test:socket`) | affected | yes | rove | yes | yes |
| rove render track, Linux half | no | yes (host OS) | rove, 2 shards | no | yes, 8 shards |
| rove render track, macOS ratchet list and PTY half | no | yes on macOS | no | no | yes |
| rove behavior (`test:behavior`) | no | yes | rove | no | yes |
| visual ground truth (`bun run visual`) | no | yes | rove | no | yes |
| built CLI answers `weixin` / `lark` | no | yes | rove | no | yes |
| `web:align` | if rove-web `src` or the check changed | same | no | no | no |
| chat open (`e2e:chat-open`) | if a chat's loading code, the demo or the check changed | same | no | no | no |
| bot return on a phone (`e2e:bot-return`) | if the phone list, a group chat, drafts, the demo or the check changed | same | no | no | no |
| bot questions in one card (`e2e:bot-asks`) | if the question cards, the chat message box, the bot panel, the Inbox peek, the demo or the check changed | same | no | no | no |
| question over a running session (`e2e:ask-running`) | if the question cards, the chat's floating status line, the demo or the check changed | same | no | no | no |
| slow or failed question answers (`e2e:ask-delivery`) | if the question cards, `gate.answer`, the gate store or the check changed | same | no | no | no |
| session blocks (`e2e:blocks`) | if the blocks of a session, their storage, `app.tsx`, the native Browser's placement, the shared drag helpers or the check changed | same | no | no | no |
| lines you drag to resize (`e2e:grips`) | if `ResizeGrip`, the sidebar's edge, the dividers between blocks, the frame's classes or the check changed | same | no | no | no |
| Diff toolbar (`e2e:diff-tools`) | if the Diff toolbar, its jumps or the check changed | same | no | no | no |
| publishing in Desktop's browser (`e2e:desktop-publish`) | no | no | no | no | no |
| marking up a page (`e2e:markup`; `e2e:desktop-markup` in Desktop, no visible window) | no | no | no | no | no |
| pages Rove draws for a picture, next to the real screen (`e2e:drawn`) | no | no | no | no | no |
| a page's own view on its block in Desktop (`e2e:desktop-blocks`, no visible window; `desktop.yml` runs it) | no | no | no | no | no |
| sessions outlive a moved or deleted Mac app (`e2e:desktop-app-gone`, `e2e:mac-own-launch`; `desktop-app-gone.yml` runs them) | no | no | no | no | no |
| published versions against newer builds (`e2e:versions`, `e2e:versions-service`; `rove-versions.yml` runs them on Linux, macOS and Windows) | no | no | no | no | no |
| when a bot speaks up by itself (`bot-scenes`, real Claude; by hand for a change to a wake-up text or a bot's rules) | no | no | no | no | no |
| script tests (`scripts/*.test.mjs`) | yes | yes | no | no | 3 files |
| typecheck | tsgo | tsgo | tsc and tsgo | tsc and tsgo | tsc and tsgo |
| lint | yes | yes | yes | yes | yes |
| clean Linux install | no | no | no | no | yes |
| a computer without git (`git-install.yml`: bare Linux containers, Windows with Git removed) | no | no | no | no | no |
| Windows harness PTY lifetime | on Windows | on Windows | no | no | yes |

`release.yml` (the tag) repeats rove unit, socket, behavior, render and visual; `nightly.yml` does the same. Both run the whole render track in one process on macOS, which no other gate does: a test that only passes in its own shard fails there first. `mod-windows.yml` runs the mod acceptance against the checked-out head only. `ios.yml`, `android.yml`, `desktop.yml`, `mod-windows.yml`, `git-install.yml` and `docs-site.yml` have their own path filters; `desktop.yml` runs `e2e:desktop-publish` and `e2e:desktop-markup` on Linux, and you run them by hand (about 90 s and 30 s, no visible window) before a PR that touches `packages/rove-desktop/src/browser`; run the second one also for `packages/rove-web/src/browser/markup`, which does not start that workflow, and `e2e:drawn` (about 30 s) for `packages/rove-web/src/browser/draw`; `mod-windows.yml` and `docs-site.yml` also run in `pre-pr` when their paths change (mod acceptance only with `--full` on Windows). `web:shots`, `web:gpu-flicker`, `e2e:browser-place`, `e2e:files`, `perf:measure` and `playwright test` without `ROVE_VISUAL` are in no gate.

The browser walks (`web:align` and the `e2e:*` ones) open a production build of rove-web, not a dev server. `pre-pr` builds it once per run into that run's own temp directory and every walk of the run opens that copy; a walk started by hand builds its own. No build outlives its run, so a walk never sees an older one. `e2e/web-site.ts` owns this.

The minifier rewrites colours, so a theme can break in the published build alone. Every rove-web build fails when a colour picked with `light-dark()` is left in the finished CSS (`vite.config.ts`). `bun e2e/web-themes.ts` in `packages/rove-harness` then opens the main pages at 1440 and 390 px in both themes, and fails on a colour variable that is the same in both, a large area painted for the other theme, or text with a contrast below 3. Not a `pre-pr` gate.

### Browser walks on GitHub

Start `browser-walks.yml` by hand; nothing else starts it:

```bash
gh workflow run browser-walks.yml -f ref=<full commit> -f only='^docs' -f browser=chromium
```

- A PR gets at most one run: only the walks it touches, in Chromium, once. Do not run the old code to show it red.
- WebKit and the whole list run once, on the commit frozen for a release, with `-f machines=8`.
- `repeat` is only for studying a failure that comes and goes.
- A red walk: find out first whether the product or the script is broken. Fix a broken script at once. If you cannot, take its row out of `walks.tsv` and note it in `TODO.md`. Do not rerun it until it is green. The one exception is a known WebKit crash, below, and the script handles it by itself.

All inputs are optional; with none, every walk runs once, two machines at a time, on the branch you start it from. `machines` raises that up to 8: the account runs 20 jobs at once, and CI and releases need the rest. `ref` picks the commit under test and takes only its full 40-character hash, no branch or tag: only a commit of this repository, never one from an outside pull request, because its code runs on the machine with sudo. The workflow reads CI's browser cache and never writes one. Walks the commit does not have are counted in the summary, and a run where none could start is red. The list of walks comes from the branch the workflow starts on. The list is `packages/rove-harness/e2e/walks.tsv`: a new walk needs a row there, and one row per browser, because a walk that closes one browser and opens another in the same process can lose the second one. Each machine uploads its logs, pictures and the commit it tested. Those are public, so walks use fake data and fake engines only, and the runner's own paths are taken out of the uploaded logs.

A walk's exit code is not enough to pass. `e2e/steps.ts` counts its steps and prints `walk steps: 41 of 41, 0 skipped` when the process ends; every walk calls `step()` in its check function, and `matching()` for a name filter, which fails when nothing matches. The run is red when that line is missing, says 0, falls short of its own plan, or is under the `steps` column of `e2e/walks.tsv`, the least a green run on `main` did. The column is read from the commit under test. Raise it when you add steps; leave it empty for a new walk and the summary lists it as having no floor. A commit from before the counter shows as "old script": neither passed nor failed.

A browser crash does not fail a walk by itself. When a step of the walks that share `e2e/docs/stand.ts` fails, it first asks whether the page's process crashed (`e2e/crash/why-stuck.ts`) and says `THE BROWSER CRASHED`, with the process or the time it was seen, or that the page froze, because Playwright hears of a crash only after the dump is written, up to a minute later. The walk stays red; `crash-noticed` crashes a page on purpose to prove this. The run's summary counts crashes per walk, those without a stack included, and says so when a full disk turned the dumps off and the count cannot be trusted. `crash-<pid>.txt` next to the walk's log names the library and offset of every frame (`scripts/walk-crashes.mjs`). Only that text is uploaded, never the memory dump.

One crash is WebKit's own and not ours to fix: a thread that puts the picture together calls itself without end in Playwright's `webkit-2311` (`webkit-ubuntu-26.04.zip`, WebKit 26.5), seen as `2ec0c90`, `2ec2c8f`, `2ec3afc` in a row in `libWPEWebKit-2.0.so.1`. `KNOWN_CRASH` in `scripts/walk-crashes.mjs` holds the version and the three offsets. A walk that is red because of it runs once more, and the summary says which walk, how many such crashes, and how the second run went. Everything else stays red without a second run: a failed step that is neither a timeout nor a page that went away, another or an unreadable crash behind a failed step, another WebKit version. A second run that fails, or crashes the same way, is red. When Playwright's WebKit is updated the offsets no longer match, so nothing is run again: take `KNOWN_CRASH` out, and put new offsets in only if the crash is still there.

A machine installs its packages and browsers first (`scripts/walks-install.sh`), usually in under a minute. Ubuntu's mirror at Azure sometimes hangs or sends a packet a second. A try stops after 4 minutes for the packages and 2 for the browsers, and there are three; from the second on apt leaves that mirror out. When all fail, the machine is red, and its error and summary say that installing failed and no walk ran.

GitHub's machines have no GPU. There WebKit draws with llvmpipe, which compiles its shaders the moment they are first needed, on the thread that puts the picture together. Rows that are in the page after 0.2 to 0.6 s can then take another 2 s to be drawn: of 56 stacks of that thread, 50 were inside this compiling. So on Linux WebKit `web-doc-long.ts` and `web-doc-view.ts` (`checkFirst` in `e2e/docs/long.ts`) hold their one-second limit against the moment the first rows are in the page and laid out. They log the moment the rows are drawn too, and are red when that takes over five seconds. Chromium, and WebKit on a Mac, are measured until the rows are drawn.

## What stays off PRs

| Suite | Cost | Why |
|---|---|---|
| rove-desktop | ~1 s | its cookie tests need `node:sqlite`, which the Bun that CI pins (1.3.14) lacks |
| render track, macOS list and PTY half | ~60 s | needs a macOS runner; the account runs 5 at once, and the batch and releases need them |
| clean Linux install | ~80 s | pulls a Docker image; only packaging and dependency changes break it |
| Windows harness PTY lifetime | ~90 s | a Windows runner for two files that also run on Linux and macOS in every gate above |
| behavior, visual, render in local `pre-pr` | behavior ~70 s plus a build on an M-series Mac | the fast tier stays fast; `unit-gate` covers behavior and visual, `--full` runs all three here |
| `web:align` in the cloud | needs a build and Chromium | `pre-pr` already runs it for the paths that can break it |

## Render tests share one process

`bun test` runs every file of a shard in one process, so a render test must not depend on what ran before it or on what the machine has installed.

- `test/render/harness.tsx` is a preload in `packages/rove/bunfig.toml`, and that is what makes its per-test teardown run in every file. Bun 1.3.14, which CI pins, binds a hook registered in an imported module to the first file that imports it; newer Bun applies it everywhere, so a laptop does not show the difference. Without the preload every later file left its React trees mounted for the rest of the process, still subscribed to the shared stores and re-rendered by every `act`. The whole track in one process got slower as it went and a different test timed out each night; a `spyOn` of a module export counted calls from another file's tree.
- A mock input that returns a promise (`mockInput.typeText`, `mockMouse.click`) goes inside `await act(async () => …)`, or later files can get empty frames.
- `waitForFrameText` waits 5000 ms by default, which is also bun's test timeout: pass a smaller `timeoutMs` to see the failing frame.
- Render through the harness. Its teardown unmounts the React tree itself, because `renderer.destroy()` puts that off while a renderable is still cleaning up.
- Do not reach a row by counting key presses across a list that loads later. Settings → Engines drops engines that are not installed once its probe returns; the cursor follows its row, and `settings-engine-integration.test.tsx` parks it before the probe lands to pin that.
- A render test that presses a real install or remove action writes where the engine adapters point. `settings-engine-integration.test.tsx` redirects the five engines that read an environment variable; the rest resolve `homedir()`, which Bun fixes at process start, so on a machine with those engines installed that test writes Rove's hooks into their real config.
