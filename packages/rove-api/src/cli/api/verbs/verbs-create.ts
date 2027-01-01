import { add } from "../handlers/task/handlers-add.ts"
import { TASK_STATUSES } from "../tabs/task-statuses.ts"
import { F, FANOUT_CAP } from "./flags.ts"
import type { VerbSpec } from "./types.ts"

export const CREATE_VERBS: readonly VerbSpec[] = [
  {
    name: "add",
    group: "create",
    summary: `Create a task (shows in the sidebar immediately). With --prompt it also starts the engine and delivers it; with --start and no prompt the engine boots idle in the task's own tab-1 (reply started:true, tabId, session). A bare add (no --prompt/--prompt-file, --start, --count/--agents or --worktree-only) is refused with EMPTY_SESSION: a task always has an agent, and a checkout with none is --worktree-only. PARALLEL ATTEMPTS: --count N spawns N sibling tasks of the SAME prompt, each in its own worktree/branch (--agents claude:2,codex:1 for a mixed fleet); capped at ${FANOUT_CAP}, prefer 3-4. NESTING. From a verified local Rove session, a task in the same repo appears under the caller's top-level task. A bot and its workers also keep new folders under the bot. Existing sidebar projects elsewhere get their own sessions by default. Use --parent "$ROVE_TASK_ID" for temporary workers there. --parent ID picks a parent in any repo. --no-parent starts a top-level task except inside the calling bot's home, where it keeps the session under the bot and adds a warning to .warnings. Remote, unverified, daemon and routine callers get top-level tasks by default. All --count/--agents siblings get the same parent. The dispatcher records the exact calling task and tab. Unless you pass --no-parent, a child in the parent's repo cuts its worktree from the parent's CURRENT branch tip (a \`dir\` task inside a git repo gets a worktree at the repo root and runs in the same relative subdirectory) instead of the repo default — unless --base-branch, --fork or several --repo name the fork point. \`parentDirty:true\` in the reply means the parent has uncommitted changes the new worktree does not carry; \`sharedLinks\` lists the parent workspace's top-level symlinks to OTHER git checkouts, which a new worktree does not isolate (--isolate-in LINK cuts the worktree in the linked repo instead). --no-worktree shares the parent's directory instead of cutting a worktree (read-only parallel work: two engines writing one tree will collide); it and --isolate-in need a parent (MISSING_TARGET without one). The child's bare \`send\` replies to the session that added it; \`.task.parentTaskId\` (and \`.task.sharesWorkspaceOf\` for a shared child) say where it landed. Does NOT steal focus — pass --activate to make it the active task. The sidebar shows .task.title and .task.branch — name a task by those (or its id), never by the directory in .task.worktreePath, which the UI never renders. \`.engine\` ({ vendor, command, model, effort }; per row with --count/--agents) is what the task actually launches once the flags and the repo default are resolved — check it before trusting the run. \`.warnings\` flags a --model that plainly belongs to another engine's vendor (e.g. codex given a claude-* id); the task is still created. Alias: spawn-task.`,
    flags: [
      {
        name: "repo",
        type: "string",
        required: true,
        repeatable: true,
        placeholder: "PATH|REPO",
        description:
          "Repo root (git toplevel; relative paths resolve against $PWD), a folder that is not a git repository (the session then runs in the folder itself: no worktree, no branch, `.worktree:false` in the reply, and flags that need a repository are refused with NOT_A_REPO; checked at each add, so the folder gets worktree tasks once it is a repository), or a repo id: `owner/name` (GitHub), `host/owner/name`, or a remote URL. An id resolves to this machine's checkout of it (the primary one, else a clean one) — or, with --machine, to that machine's. REPEAT it for a multi-repo task (max 8, all local): the FIRST is the primary — the engine's cwd, the sidebar project, `.task.repo/.branch/.worktreePath` — and each further one gets its own worktree on the SAME branch name (suffixed `-2` only in a repo where the name is taken), listed in `.task.extraRepos[]` ({ name, repo, branch, worktreePath, baseRef }; paths fill in once the worktrees exist). The engine sees the extras through its add-dir flag where it has one, `$ROVE_TASK_REPOS` / `$ROVE_REPO_<NAME>` env, and a note on the first prompt. `--count` gives every sibling the same repo set. Errors: TOO_MANY_REPOS, REPO_DUPLICATE, NOT_A_GIT_REPO (names the repo), REMOTE_EXTRA_UNSUPPORTED.",
      },
      {
        name: "clone",
        type: "bool",
        description:
          "With a repo id this machine (or --machine's) has no checkout of: clone it into ~/.rove/repos/<host>/<owner>/<name> first.",
      },
      {
        name: "fork",
        type: "string",
        placeholder: "TASK_ID",
        description:
          "Fork that task: the new task is a sibling in the SAME repo whose worktree is a copy-on-write clone of the parent's, so it starts with the parent's uncommitted edits, staged changes, untracked files and gitignored dirs (node_modules, build output), on a new branch rooted at the parent's HEAD. The clone is made during this call and is instant on APFS (macOS) or a reflink filesystem (btrfs, XFS); it costs no disk until either side writes. Replaces --repo (taken from the parent; --repo, --base-branch, --base-for, --count and --agents conflict with it: CONFLICTING_FLAGS). Title defaults to '<parent title> (fork)'. Refused with FORK_UNSUPPORTED — nothing created — when the parent is a main or directory task, is multi-repo or remote, or its worktree sits on a volume that cannot clone files; the parent is never modified. Scratch state the parent keeps in its git directory (a half-done merge or rebase) does not come along.",
      },
      {
        name: "workspace",
        type: "enum",
        values: ["layerfs"],
        description:
          "EXPERIMENTAL, Linux and macOS 26 or later: mount a LayerFS 2 Branch at the task's path instead of a git worktree (`experimental.layerfs` in state.json names its env file, which sets LAYERFS_BIN). Terminals run on the host in that mount; checkpoint/rewind use LayerFS commits; `export-branch` brings its git branch back for landing. Refused with LAYERFS_UNAVAILABLE — nothing created — when it cannot run here. Conflicts with --fork, --count, --agents, --no-worktree, --isolate-in and extra repos (CONFLICTING_FLAGS); inside a session it still nests under the caller, as its own layerfs task rather than a worktree cut from the parent.",
      },
      {
        name: "workspace-on",
        type: "string",
        placeholder: "MACHINE",
        description:
          "Run the agent HERE and keep its files and commands on that registered machine: it cuts the worktree (it needs Rove and git, no engine and no engine login), and the engine starts on this machine in a link directory. Every engine reaches the worktree with `rx '<command>'` (on the session's PATH; AGENTS.md there says how); an engine with its own wiring (claude) has its shell tool run there and gets read/write/edit tools for the files. --repo is resolved on that machine as with --machine (id, path there, --clone, --allow-fork); --branch and --base-branch apply there. Deleting the task deletes that worktree. With --no-worktree it works in that machine's checkout itself (--repo is its absolute path there; no --branch, --base-branch, --clone or --allow-fork), and deleting the task leaves the checkout. Conflicts with --count, --agents, --fork, --workspace, --isolate-in, --worktree-only and a second --repo (CONFLICTING_FLAGS). Returns { machine, remoteTaskId, remotePath } beside the usual fields. Works over SSH and for a machine paired through the relay (`rove machine pair`) alike.",
      },
      {
        name: "sandbox",
        type: "enum",
        values: ["e2b", "daytona"],
        description:
          "Open a new E2B or Daytona cloud sandbox and run this task there, as --workspace-on does on a machine: Rove is installed in it, it is registered as machine `e2b-<id>` or `daytona-<id>`, the repo is cloned there (--clone: --repo is the repo id or a checkout here), and the agent runs here. A shortcut for `rove machine sandbox new <provider>` then --workspace-on: other tasks can use the same sandbox with --workspace-on <alias>, and it closes when the last task on it is deleted. After 1 hour idle E2B closes it, and Daytona stops it and keeps its files for a day. Daytona defaults to a medium sandbox (2 cores, 4 GB RAM, 8 GB disk); --sandbox-size small|medium|large changes it. A private repo clones and pushes only if you allowed passing this machine's `gh` token into sandboxes (`rove machine sandbox github allow`); the result's sandboxNotice says so when it is off. Needs the provider's key (`rove machine sandbox login e2b|daytona`, or E2B_API_KEY / DAYTONA_API_KEY): E2B_UNAVAILABLE or DAYTONA_UNAVAILABLE otherwise. Conflicts with --workspace-on, --machine and what --workspace-on conflicts with (CONFLICTING_FLAGS).",
      },
      {
        name: "sandbox-size",
        type: "enum",
        values: ["small", "medium", "large"],
        description:
          "With --sandbox daytona: sandbox size. small is 1 core / 1 GB RAM / 3 GB disk, medium (default) is 2 cores / 4 GB RAM / 8 GB disk, large is 4 cores / 8 GB RAM / 10 GB disk. Each machine is scheduled on the matching Daytona snapshot and Daytona bills for it until it closes.",
      },
      {
        name: "engine-there",
        type: "bool",
        description:
          "With --machine: run the engine itself on that machine, in its own daemon (the task is a row of that machine, and it needs the engine installed and signed in there). Without it, `add --machine X` is `add --workspace-on X`: the agent runs here and only its files and commands are on X. A request --workspace-on cannot serve (--count, --agents, --fork, --worktree-only, --workspace, --isolate-in, several --repo) runs on that machine as if this were set.",
      },
      {
        name: "allow-fork",
        type: "bool",
        description:
          "With --machine: accept a checkout there that shares the repo's history under another origin (a fork).",
      },
      {
        name: "parent",
        type: "string",
        placeholder: "ID",
        description:
          'Nest the new task under this task (stored under its top-level ancestor), whatever its repo — the rules of `update --parent`. From a bot or its workers, pass --parent "$ROVE_TASK_ID" to keep a temporary worker under the bot in an existing project. PARENT_NOT_FOUND if no such task; PARENT_ARCHIVED if it (or its top-level ancestor) is archived — unarchive it first. The implicit caller parent is skipped, not refused, when archived.',
      },
      {
        name: "no-parent",
        type: "bool",
        description:
          "Create a top-level task from the repo default. When a bot or its workers start a session inside that bot's home, it stays under the bot with a warning, even if the folder already appears in the sidebar. Conflicts with --parent, --no-worktree and --isolate-in (CONFLICTING_FLAGS).",
      },
      {
        name: "no-worktree",
        type: "bool",
        description:
          "A new conversation in the parent's directory instead of a worktree of its own. The parent is --parent or the calling session; the child takes its repo, so --repo, --fork, --base-branch, --base-for, --branch, --worktree-name, --count, --agents and --isolate-in conflict with it. A parent whose engine never started has had no conversation, so this one runs in the parent itself: the reply's `taskId` is the parent's, nothing is created, and --effort/--model are refused (CONFLICTING_FLAGS).",
      },
      {
        name: "handoff-from",
        type: "string",
        placeholder: "TAB",
        description:
          "With --no-worktree: continue the conversation in this tab of the parent (usually with --command naming another engine). The first prompt becomes a handoff brief — the task title, the source engine's transcript path, the user's last request and a bounded excerpt of the latest turns — followed by --prompt when given, so --prompt is optional. Same directory and branch; the source tab is only read. Refuses a tab with no conversation yet (NO_CONVERSATION) or an engine whose transcript Rove cannot name (NO_TRANSCRIPT). To put the new engine in a dead tab's own slot instead, use `send --tab tab-N --replace`.",
      },
      {
        name: "no-dispatcher",
        type: "bool",
        description:
          "Record no reply address. By default a task created from a rove session records that session as its `dispatcher`, and its `send` without --task-id reports back there. With this flag the task still has its parent, but its first prompt carries no [ROVE PEER] reply header and such a `send` is refused (NO_REPLY_ADDRESS).",
      },
      {
        name: "isolate-in",
        type: "string",
        placeholder: "LINK",
        description:
          "Name of a top-level symlink in the parent's workspace that points at another git checkout (see `sharedLinks`): cut the worktree in THAT repo and run the child there. NOT_A_LINKED_REPO when it is not one. Needs a parent; --repo, --fork, --base-for and --no-worktree conflict with it.",
      },
      F.title(),
      {
        name: "branch",
        type: "string",
        placeholder: "B",
        description: "Explicit branch name (else derived from the title in the repo's own style). Single task only.",
      },
      { name: "base-branch", type: "string", placeholder: "B", description: "Base ref the worktree branches from." },
      {
        name: "base-for",
        type: "string",
        repeatable: true,
        placeholder: "REPO=REF",
        description:
          "Per-repo base for a multi-repo task: REPO is the repo's name (its directory name, `-2`-suffixed on a clash; `.task.extraRepos[].name`) or its path, REF the ref its worktree branches from. Repeatable. --base-branch stays the primary's base; naming the primary here too is an error unless they agree.",
      },
      {
        name: "worktree-name",
        type: "string",
        placeholder: "NAME",
        description:
          "Name the worktree DIRECTORY instead of taking one from the animal pool — so the caller can predict `.task.worktreePath` (`<worktrees root>/<NAME>`) rather than reading it back with get-task. One path segment of letters/digits/`.`/`_`/`-`, not starting with `.` (INVALID_WORKTREE_NAME otherwise). A name already in use in this repo — by a live task, a directory on disk, or a concurrent create — is REFUSED with WORKTREE_NAME_TAKEN, never silently suffixed `-v2`. Single task only.",
      },
      F.command(),
      {
        name: "effort",
        type: "string",
        placeholder: "LEVEL",
        description:
          "Reasoning effort for the FIRST session, not just later ones. Validated against the engine's declared levels (claude: low/medium/high/xhigh/max; codex: low/medium/high/xhigh/max/ultra/persistent; pi: off/minimal/low/medium/high/xhigh/max; omp adds persistent and auto; `engine-list` shows every engine's) — free-form, since a mod engine may declare its own. With --agents naming several engines, one that declares no levels starts without one and one that lacks this level takes its nearest; `effort` on each task in the reply says which. A child that omits it starts on its parent's level; \"\" = the engine's default.",
      },
      {
        name: "model",
        type: "string",
        placeholder: "MODEL",
        description:
          "Model for the FIRST session and every rebuild, in the engine's own spelling (claude alias/full id, codex slug, pi/omp pattern or provider/id) — passed verbatim, so `engine-list`'s `models` are suggestions, not a closed list. Name its engine with --command too: without one, a model that belongs to another engine than the default is refused (BAD_MODEL). Rejected (BAD_MODEL) on an engine that declares no model flag; with --agents, every engine in the plan must. A child that omits it starts on its parent's; \"\" = the engine's default.",
      },
      {
        name: "profile",
        type: "string",
        placeholder: "NAME",
        description:
          "Named engine profile from `engineProfiles.<name>` in state.json: isolates the engine's config directory under `~/.rove/profiles/<vendor>/<name>/`, symlinks declared shared subdirectories (such as skills/plugins), merges base JSON settings without touching credentials, and exports declared env vars. Validated against the resolved engine (PROFILE_NOT_FOUND / PROFILE_VENDOR_MISMATCH) and persisted on the task for restarts and revives.",
      },
      {
        name: "count",
        type: "int",
        placeholder: "N",
        description: `Spawn N sibling tasks of one prompt (parallel attempts, cap ${FANOUT_CAP}). Requires --prompt.`,
      },
      {
        name: "agents",
        type: "string",
        placeholder: "claude:2,codex:1",
        description:
          "Per-ENGINE counts for a mixed parallel round (alternative to --count). Engine ids only — see `engine-list`.",
      },
      {
        name: "agent-models",
        type: "string",
        placeholder: "claude=opus,codex=gpt-5.2",
        description:
          "With --agents: a model per engine, as engine=model pairs. An engine not named here takes --model.",
      },
      {
        name: "agent-efforts",
        type: "string",
        placeholder: "claude=high,codex=xhigh",
        description:
          "With --agents: a reasoning effort per engine, as engine=level pairs, each checked against that engine's levels. An engine not named here takes --effort, or its nearest level.",
      },
      {
        name: "id",
        type: "string",
        placeholder: "ULID",
        description:
          "The new task's id, chosen by the caller so it can show the task before the reply. A new ULID; with --count/--agents one per task, comma-separated, and the first also names the group. Not for a child cut from its parent's branch or sharing its folder (CONFLICTING_FLAGS).",
      },
      {
        name: "group-id",
        type: "string",
        placeholder: "ID",
        description:
          "Record the new task under this group, so `collect`, `list` and the other --group selectors find it again. One task only: --count and --agents make their own group (CONFLICTING_FLAGS).",
      },
      {
        name: "status",
        type: "enum",
        values: TASK_STATUSES,
        default: "backlog",
        description: "Initial lifecycle status.",
      },
      { name: "pin", type: "bool", description: "Pin the task to the top of the sidebar." },
      {
        name: "require-report",
        type: "bool",
        description:
          "Hold every `send` to this task, and its first --prompt, to a report: each arms a delivery the agent closes with `report --delivery <id>`, and a turn that ends without one raises a `report_missing` Inbox row. For tasks ticked unattended. Change later with `update --require-report on|off`.",
      },
      {
        name: "expect-report",
        type: "bool",
        description:
          "Arm a delivery for this task's first --prompt only (as `send --expect-report` does for a send); later sends are not armed.",
      },
      {
        name: "activate",
        type: "bool",
        default: "false",
        description: "Make this the active task (pulls every mounted TUI's Tasks-pane focus). Off by default.",
      },
      {
        name: "worktree-only",
        type: "bool",
        description:
          "Cut the task's worktree now and start no engine: a separate checkout for the CALLING session to work in. Replies `worktreePath`, `started: false`. It is not a session, so the sidebar and the web rail do not list it (nested or top level) until it has a tab (a later `send` or `tab-new`); `list` and the Worktrees page still show it, and deleting it removes the worktree. CONFLICTING_FLAGS with --prompt/--prompt-file, --start, --count/--agents and --no-worktree.",
      },
      {
        name: "start",
        type: "bool",
        description:
          "With no --prompt: also start the task's engine idle in its own tab-1 (materializes the worktree) for a person to type into. Replies `started: true`, `tabId`, `session`; a refusal (ENGINE_LIMIT, ...) keeps the task and names it in `taskId`. One task only: CONFLICTING_FLAGS with --prompt/--prompt-file, --count and --agents.",
      },
      F.prompt(
        false,
        "Optional first message — when set, materializes the worktree, starts the engine, and pastes it. Required with --count/--agents.",
      ),
      F.promptFile(),
    ],
    handler: add,
  },
]
