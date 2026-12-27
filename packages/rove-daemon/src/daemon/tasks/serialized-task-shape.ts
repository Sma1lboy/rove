import type { WireWorkspace } from "../../workspace.ts"
import type { DaemonTask } from "../contracts/contracts.ts"

export interface SerializedTask {
  readonly id: string
  readonly title: string
  readonly repo: string
  readonly branch: string
  readonly worktreePath: string
  readonly kind: "task" | "dir"
  readonly noProject?: boolean
  readonly connector?: string
  readonly routine?: DaemonTask["routine"]
  readonly status: DaemonTask["status"]
  readonly pinned: boolean
  readonly kept?: boolean
  readonly notes?: string
  readonly todos?: DaemonTask["todos"]
  readonly archived?: boolean
  readonly vendor?: DaemonTask["vendor"]
  readonly command?: DaemonTask["command"]
  readonly prStatus?: DaemonTask["prStatus"]
  readonly modelEffort?: string
  readonly model?: string
  readonly profile?: string
  readonly groupId?: string
  readonly groupTitle?: string
  readonly observedLanguage?: DaemonTask["observedLanguage"]
  readonly deletion?: DaemonTask["deletion"]
  readonly quotaResume?: DaemonTask["quotaResume"]
  readonly scheduledStart?: DaemonTask["scheduledStart"]
  readonly autoFixCi?: DaemonTask["autoFixCi"]
  readonly linkedWorkItem?: DaemonTask["linkedWorkItem"]
  readonly dispatcher?: DaemonTask["dispatcher"]
  readonly parentTaskId?: DaemonTask["parentTaskId"]
  readonly sharesWorkspaceOf?: DaemonTask["sharesWorkspaceOf"]
  readonly cwdSubpath?: DaemonTask["cwdSubpath"]
  readonly ptyAlias?: DaemonTask["ptyAlias"]
  readonly requireReport?: DaemonTask["requireReport"]
  readonly worktreeOnly?: DaemonTask["worktreeOnly"]
  readonly worktreeRemoved?: DaemonTask["worktreeRemoved"]
  readonly prompt?: DaemonTask["prompt"]
  readonly hasPrompt?: true
  readonly baseRef?: DaemonTask["baseRef"]
  readonly worktreeName?: DaemonTask["worktreeName"]
  readonly gitRepo?: DaemonTask["gitRepo"]
  readonly extraRepos?: DaemonTask["extraRepos"]
  readonly workspace?: WireWorkspace
  readonly sessionPrs?: DaemonTask["sessionPrs"]
  readonly report?: DaemonTask["report"]
  readonly progress?: DaemonTask["progress"]
  readonly origin?: { readonly machineId: string; readonly hostLabel: string; readonly stale?: boolean }
  readonly repoId?: string
  readonly createdAt: string
  readonly updatedAt: string
}
