# Engines

An **engine** is the AI coding CLI a task runs on: `claude`, `codex`,
`bob` (IBM Bob), `copilot`, `kimi`, `pi`, `omp`, or one you register yourself. Rove runs the
real interactive CLI inside the task's terminal session.

```text
Managed task = one git worktree + one branch + one or more terminal tabs
```

A Task can own several terminal tabs. Each engine tab has its own PTY process
and conversation, but opening another engine or shell tab does **not** create
another worktree: ordinary sibling tabs use the same Task directory. Two agents in
sibling tabs can therefore edit each other's work; create another task when
you need git-level isolation and a separate branch.

## Which engines are supported

| Engine | Id | Account detect | Activity badge | History | Effort levels | Model flag |
|---|---|---|---|---|---|---|
| Claude Code | `claude` | ✓ | ✓ | ✓ | `low`/`medium`/`high`/`xhigh`/`max` | `--model` (aliases `fable`/`opus`/`sonnet`, or a full id) |
| Codex | `codex` | ✓ | ✓ (after you trust hooks) | ✓ | `none`/`low`/`medium`/`high`/`xhigh`/`max` | `--model` (a slug) |
| GitHub Copilot | `copilot` | ✓ | ✓ (screen-based) | ✓ | — | — |
| Kimi Code | `kimi` | ✓ | ✓ | handoff only | — | `--model` (an alias from its config) |
| Pi | `pi` | — | ✓ | ✓ | `off`/`minimal`/`low`/`medium`/`high`/`xhigh`/`max` | `--model` (pattern or `provider/id`; listed by `pi --list-models`) |
| OMP | `omp` | — | ✓ | ✓ | `off`/`minimal`/`low`/`medium`/`high`/`xhigh`/`max` | `--model=` (pattern or `provider/id`; listed by `omp models --json`) |
| IBM Bob | `bob` | signed in / out | ✓ (screen-based) | ✓ | — | — |
| Cursor Agent | `cursor` | binary only | ✓ (screen-based, plus a session hook) | — | — | `--model` (not listed: its list verb needs a login) |
| Antigravity | `antigravity` | binary only | ✓ (screen-based) | — | `low`/`medium`/`high`/`xhigh`/`max` | `--model` (listed by `agy models`) |
| OpenCode | `opencode` | binary only | ✓ (screen-based, plus a lifecycle plugin) | — | — | `--model` (`provider/model`; listed by `opencode models`) |
| Gemini CLI | `gemini` | binary only | ✓ (screen-based) | — | — | `--model` (from its docs, untested) |
| Droid, Devin, Qoder CLI | contrib | binary only | ✓ (screen-based, plus a session hook) | — | — | — |
| Grok CLI, Hermes Agent | contrib | binary only | ✓ (screen-based, plus a session hook) | — | — | — |
| Kilo | contrib | binary only | ✓ (screen-based, plus a lifecycle plugin) | — | — | — |
| MastraCode | contrib | binary only | ✓ (hook-based) | — | — | — |
| Amp, Cline, Kiro CLI, Maki | contrib | binary only | ✓ (screen-based) | — | — | — |
| Any ACP-compatible CLI | `acp` protocol | binary only | ✓ (OSC 7501 + markers) | ✓ | — | — |
| Anything you register | custom | binary only | — | — | — | — |

