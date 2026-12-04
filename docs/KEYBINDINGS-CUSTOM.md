# Customize keys

Edit bindings in **Settings → Keybindings** (`ctrl+a` `,`): press `enter` to record a key (press the prefix first to bind behind it), `backspace` to reset, or `x` to unbind. In the web and desktop apps, click a keycap to record, click `×` to remove it, or click **Reset**.

![Settings → Keybindings with the prefix tap mode, ctrl+a command layer, and clickable shortcut rows for recording overrides](assets/reference/settings-keys.png)

Changes write to `~/.rove/settings/keybindings.yaml` and reload live with no restart:

```yaml
prefix:
  key: ctrl+a          # or a list: [ctrl+a, ctrl+s]; null disables prefix bindings
  timeoutMs: 5000
  bindings:
    chat.fork.new: f

bindings:
  chat.tab.new: ctrl+t
  sidebar.select: [enter]
  files.createPR: null   # null or [] unbinds

darwin:                  # replaces the same id's `bindings:` entry on this platform
  bindings:
    files.openExternal: cmd+o
```

- Direct overrides replace that binding's entire chord list; `null` or `[]` unbinds it.
- Prefix overrides change the second stroke while keeping the original pane scope.
- Uppercase letters (`shift+p` or `P`) are distinct chords; `ctrl+shift+<letter>` is invalid.
- Unknown ids and invalid entries show warnings in Settings without breaking the rest of the keymap.

## Plugin chords

Rove ships no default plugin chords. Bind them under `plugins:`:

```yaml
plugins:
  ctrl+g: pane:examples.lazygit.git
  f6: action:examples.notify.test
```

In the web app, **Settings → Keys → Change them with an agent** opens a Scratch session to edit `keybindings.yaml` for you ([What an agent may edit](./CONFIGURATION.md#what-an-agent-may-edit)). For chord rationale, see [design/keybinding-decisions.md](./design/keybinding-decisions.md).
