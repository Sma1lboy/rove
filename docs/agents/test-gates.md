# Which tests run where

The owner's PRs get two gates: local `bun run pre-pr` and the cloud `unit-gate` check. A suite that is in neither is found broken only on `main` or at release. Add a new suite to this table and to one of those two.

- **pre-pr**: `bun run pre-pr` (fast tier). **--full**: `bun run pre-pr -- --full`.
- **unit-gate**: `unit-gate.yml`, every PR to `main`. "rove" means only when `scripts/pre-pr-rove-tests.mjs` finds rove or harness inputs changed.
- **Next**: `next.yml`, a push to `main` that changes the package.
- **ci.yml**: `main`'s scheduled batch, the dispatch before a release, and other people's PRs.

| Suite | pre-pr | --full | unit-gate | Next | ci.yml |
|---|---|---|---|---|---|
| rove-harness unit (`packages/rove-harness/test`) | yes | yes | yes | yes | yes |
| rove-web, rove-bridge, rove-client, rove-weixin, rove-lark | yes | yes | yes | yes | yes |
| rove-mod-sdk, rove-relay, rove-landing, promo-kit | if touched | if touched | yes | yes | yes |
| rove-desktop | if touched | if touched | no | no | no |
| rove unit (`test:fast`) | affected | yes | rove | yes | yes |
| rove architecture guards (part of rove unit) | yes | yes | rove | yes | yes |
| rove daemon socket (`test:socket`) | affected | yes | rove | yes | yes |
| rove render track, Linux half | no | yes (host OS) | no | no | yes |
| rove render track, macOS ratchet list and PTY half | no | yes on macOS | no | no | yes |
| rove behavior (`test:behavior`) | no | yes | rove | no | yes |
| visual ground truth (`bun run visual`) | no | yes | rove | no | yes |
| built CLI answers `weixin` / `lark` | no | yes | rove | no | yes |
| `web:align` | if rove-web `src` or the check changed | same | no | no | no |
| script tests (`scripts/*.test.mjs`) | yes | yes | no | no | 3 files |
| typecheck | tsgo | tsgo | no | tsc and tsgo | tsc and tsgo |
| lint | yes | yes | no | yes | yes |
| clean Linux install | no | no | no | no | yes |
| Windows harness PTY lifetime | on Windows | on Windows | no | no | yes |

`release.yml` (the tag) repeats rove unit, socket, behavior, render (macOS) and visual; `nightly.yml` does the same. `ios.yml`, `android.yml`, `desktop.yml`, `mod-windows.yml` and `docs-site.yml` have their own path filters; `mod-windows.yml` and `docs-site.yml` also run in `pre-pr` when their paths change (mod acceptance only with `--full` on Windows). `web:shots`, `web:gpu-flicker`, `perf:measure` and `playwright test` without `ROVE_VISUAL` are in no gate.

## What stays off PRs

| Suite | Cost | Why |
|---|---|---|
| render track, Linux half | 8 runners, ~60 s each | green only in the batch's 8 shards: in 2 shards, two tests fail (an outdated engine config row times out; a missing-folder session) |
| rove-desktop | ~1 s | its cookie tests need `node:sqlite`, which the Bun that CI pins (1.3.14) lacks |
| render track, macOS list and PTY half | ~60 s | needs a macOS runner; the account runs 5 at once, and the batch and releases need them |
| clean Linux install | ~80 s | pulls a Docker image; only packaging and dependency changes break it |
| Windows harness PTY lifetime | ~90 s | a Windows runner for two files that also run on Linux and macOS in every gate above |
| behavior, visual, render in local `pre-pr` | behavior ~70 s plus a build on an M-series Mac | the fast tier stays fast; `unit-gate` covers behavior and visual, `--full` runs all three here |
| `web:align` in the cloud | needs a build and Chromium | `pre-pr` already runs it for the paths that can break it |
