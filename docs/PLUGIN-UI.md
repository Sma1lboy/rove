# Pages, dialogs and row tokens

Extend Rove's interface with experimental TUI React pages, host prompt dialogs, plugin keybindings, and session row tokens.

## Pages (experimental)

A `[[pages]]` entry renders a React page directly inside the TUI process on the sidebar rail. Use classic JSX pragmas (`@jsxRuntime classic`, `@jsx h`) so Bun resolves `react` and `@opentui/*` from the TUI:

```tsx
/** @jsxRuntime classic */
/** @jsx h */
import { createElement as h } from "react"

export default function page(host) {
  return function BoardPage(props) {
    const { theme } = host.theme.useTheme()
    host.keymap.useBindings(() => ({
      enabled: props.focused,
      bindings: [...host.keymap.pageCloseBindings(props.onClose)],
    }))
    return <text fg={theme.textMuted}>Nothing yet</text>
  }
}
```

`host` exposes `i18n`, `theme`, `keymap`, `notifications`, `dialog`, `ui`, `layout`, `text`, `paths`, `projects`, `tasks`, `engines`, `attachments`, and `issues`. Page props include `orchestrator`, `focused`, `onClose`, `onOpenTask(taskId)`, `selectedTask`, and `engineStates`. `action` may claim `kanban.open`, `automations.open`, or `workItems.open` (lowest `order` wins). Code changes require a TUI restart.

## Interaction surfaces

- **Keybindings:** users bind chords in `~/.rove/settings/keybindings.yaml` (`plugins: { ctrl+b: pane:you.example.board, f6: action:you.example.greet }`). Rove ships no default plugin chords.
- **Activity reporting:** wrappers can emit precise engine state via `rove api engine-report --kind turn-complete --engine <id>`.
- **Host prompt dialog:** `rove api prompt --title "…"` (`promptUser()`) opens a native prompt in attached TUI and web clients.
- **CLI helpers:** `rove plugin action invoke`, `rove plugin pane open`, `rove plugin log`, `rove plugin config-dir`.

## Task-row tokens

Paint a short status badge directly on a session's sidebar or board row:

```bash
"$ROVE_BIN_PATH" api row-token --task-id ID --text "@ana" --tone info --ttl 600
"$ROVE_BIN_PATH" api row-token --task-id ID --clear
```

```ts
import { setRowToken } from "@sma1lboy/rove-plugin-sdk"
await setRowToken(taskId, "@ana", { key: "claim", ttlSeconds: 600, tone: "info" })
```

- **TTL by default:** tokens expire automatically (default `60` s, clamped `1` s–`1` h) and live in memory only, so crashed plugins leave no stale badges. Re-write with the same `--key` to renew.
- **Persistent labels:** pass `--keep` to save a non-expiring label on disk until cleared or the session is deleted.
- **Limits:** max 24 characters (whitespace collapsed), max 2 slots per plugin per session.
- **Semantic tones:** `info`, `success`, `warning`, `error`, `muted` (styled by the active theme). Plugins cannot overwrite host-owned columns (group, PR chip, spinner, title, branch).
