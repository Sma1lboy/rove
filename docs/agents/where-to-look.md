# Where to look

Open the file in the second column first. What each package is for: [ARCHITECTURE](../ARCHITECTURE.md) section 2.

An import path is the file path without `src/`: `@sma1lboy/rove-core/engine/core/registry.ts` is `packages/rove-core/src/engine/core/registry.ts`.

## Daemon, CLI, sessions

| To change | Start at |
| --- | --- |
| What a daemon request does (`task.create`, `pr.*`, `gates.*`) | `packages/rove-daemon/src/daemon/handlers/<task, worktree, session, work or service>/`: one `handlers-*.ts` per family, joined in `handlers.ts` |
| The request names and payload types | `packages/rove-daemon/src/daemon/contracts/protocol.ts` |
| Flags and help of a `rove api` verb | `packages/rove-api/src/cli/api/verbs/`; what it does is in `packages/rove-api/src/cli/api/handlers/`, in the same five folders |
| Another `rove` subcommand | `packages/rove/src/cli/index-commands.ts` maps the word to its file |
| Creating, moving, deleting a session | `packages/rove-core/src/orchestrator/core.ts` |
| Worktrees; landing a branch | `packages/rove-core/src/orchestrator/worktree/`; `packages/rove-core/src/orchestrator/land.ts` |
| The process that keeps terminals alive | `packages/rove-daemon/src/daemon/pty/pty-host.ts` |
| Working / waiting / done for a session | `packages/rove-daemon/src/daemon/activity/activity-registry.ts` |
| Routines | `packages/rove-daemon/src/daemon/automations/automation-runner.ts` |
| PR status and checks | `packages/rove-daemon/src/daemon/pr/pr-status-collector.ts` |
| Other machines over SSH | `packages/rove-core/src/machines/` |
| Settings saved on disk | `packages/rove-core/src/state/store.ts`; one setting's key and default: `packages/rove-core/src/state/prefs/` |
| Saved projects, their init script, worktree location | `packages/rove-core/src/state/repos/` |
| Mods: manifest, install, running them | `packages/rove-daemon/src/mods/` |

## Engines

| To change | Start at |
| --- | --- |
| One engine's hooks, history, trust, screen reading | `packages/rove-core/src/engine/adapters/`: one folder per engine, named `codex-local`, `claude-code-local` and so on, with the same file names (`hook-adapter.ts`, `history.ts`, `trust.ts`, `screen.ts`) |
| The list of engines and what each can do | `packages/rove-core/src/engine/core/builtin-engines.ts`, `packages/rove-core/src/engine/core/contrib-engine-specs.ts` |
| The command line an engine starts with | `packages/rove-core/src/engine/session/session-launch.ts` |
| Model and account routing | `packages/rove-core/src/engine/routing/` |

## Web client

| To change | Start at |
| --- | --- |
| A generic piece (button, menu, sheet, tabs, icon) | `packages/rove-ui/src/`: one file per component |
| A piece that needs our copy, stores or layout | `packages/rove-web/src/ui/`; its folders are listed in `packages/rove-web/src/AGENTS.md` |
| A session row in the sidebar | `packages/rove-web/src/rail/rail-row.tsx` |
| Which status a row shows; its colour | `packages/rove-web/src/rail/rail-glyphs.ts`; `packages/rove-web/src/ui/status/tone.ts` |
| The chat transcript; its spacing | `packages/rove-web/src/transcript/transcript-view.tsx`; `packages/rove-web/src/ui/chat/transcript.ts` |
| A settings page | `packages/rove-web/src/settings/settings-sections.ts` |
| Bots and group chats | `packages/rove-web/src/bots/`; on the server, `packages/rove-bridge/src/ops/bots/` and `packages/rove-core/src/bots/` |
| An op the page calls on the bridge | `packages/rove-bridge/src/ops/index.ts` |
| Colours, sizes, animations | `packages/rove-web/src/tailwind.css` |
| Web copy | `packages/rove-web/src/i18n/` |

## Terminal client

| To change | Start at |
| --- | --- |
| The sidebar | `packages/rove/src/tui-react/panes/sidebar/tree-rows.tsx` |
| Terminal panes and tabs | `packages/rove/src/tui-react/panes/terminal/`, `packages/rove/src/tui-react/workspace/tabs/` |
| The settings dialog | `packages/rove/src/tui-react/component/settings-dialog/index.tsx` |
| A default key, for the terminal and the web | `packages/rove-client/src/keys/keybindings-table.ts` |
| Terminal copy, and settings copy the web shares | `packages/rove-core/src/i18n/messages/` |
| Themes | `packages/rove-core/src/theme/` |

## Desktop and phone apps

| To change | Start at |
| --- | --- |
| The desktop window and startup | `packages/rove-desktop/src/main.ts` |
| Finding and starting Rove, app menu, updates, logs | `packages/rove-desktop/src/shell/` |
| The built-in browser; importing cookies into it | `packages/rove-desktop/src/browser/browser-manager.ts`; `packages/rove-desktop/src/browser/cookies/` |
| The native terminal | `packages/rove-desktop/src/ghostty/ghostty-manager.ts` |
| The phone layout of the web client | `packages/rove-web/src/ui/phone/phone.tsx` |
| The iPhone and Android apps | `packages/rove-ios/Sources/`, `packages/rove-android/app/src/main/java/run/rove/mobile/` |

## Checks

| To change | Start at |
| --- | --- |
| When a bot speaks up by itself and when it stays quiet | `packages/rove-harness/e2e/bot-scenes/` ([bot-scenes](bot-scenes.md)) |
| What `pre-pr` runs | `scripts/pre-pr.mjs`, `scripts/pre-pr-checks.mjs` |
| Rules about folders, layers and imports | `packages/rove/test/architecture/` |
