/** The task row as it crosses the daemon wire. */

import type { WireWorkspace } from "../workspace.ts"
import type { DaemonTask } from "./contracts.ts"

export interface SerializedTask {
  readonly id: string
  readonly title: string
  readonly repo: string
  readonly branch: string
  readonly worktreePath: string
  readonly kind: "task" | "dir"
  /** Ungrouped (No folder) session. Older daemons sent `scratch` for the same thing. */
  readonly noProject?: boolean
  /** The chat connector this session answers for; its project sorts last. */
  readonly connector?: string
  /** A routine's standing session — folded behind the sidebar's routine count row. */
  readonly routine?: DaemonTask["routine"]
  readonly status: DaemonTask["status"]
  readonly pinned: boolean
  /** The attempt kept from a parallel round. */
  readonly kept?: boolean
  /** The owner's notes and checklist (`rove api todo`). */
  readonly notes?: string
  readonly todos?: DaemonTask["todos"]
  /** Hidden from the sidebar and the default `list`; worktree, branch and sessions untouched. */
  readonly archived?: boolean
  readonly vendor?: DaemonTask["vendor"]
  /** Raw engine launch command as given to `add --command` / `update --command`. */
  readonly command?: DaemonTask["command"]
  readonly prStatus?: DaemonTask["prStatus"]
  /** Engine reasoning/effort level, when the vendor supports one. */
  readonly modelEffort?: string
  /** Model pinned on the engine, in its own spelling. */
  readonly model?: string
  /** Auto-routing tier the engine fields were filled from, when one was. */
  readonly tier?: string
  /** Fan-out round marker shared by the siblings of one fan-out call. */
  readonly groupId?: string
  /** Language this task's user writes in, observed from their own prompts. */
  readonly observedLanguage?: DaemonTask["observedLanguage"]
  /** Durable daemon-owned background deletion state. */
  readonly deletion?: DaemonTask["deletion"]
  /** Durable rate-limit auto-resume schedule. */
  readonly quotaResume?: DaemonTask["quotaResume"]
  /** One-shot delayed start (`task.scheduleStart`). */
  readonly scheduledStart?: DaemonTask["scheduledStart"]
  readonly autoFixCi?: DaemonTask["autoFixCi"]
  readonly linkedWorkItem?: DaemonTask["linkedWorkItem"]
  /** The rove session (task + tab) that dispatched this task's creation. */
  readonly dispatcher?: DaemonTask["dispatcher"]
  /** Tree lineage: the task this one was spawned from. */
  readonly parentTaskId?: DaemonTask["parentTaskId"]
  /** The workspace-owner task whose directory this one runs in. */
  readonly sharesWorkspaceOf?: DaemonTask["sharesWorkspaceOf"]
  /** Engine cwd relative to `worktreePath`. */
  readonly cwdSubpath?: DaemonTask["cwdSubpath"]
  /** Parent-keyed live PTY that IS this task's conversation (migrated children). */
  readonly ptyAlias?: DaemonTask["ptyAlias"]
  /** Every prompt sent to this task must end in `rove api report`. */
  readonly requireReport?: DaemonTask["requireReport"]
  /** A checkout cut by `add --worktree-only`: no engine of its own, unlisted while it has a parent. */
  readonly worktreeOnly?: DaemonTask["worktreeOnly"]
  /** The task brief: the full delivered `add --prompt` text (never truncated). */
  readonly prompt?: DaemonTask["prompt"]
  /** The recorded fork point (`add --base-branch`) branch signals measure against. */
  readonly baseRef?: DaemonTask["baseRef"]
  /** Caller-chosen worktree directory name (`add --worktree-name`). */
  readonly worktreeName?: DaemonTask["worktreeName"]
  /** Origin repo of a moved task's worktree; omitted when it still lives under `repo`. */
  readonly gitRepo?: DaemonTask["gitRepo"]
  /** Secondary repos of a multi-repo task; omitted for a one-repo task. */
  readonly extraRepos?: DaemonTask["extraRepos"]
  /** Workspace backend when it is not the one `kind` implies; omitted otherwise. */
  readonly workspace?: WireWorkspace
  /** PRs the session opened from any directory (`rove api pr-attach`); omitted when none. */
  readonly sessionPrs?: DaemonTask["sessionPrs"]
  /** The worker's own outcome claim (`update --report-*`), where `prStatus` is the daemon's observation. */
  readonly report?: DaemonTask["report"]
  /** The worker's latest progress line (`update --progress`): stored only, delivered to no tab. */
  readonly progress?: DaemonTask["progress"]
  /** Which machine served this task. NEVER set by a daemon: the merging client stamps it after deserializing.
   *  Declared here so CLI and client types agree without casts. */
  readonly origin?: { readonly machineId: string; readonly hostLabel: string }
  /** The repo across machines (`repo-id.ts`): `host/owner/name`, else `root:<sha>`; absent outside a repo. */
  readonly repoId?: string
  readonly createdAt: string
  readonly updatedAt: string
}