A model is pinned per task in the engine's own spelling (see
[Model](#model) below); an engine with no model flag refuses one rather
than dropping it.

**Claude Code is the default** and the most complete: its quota probe drives
rate-limit auto-resume and the Settings usage dashboard.

Codex has a quota probe too, and it works differently. There is no endpoint to
call — the Codex CLI writes the server's `rate_limits` block into its rollout
JSONL, so Rove reads the newest rollouts off disk. That makes it a snapshot of
the last response Codex received: a window whose reset time has already passed
is dropped, and an account that hasn't run Codex recently publishes nothing at
all rather than a stale number.

**Contrib engines are launch + badge only.** Rove ships a catalog of
well-known coding CLIs (`gemini`, `opencode`, `cursor`, `grok`, `droid`,
`amp`, `devin`, `qodercli`, `cline`, `kiro`, `maki`, `antigravity`, `hermes`, `kilo`, `mastracode`) so they
appear in the engine selector whenever the binary is on your
PATH, with a proper name, a launch command, and screen-based activity
badges. A catalog entry also declares how its CLI takes a first message:
OpenCode's positional argument is a project directory, so Rove pastes the
prompt after launch instead of appending it to the command line; Kilo takes
its first message the same way. Antigravity refuses a positional prompt, so
its first message rides `agy -i`. Before pasting, Rove waits up to 20 seconds for
recognized blocking dialogs (including OpenCode’s update confirmation) to clear.
If the dialog remains open or the session exits, the prompt is not sent; dismiss
the dialog and retry. OpenCode’s update settings are left unchanged.

Settings → Engines lists them (and your own registered engines) with their
binary discovery, and that is all detection can answer for them. No
login state, history, or model picker; those need a real adapter, which is
what promotes an engine to built-in.

**IBM Bob is built in**, for its history and account reads rather than for
hooks: Bob ships Claude's nested hook schema but nothing fires from it on
2.0.5, so session identity comes from its history store keyed by worktree,
but Rove does not resume Bob conversations across tab restarts. Restarting
a Bob tab launches a new conversation. Rove launches it as `bob chat --trust` — `chat`
is Bob's TUI subcommand, and the first-run folder dialog would otherwise stop every
task spawned into a fresh worktree, which is what breaks a parallel round.
Its first message is pasted rather than appended: `bob chat` declares no
positional and discards a stray one without an error. Account detection
reports whether you are signed in, not who — Bob keeps only an opaque token,
and Rove does not decode credential material.

**GitHub Copilot takes its first message behind `-i`.** Copilot CLI 1.0 rejects a
bare prompt on its command line (`error: Invalid command format`), so Rove launches
`copilot -i <prompt>`: interactive mode that runs the prompt and keeps the session
open. `-p` would exit after one turn.

**Plugins can contribute engines too**: a plugin manifest's `[[engines]]`
entries register engines with a display name, launch command, screen
manifest, identity, and optionally a model flag and a model-list command.
Unlike the contrib catalog, plugin engines are
offered without a binary check — installing the plugin is the opt-in. See
[Plugin authoring](./PLUGIN-AUTHORING.md).

A contrib or plugin engine is the same registry entry as a built-in with
fewer capabilities filled in, so any launch whose engine resolves to it, a
custom command line included, uses what it declares: Antigravity's first
message rides `-i` even for `agy --model … --dangerously-skip-permissions`.

**Kimi is partial.** Rove finds the binary, reads its login state, and can
locate each session's transcript, enough to watch it for activity and to
hand the conversation to another engine. It still doesn't *parse* that
transcript (the wire format is unverified), so auto-title keeps the
placeholder and `rove api read-output` reports `engine_unsupported` rather
than guessing.

**Session names: the newest one wins.** A session starts named after your
first message. After that, whatever names it last sticks: the engine's own
terminal title each time it changes (Claude Code, Codex and others set one),
`rove api update --title`, or a rename. The engine setting the same title
again doesn't undo a rename. An engine that sets no terminal title, such as
Antigravity, keeps the name from your first message.

## Picking an engine

Per task, at creation time, or with `v` in the sidebar. For new tasks the
engine you picked last wins, whichever project that was in; Settings →
Engines (`defaultVendor`) is the fallback, then `claude`. From a script it is
`rove api add --command <engine-or-command-line>`; see
[engine presets and protocols](#engine-presets-and-protocols).

Engines whose CLI isn't installed are hidden from the New session page, and
so are engines you switched off in Settings → Engines (Settings still lists
them so you can switch them back on). Custom engines always show; you added
it, so Rove assumes you meant it.

### Reasoning effort

Claude Code accepts `low`, `medium`, `high`, `xhigh`, `max`, passed as
`--effort <level>`. Codex accepts `none`, `low`, `medium`, `high`, `xhigh`,
`max`, passed as `-c model_reasoning_effort=<level>`. Pi and OMP take `off`,
`minimal`, `low`, `medium`, `high`, `xhigh`, `max` as `--thinking <level>` —
`minimal` in place of Codex's `none`, plus `off`. Antigravity takes `low`,
`medium`, `high`, `xhigh`, `max` as `--effort <level>`. The remaining engines have no effort flag Rove
can drive; a selected effort is ignored there rather than passed through.

Antigravity's model ids carry their own tier (`gemini-4-neon-high`). When a
pinned model's tier and the effort disagree, the model wins: agy 1.5.17 starts
on `Gemini 4 Neon (High)` and prints `--model gemini-4-neon-high conflicts
with --effort=low`. (Its one-shot `-p` mode refuses the pair instead, but Rove
does not launch that.) To choose the tier with the effort control, pin the
model without one, such as `gemini-4-neon`. `agy models` does not list those
ids, but agy accepts them.

Three places select one:

- `rove api add --effort LEVEL` (with `--command codex` for Codex), which is the only one that
  reaches the task's **first** session — the other two rebuild it;
- the sidebar row menu's **Change engine** entry, whose second row lists the
  engine's levels (`←→` picks one, and "engine default" clears it). Engines
  that declare no levels show no row;
- `rove api update --task-id ID --effort LEVEL` from a shell.

Wherever Rove shows a level it puts a fill glyph in front of it, `○` for
the engine's lowest through `◔ ◑ ◕ ●` to `◉` for its highest, placed by the
level's position in that engine's own list (Codex's `high` reads `◕ high`).

The board's start-a-task-from-an-issue picker chooses an engine but not a
level, so a task started that way runs its first session on the engine's
default until you set one.

### Model

A task can pin a model the same way it pins an effort. The value is passed
to the engine **verbatim**, in that engine's own spelling — a claude alias
or full id, a codex slug, a pi/omp fuzzy pattern or `provider/id` — so the
list an engine can print is a set of suggestions, never a closed list.
`rove api engine-list` shows each engine's `models`: what `pi --list-models`,
`omp models --json`, `agy models` or `opencode models` answered, a short
alias list for claude and codex, and `null` for an engine Rove cannot list
(kimi's aliases live in its own config; copilot has no model flag).

The same three places select one:

- `rove api add --command pi --model cliproxy/claude-fable-5`, which reaches
  the task's **first** session;
- **Change engine** and the New session page, whose model row is a free-text
  input with the engine's list as suggestions underneath (`tab` reaches the
  row in the change-engine picker; empty = the engine's default);
- `rove api update --task-id ID --model MODEL` from a shell.

An engine that declares no model flag (copilot, custom, and the contrib
engines with — in the table's Model flag column) refuses a model up front (`BAD_MODEL`) instead of dropping it at launch.

A pinned model and effort belong to the engine they were picked for:
switching a task to another engine without picking new ones clears them, so
the next session starts on the new engine's defaults.

### Auto routing

Rather than picking the three fields by hand, a new task can be started at a
**depth** — `swift`, `standard` or `deep` — and Rove fills the engine, model
and effort from the table in Settings → Auto routing (`autoRouting.<tier>.*`
in `state.json`, see [CONFIGURATION.md](./CONFIGURATION.md#engines)). The
three fields stay on screen and editable; the tier is recorded on the task
(`.task.tier`). A tier whose target cannot start — engine not listed, not
logged in, a model or effort its engine cannot carry — says so in Settings
and is refused by `rove api add --tier` (`TIER_UNAVAILABLE`), not at launch.

`--tier auto` goes one step further and picks the depth from the prompt
itself, through a classifier that is off until you configure it — see
[the tier classifier](./CONFIGURATION.md#the-tier-classifier), which also
spells out where the prompt text goes.

### Workspace trust

Six of the seven built-in engines gate a first launch in a never-seen
directory behind a trust dialog, and every task worktree is such a directory,
so a hosted session can't answer it — nobody is at the pane to press a key,
so the launch sits on the dialog instead of starting the turn (and with Kimi,
whether a stray Enter accepts or exits the process depends on the Kimi
version; Copilot's cursor sits on a session-only "Yes", so it returns every
launch). Before spawning an engine into a Rove-created worktree, Rove writes
that vendor's own trust record for the path, merging into existing entries,
never clobbering:

| Engine | Trust record |
| --- | --- |
| Claude | `~/.claude.json` → `projects[<path>].hasTrustDialogAccepted` |
| Codex | `~/.codex/config.toml` → `[projects."<path>"] trust_level = "trusted"` |
| IBM Bob | `~/.bob/trustedFolders.json` → `folders["<path>"] = "TRUST_FOLDER"` |
| Copilot | `~/.copilot/config.json` → `trustedFolders` |
| Kimi | `~/.kimi-code/workspace-trust/<record>` |
| Pi | `~/.pi/agent/trust.json` → `{ "<canonical path>": true }` |
| OMP | none — OMP has no project-trust gate |
| Antigravity | `~/.gemini/antigravity-cli/settings.json` → `trustedWorkspaces` |

Claude, Codex, and Kimi trust writes follow `CLAUDE_CONFIG_DIR`, `CODEX_HOME`,
and `KIMI_CODE_HOME`, respectively; Pi's follows `PI_CODING_AGENT_DIR` (the
directory itself — `~/.pi/agent` by default). With `CLAUDE_CONFIG_DIR` set, the Claude
trust file is `<CLAUDE_CONFIG_DIR>/.claude.json`. Blank overrides use the
default paths above. Claude’s hosted launch writes the resolved worktree path
after login-shell setup and repo init, so their profile exports apply. The
launch honors a populated legacy `.config.json` in the Claude profile directory and
sends no keystrokes to trust or permission dialogs.

Claude and Codex leave unreadable, non-regular, oversized (over 8 MiB), or
invalid configuration unchanged; launch continues with the engine's own trust
prompt. Codex can repair up to five duplicate standalone trust tables that
contain only the same `trust_level = "trusted"` entry, after validating the
complete repaired TOML. Existing Kimi records are never replaced. JSON rewrites and new Codex config
files use owner-only read/write permissions (`0600`); updates to existing Codex
files retain their permissions.

This only ever fires for worktrees Rove itself created from a repo you already
work in; your own directories are untouched.

Contrib, plugin, and custom engines besides Antigravity have no trust record Rove knows how to
write, so whether a task worktree launches cleanly is up to the CLI. OpenCode
does not gate at all (checked against 0.6.3 in an unseen directory, including
with an empty config, so it needs nothing). Cursor Agent does gate — its
`--trust` flag only applies to `--print`/headless runs, so an interactive
task worktree stops at its trust prompt and you have to answer it once in the
pane. The rest are unmeasured; if a task sits on a dialog at launch, that is
what you are looking at.

### Engine update prompts

Codex offers to update itself in a menu before its composer opens. That menu
drops typed input and treats Enter as "update now", which installs and exits,
so the first prompt of a task, a fan-out sibling, or a routine run would never
start a turn. Rove launches Codex with `-c check_for_update_on_startup=false`;
update it with the installer you used (`npm i -g @openai/codex`, `brew upgrade
codex`). If your launch-command override sets `check_for_update_on_startup`
itself, Rove leaves it alone.

To tell whether an update is due, check the version you are on: the TUI's
Settings → Engines names it on the engine's **Program** line, and `rove doctor` and
`rove api engine-list --status` print it too. Rove asks the CLI itself
(`--version`) for Claude Code, Codex and Copilot, and only when the launch
command runs that CLI directly; a wrapper of your own is never called with a
flag it may not understand, so no version is shown for it.

### Permission prompts

Hosted sessions run unattended, so by default Rove starts each engine with its
"skip permission prompts" flag:

| Engine | Flag |
|---|---|
| Claude | `--dangerously-skip-permissions` (plus `--settings '{"skipDangerousModePermissionPrompt":true}'` so the one-time consent screen doesn't eat the first prompt) |
| Codex | `--dangerously-bypass-approvals-and-sandbox` |
| Antigravity | `--dangerously-skip-permissions` |
| Cursor Agent | `--force` |

The flag also applies to a custom engine that declares one of these
protocols, and to plugin engines that set `permission_bypass_flag`. If your
launch command already picks a permission mode (Claude: `--permission-mode`,
`--dangerously-skip-permissions`; Codex: `--yolo`, `--full-auto`, `-a`, `-s`;
Cursor: `-f`, `--yolo`), Rove adds nothing. Turn it off in Settings → Engines
(**Skip permission prompts**), or set `"engines.permissionBypass": false` in
`state.json`. The change applies to sessions launched afterwards.

### Custom launch commands

Override any engine's launch command in Settings → Engines, or by hand in
`state.json`:

```json
{ "engineCommand.claude": "claude --model opus" }
```

Quotes are honored, so `claude --append-system-prompt "be terse"` works. For
Claude, Rove appends its own `--session-id` so the tab stays resumable. If
your override already pins the conversation (`--session-id`, `--resume`,
`--continue`, `--from-pr`), Rove leaves it alone.

If an engine exits non-zero, the terminal stays open with a banner pointing
at Settings → Engines, and drops you into a shell. The web and the TUI add
actions beside it: **Retry** (relaunch the engine in this tab, resuming its
conversation when it recorded one), **Settings → Engines**, a new
conversation with another engine, or **Continue in another engine** (the
same directory, with the old conversation's context in the new engine's first
prompt). The same action sits on the tab menu and the task row menu.

Quitting the engine on purpose (`/exit`, Ctrl+D, Ctrl+C twice: anything that
exits with code 0) is not a failure. The tab turns into a shell in the same
folder with a dim "Engine ended" line, and nothing is flagged: the row shows
no error, nothing goes to the Inbox, and a delivery waiting on that tab is not
marked missing. Run the engine again in that shell to keep going (Claude and
Codex print the resume command as they quit), or press F5 in the TUI to
relaunch the tab. A crash, a kill, or a non-zero exit still gets the banner
and the actions above.

The launch command runs inside your interactive login shell, so a command
that is a shell function or alias, such as `claudecpa`, works the same on the
first launch and on every relaunch. When `$SHELL` is unset, every Rove process
falls back to the same shell (zsh when installed, else bash).

The engine is a job of that shell, as it would be in any terminal. Ctrl+Z
suspends it and gives you the prompt; `fg` brings it back. On macOS and Linux
with zsh, bash, sh, dash or ksh, Rove starts the shell and has it source the
launch script, so the line ` . '<tmpdir>/rove-launch-<id>.sh'` can show up in
your shell history. On Windows, with fish, and in a sandboxed workspace the
launch still runs as a one-shot `-ilc` command, and a suspended engine there
has no prompt to return to.

## Activity badges

The sidebar shows what each session is doing: **working**, **done**, or
**needs input**. There's nothing to configure. Rove reads the engine's own
hook events, falling back to its transcript when hooks aren't available.

One thing worth knowing: **the depth of the badge depends on the engine**.
Claude, kimi, and omp report the full working / done / needs-input vocabulary
through hooks, sub-second. Codex reports working and done through hooks, but
not needs-input: its only "waiting" event is a permission decision hook, and
Rove will not install an observer on a hook that gates approvals. Codex ships
no screen rules either, so it has no needs-input source at all today — a Codex
session waiting on you reads as whatever its last hook said. Engines
without hooks or a readable transcript (copilot today) rely on screen reading
for everything: Rove classifies the visible terminal against engine-declared
rules, which still distinguishes working from waiting-on-you but can't see a
completed turn the way a transcript marker can. Rove labels the gap honestly
rather than guessing.

Screen detection runs only for tabs attached to an open TUI. A matched
`blocked` rule reaches the sidebar and attention inbox within one poll
(up to six seconds), unless a hook claim takes precedence. The claim clears
when the dialog disappears or polling detaches. Unopened tabs still need
hooks to report approval requests.

**Programs can report their own state with OSC 7501.** Any engine (Claude Code
2.1.295+ does) may write `ESC ] 7501 ; state=working|blocked|done|idle|error|clear
[:msg=…] ST` into its terminal. The PTY host parses it across output chunks,
for every hosted tab whether or not a TUI is attached, and the daemon writes it
to the tab's activity. The sidebar badge, the attention inbox and the phone
bridge then read the new state from there. Precedence: a hook report at the same time or later
wins over OSC 7501, and OSC 7501 wins over screen and title inference for that
tab; an exited engine still reads as exited. `blocked` means waiting on you
(`kind=permission` marks an approval). `clear` or a terminal reset drops the
claim. Statuses carrying an `id=` describe child work and do not move the badge.
`ESC ] 7501 ; ? ST` is answered so a program can detect support. OSC 3008
context records are parsed and kept but drive no UI yet.

**Pi and OMP differ from each other on waiting.** They share one adapter and
one hook file — OMP is Stencil Labs' fork of the pi coding agent, so both
load a TypeScript extension from `<agent dir>/extensions/` and dispatch the
same `pi.on(...)` events. Rove writes `rove-activity.ts` there, and it is the
only hook install that shells out through an engine API (`pi.exec`) rather
than editing a settings file. OMP emits `tool_approval_requested` when it
blocks on its native approval prompt — and its question tool reports the same
way — so its needs-input badge is exact. pi has no tool-approval prompt at
all, so there its needs-input source is the screen rules (its trust dialog,
and any other modal). pi and OMP also report a user interrupt from the
assistant message itself (`stopReason: "aborted"`), which is the one native
interrupt signal Rove sees anywhere — on claude and codex an interrupt has to
be inferred from the terminal title.

Codex won't run Rove's hooks until you trust them once via `/hooks`, so Codex
badges stay dark until you approve. That's by design: Rove writes the hook
definition but never bypasses the trust prompt for you. On launch, Rove replaces
hook entries written before the rename with current `rove hook` entries and removes duplicate
Rove groups, preserving your own hooks. After this cleanup, approve the changed
hooks once in Codex; Rove does not rewrite hook trust hashes in `config.toml`.

Pi and OMP hook installation writes `rove-activity.ts` into
`<agent dir>/extensions/`, and cleanup removes that file. The agent directory
is `PI_CODING_AGENT_DIR` when set, else `~/.pi/agent` or `~/.omp/agent`. If
that directory does not exist, nothing is written: there is no CLI to read it.

Cursor installs one hook, `sessionStart`, into `hooks.json` under
`CURSOR_CONFIG_DIR` (unset or blank uses `~/.cursor`). That hook reports which
cursor session is live in a worktree; the badge itself keeps coming from the
screen rules, because cursor's other hook events — `beforeSubmitPrompt`,
`beforeShellExecution`, `beforeMCPExecution`, `stop`, `sessionEnd` — gate the
agent's own actions, and Rove does not install an observer on a hook that gates
approvals. If `~/.cursor` does not exist, nothing is written and no directory is
created: there is no CLI there to read it. Your own entries in `hooks.json`, and
every other event, are left alone.

Droid, Devin, and Qoder CLI get the same single observer, `SessionStart`,
written into their Claude-shaped settings file: `~/.factory/settings.json` for
Droid, `$XDG_CONFIG_HOME/devin/config.json` (else `~/.config/devin/config.json`)
for Devin, and `$QODERCLI_CONFIG_DIR/settings.json` (else
`~/.qoder/settings.json`) for Qoder CLI. As with Cursor, the hook only reports
which session is live; the badge comes from the screen rules. If the settings
file's directory does not exist, nothing is written.

Grok installs the same single `SessionStart` observer, but into a file of its
own: `hooks/rove.json` under `GROK_HOME` (unset or blank uses `~/.grok`). Grok
merges every `*.json` in that directory, so Rove never edits a file you also
write to; removal deletes only its own entries. If the config directory does
not exist, nothing is written.

OpenCode and Kilo have no hook table to edit. Rove writes one plugin module,
`rove-agent-state.js`, into `~/.config/opencode/plugins/` and
`~/.config/kilo/plugin/`; it reports the session lifecycle — turn started,
waiting on a permission or a question, failed, finished — and cleanup deletes
it. Sub-agent sessions are tracked so a nested agent finishing cannot mark your
turn complete. Tool-call events are deliberately not subscribed: each one would
cost a process spawn to re-state what the turn's start already said.

Hermes needs two things, and both must land before a report arrives: a plugin
package under `~/.hermes/plugins/rove-agent-state/`, and that name in the
`plugins.enabled` list of `~/.hermes/config.yaml`. The config edit is
line-based so your comments and key order survive it; a `plugins:` block Rove
cannot add to without rewriting lines you wrote is reported by `rove doctor`
and left untouched, and enabling the plugin by hand is then all that remains.

MastraCode is the one catalog engine whose hooks own the badge outright. It
reads `~/.mastracode/hooks.json` — the same flat entry shape cursor uses — and
Rove installs the events that change state: session start, prompt submitted,
agent start, permission request and result, interrupt, and the two that end a
turn. `PreToolUse` and the subagent pair are skipped for the same
spawn-per-event reason.

Every hook Rove installs carries the version of the shape that wrote it, so
Rove can tell its own current entry from one an older version left behind.
Settings → Engines reads that back per engine as installed, outdated or not
installed; an entry written before versions existed reads as outdated. The
install runs on every launch and replaces its own entries rather than
stacking a second copy, and the row at the bottom of that section runs the
same install on demand.

Claude and Codex hook installation and cleanup use `settings.json` under
`CLAUDE_CONFIG_DIR` and `hooks.json` under `CODEX_HOME`. Unset or blank
overrides use `~/.claude` and `~/.codex`. Invalid JSON or hook structure,
unreadable files, non-regular files, and files over 8 MiB are left unchanged.
Other user settings and commands in a shared hook group survive cleanup.
Cleanup recognizes literal `rove`/`rove` invocations, including absolute
executables and Bun/Node source or bundle entry paths. Commands behind shell
wrappers or compound shell commands are left for manual review.

### Agent skill directory

An entry (built-in or contrib) may declare `skillsDir`: the user-level dir the
engine loads agent skills from, returning null when the engine's home dir is
absent. Settings → Engines (TUI and web) and `rove skill install` copy the
bundled Rove skill into every non-null dir; the per-engine state rides
`engineIntegrations` (`skillState`), and the daemon refreshes outdated copies on
boot. Dirs follow the
agent-skills CLI's per-agent table.

### Adding a hook to another engine

Hooks are no longer a built-in-only privilege. A shipped catalog entry in
`packages/rove-core/src/engine/contrib-engines.ts` may declare a `createHookAdapter`
alongside its `screenManifest`, and cursor is the worked example
(`engine/cursor-local/hook-adapter.ts`). Declaring one costs the other catalog
entries nothing — an engine without it keeps the no-op adapter, installs
nothing, and warns about nothing.

Two things are worth getting right. A hook adapter does not REPLACE the screen
rules: hooks, transcript markers and screen reading cover different gaps, so an
engine that gains a hook keeps its manifest. And the set of hook-capable
engines is derived in one place, `activityHookAdapters()` in
`engine/hook-adapter.ts` — both the launch-time installer and `rove doctor`
read it, so a new adapter reaches both without touching either.

Mechanics: [design/engine-internals.md](./design/engine-internals.md).

## Resuming and forking

**Resume.** Whether a restarted tab comes back into its old conversation
depends on the engine. Claude Code accepts a caller-set session id, so Rove
pins one at launch and a tab whose process is gone (a reboot, say) relaunches
into the same conversation instead of a blank one. Codex and Kimi mint their
own ids — Codex announces its in the terminal title, Kimi's is discovered
from its session store after the fact — and each reopens the last
conversation with its own resume verb (`codex resume <id>`, `kimi -S <id>`).
Pi pins one too (`--session-id`, reopened with `--session <id>`); OMP mints
its own and Rove learns it from the hook payload or the session store, then
reopens it with `-r <id prefix>`.
Copilot and custom engines have no resume verb Rove knows, so their tabs
relaunch fresh. A tab that never sent a first message isn't resumed; there's
no transcript yet.

**Continue in a new tab.** `ctrl+a` `c` opens the continuation flow in the
*same* worktree. What happens depends on the source and destination engines:

*Same engine* → a native fork only when that CLI can actually branch a
conversation. The two resulting tabs keep the source context and then diverge:

| Engine | Native fork? | How |
|---|---|---|
| `claude` | ✓ | `--resume <src> --fork-session` |
| `codex` | ✓ | `codex fork <src>` |
| `pi` | ✓ | `--fork <src>` |
| `omp` | — | no fork verb — transcript handoff |
| `copilot` | — | starts a fresh Copilot session with a transcript handoff |
| `kimi` | — | has a `kimi fork` verb, but it exits instead of opening the session — transcript handoff instead |
| custom | — | refused, unless the preset declares a built-in protocol (then it forks like that engine) |

Copilot's `--resume` reopens rather than branches, which would put two live
processes on one transcript. Kimi 0.40.1 does ship a `fork [sessionId]`
subcommand, but it is a one-shot that prints the new session id and exits, so
it cannot BE a tab's launch command — branching there would mean forking and
then resuming, two launches. Rove therefore uses the same transcript
handoff as a cross-engine continuation: the new tab is a fresh conversation
that reads where the previous one stopped. A custom engine without a known
session store is refused instead of silently opening a blank continuation.

Each engine declares its own fork verb, so a custom preset with an
`engineProtocol` of `claude` or `codex` forks like that engine — the same
resolution that gives it their session-id flags.

*Different built-in engine* → a handoff. This is the move that saves you when
you hit a usage limit mid-task. The new engine starts fresh with a first prompt
that points it at the old session's transcript and asks it to state where the
previous one stopped. That sentence is how you check the handoff landed.

Handoffs work in every direction between the four built-ins. The receiving
agent is handed the previous transcript's *path* and reads it in whatever
format it finds, so no format ever has to be converted. An engine whose
history Rove can read but whose transcript has no file path (Bob) hands over
its latest turns inline instead. A **custom** engine has no session store Rove
knows: in the web and desktop app it hands over the end of its terminal screen,
while the TUI refuses with a reason. A handoff *to* a custom engine works fine.

In the web and desktop app, **Continue in another engine…** sits on the first
level of a tab's right-click menu (long-press on a phone) and of a session's
menu. It opens on a different engine than the one being left.

## Custom engines

Any CLI can be an engine. A custom engine is a **named preset**: an id, a
launch command, an optional display name, and, declared once at
registration, the *protocol* Rove speaks to it. **Settings → Engines → + Add
engine** asks for each. Or by hand:

```json
{
  "customEngineIds": ["aider"],
  "engineCommand.aider": "aider --model sonnet",
  "engineName.aider": "Aider",
  "engineProtocol.aider": "claude"
}
```

Being in `customEngineIds` *is* the registration.

`engineProtocol.<id>` is optional and says "talk to my binary the way you talk
to `claude`" (or `"acp"` for any Agent Client Protocol agent). Set it when your CLI is a wrapper around a built-in (a
different binary name, a fixed set of flags, a company shim) so the transcript
reader, workspace-trust pre-answer, and first-message delivery all apply.
Set `"engineProtocol.<id>": "acp"` for any CLI that speaks the Agent Client Protocol (JSON-RPC 2.0 over stdio): Rove wraps the launch through `rove _acp-bridge`, negotiates `initialize` and `session/new` (or `session/load` on resume), maps Ctrl+C to `session/cancel`, reports activity over OSC 7501 without screen scraping, and writes normalized session transcripts under `~/.rove/acp-sessions/` so `rove api read-output`, Chat, auto-title, and handoff work out of the box.
Leave it out and the preset gets the **generic** protocol: it launches and
runs fine with settle-then-paste delivery, but Rove reads no history,
pre-answers no trust dialog, and shows no working badge (the activity
observer only recognises engines with an adapter or screen manifest, so a
generic engine reads as at-rest). If the running session later reveals a
built-in engine behind the command, Rove upgrades the task's protocol
automatically — see [engine presets and protocols](#engine-presets-and-protocols).

Press `x` on an engine row in Settings to reset a built-in's overrides, or
remove a custom engine entirely.

## Engine presets and protocols

Rove separates two things a "vendor" used to conflate:

- **the command.** What actually runs. A preset id (`claude`) or a full
  command line (`codex --search`). Nothing validates its flags; probe an
  unfamiliar CLI with `<cmd> --help` first.
- **the protocol.** Which adapter Rove uses for that command: whose
  transcripts to read, whose trust store to pre-answer, whether the first
  message may ride the launch argv.

The protocol is **derived** from the command, never declared beside it:

1. `argv[0]` names a preset — a built-in, a contrib engine from the table
   above, or one of yours → that preset's protocol. Deterministic, and it
   answers before anything spawns. This is the normal path.
2. Otherwise Rove can recognise a known engine binary through wrappers
   (`env FOO=1 claude`, `node …/codex.js`), the same walk the process probe
   uses at runtime.
3. Neither → **generic**, described above — until the live session says
   more. While a generic task's engine tab runs, the daemon watches for a
   built-in engine's fingerprint in it: the engine's process in the tab's
   process tree, or a status glyph only one engine writes into its terminal
   title. When exactly one engine is identified, the task's protocol is
   upgraded in place (the command it launches never changes), so history,
   trust pre-answer, and delivery start applying mid-session. The sniff is
   deliberately conservative: ambiguous or absent evidence leaves the task
   generic, and a task whose protocol is already known is never flipped.

   When that engine tab was launched from one of *your* registered presets
   and the walk found a built-in's process in it, Rove also writes
   `engineProtocol.<id>` for the preset itself, so the next task on it starts
   named instead of sniffing again. Only the process walk mints that key — a
   title glyph names one session, and this outlives every session on the
   preset — and a protocol you declared is never overwritten.

`rove api engine-list` prints every entry with its raw command and resolved
protocol; copy one into `rove api add --command` verbatim, or edit a flag
first. See [API.md](./API.md) for the dispatch verbs.

## Where conversations are stored

Engines own their own history. Rove reads it, never writes it.

| Engine | Transcripts |
|---|---|
| `claude` | `~/.claude/projects/<encoded-cwd>/<sessionId>.jsonl` |
| `codex` | `~/.codex/sessions/<YYYY>/<MM>/<DD>/rollout-*.jsonl` |
| `copilot` | `~/.copilot/session-state/<id>/events.jsonl` |
| `kimi` | `~/.kimi-code/session_index.jsonl` maps each session to its dir; the stream is `<sessionDir>/agents/main/wire.jsonl` |
| `bob` | one SQLite database, `~/.bob/db/bob.db` — `tasks` keyed by workspace, `messages` per task. No per-session file, so nothing to hand another engine in a handoff |
| `pi`, `omp` | `<agent dir>/sessions/<encoded-cwd>/<timestamp>_<session id>.jsonl` — `~/.pi/agent` and `~/.omp/agent` unless `PI_CODING_AGENT_DIR` says otherwise. pi encodes the cwd as an absolute path, OMP as one relative to your home (or the temp root); Rove reads both spellings |
| `acp` | `~/.rove/acp-sessions/<encoded-cwd>/<sessionId>.jsonl` — written incrementally by Rove's ACP stdio host as the agent emits `session/update` notifications |

That's why a crash never loses a conversation, and why history survives
`rove reset` and a machine reboot.
