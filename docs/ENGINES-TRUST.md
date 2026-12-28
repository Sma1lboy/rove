# Workspace trust

Most engines ask whether you trust a folder the first time they run in it. In a worktree Rove made, Rove answers yes beforehand, so the session starts working at once. Your own folders are never marked for you.

![In a worktree Rove made the engine starts working at once; in your own folder the engine asks its trust question the first time](assets/sessions/engine-trust.svg)

There is nothing to set up. This page is for when an engine asks anyway.

## Why it still asks

A session that waits on the question shows as waiting for you, and the Inbox lists it. Answer it once in the terminal. The usual reasons:

- The engine is not in the table below.
- You run the session in your own folder, the main checkout, or a worktree you adopted.
- Your Claude config file is a symbolic link, read-only, or not valid JSON. Rove leaves it alone.
- A wrapper or an [engine profile](ENGINES-PROFILES.md) uses its own config folder. Claude has [an exception](#claude-commands-that-switch-accounts).

## Where trust is stored

| Engine | File | Folder variable |
|---|---|---|
| `claude` | `~/.claude.json` | `CLAUDE_CONFIG_DIR` |
| `codex` | `~/.codex/config.toml` | `CODEX_HOME` |
| `copilot` | `~/.copilot/config.json` | `COPILOT_HOME` |
| `kimi` | `~/.kimi-code/workspace-trust/` | `KIMI_CODE_HOME` |
| `pi` | `~/.pi/agent/trust.json` | `PI_CODING_AGENT_DIR` |
| `bob` | `~/.bob/trustedFolders.json` | None |
| `antigravity` | `~/.gemini/antigravity-cli/settings.json` | None |

`omp` and `opencode` do not ask.

## Claude commands that switch accounts

A shell function or script may set `CLAUDE_CONFIG_DIR` just before it runs `claude`. Rove waits for that and writes the trust into the account `claude` is about to use. Your default account's file is not touched.

Claude still asks when Rove cannot tell the account:

- the wrapper runs Claude by a full path, through `npx`, or resets `PATH`
- the wrapper does not pass its arguments (`"$@"`) on to `claude`
- you are on Windows

## See also

- [Permission prompts](ENGINES-PERMISSIONS.md)
- [Engine profiles](ENGINES-PROFILES.md)
