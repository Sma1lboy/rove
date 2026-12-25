import { roveApiInvocation } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { userFacingErrorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { taskCwd } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import {
  type IssueChatPlacement,
  issueChatTaskTitle,
  issueProjectPrompt,
} from "@sma1lboy/rove-core/state/issues/issue-chat.ts"
import {
  type EnginePick,
  setLastActiveVendor,
  setLastEnginePick,
} from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import { addSavedRepo } from "@sma1lboy/rove-core/state/repos/repos.ts"
import type { Task, VendorId } from "@sma1lboy/rove-core/types/task.ts"
import type { Issue } from "@sma1lboy/rove-daemon/daemon/stores/issues-store.ts"
import { getDefaultPtyRegistry } from "../../../tui/panes/terminal/registry"
import { buildIssueChatBackgroundSpawn } from "../../../tui/workspace/issue-chat-spawn"
import { useT } from "../../i18n"
import { setTaskTabs } from "../tabs/terminal-tabs-shared"

export interface IssueChatStart {
  readonly repoRoot: string
  readonly issue: Issue
  readonly vendor: VendorId
  readonly pins: EnginePick
  readonly placement: IssueChatPlacement
  readonly jump: boolean
}

export interface IssueChatOrchestrator {
  createTask(input: { repo: string; title?: string; vendor?: VendorId } & EnginePick): Promise<Task>
  ensureProject(repo: string): Promise<string>
  openDirectoryTask(input: { dir: string; vendor?: VendorId } & EnginePick): Promise<Task>
  ensureWorktree(id: string): Promise<string>
  mutateIssue(repoRoot: string, op: unknown): Promise<unknown>
}

export interface UseIssueChatResult {
  readonly start: (request: IssueChatStart) => Promise<void>
}

export function useIssueChat(
  orch: IssueChatOrchestrator,
  hooks: {
    selectTask: (id: string) => void
    enterTask: (id: string) => Promise<void>
    closeKanban: () => void
    notifyError: (message: string) => void
    notifyInfo: (message: string) => void
  },
): UseIssueChatResult {
  const t = useT()

  async function enter(taskId: string): Promise<void> {
    hooks.closeKanban()
    hooks.selectTask(taskId)
    await hooks.enterTask(taskId)
  }

  async function finish(request: IssueChatStart, enterTaskId: string): Promise<void> {
    if (request.jump) await enter(enterTaskId)
    else hooks.notifyInfo(t("kanban.detail.startedBackground", { title: issueChatTaskTitle(request.issue) }))
  }

  async function startProjectTab(request: IssueChatStart, api: string): Promise<void> {
    const { repoRoot, issue, vendor, pins } = request
    await orch.mutateIssue(repoRoot, { type: "setStatus", id: issue.id, status: "doing" }).catch((err: unknown) => {
      console.error("[rove kanban] issue setStatus failed:", err)
      hooks.notifyError(t("kanban.statusFailed", { id: String(issue.id), error: userFacingErrorMessage(err) }))
    })
    const child = await orch.openDirectoryTask({ dir: await orch.ensureProject(repoRoot), vendor, ...pins })
    const spawn = buildIssueChatBackgroundSpawn({
      issue,
      taskId: child.id,
      repoRoot,
      worktreePath: taskCwd(child),
      vendor,
      pins,
      api,
      kind: child.kind,
      prompt: issueProjectPrompt(issue, api),
    })
    getDefaultPtyRegistry().acquire(spawn.ptyKey, taskCwd(child), {
      command: spawn.command,
      initialInput: spawn.initialInput,
      firstMessage: spawn.firstMessage,
      engineBin: spawn.engineBin,
      engineVendor: spawn.engineVendor,
    })
    setTaskTabs(child.id, spawn.tabsSnapshot)
    await finish(request, child.id)
  }

  async function startWorktreeTask(request: IssueChatStart, api: string): Promise<{ task: Task }> {
    const { repoRoot, issue, vendor, pins } = request
    setLastActiveVendor(vendor)
    addSavedRepo(repoRoot)
    const task = await orch.createTask({ repo: repoRoot, title: issueChatTaskTitle(issue), vendor, ...pins })
    await orch.mutateIssue(repoRoot, { type: "link", id: issue.id, taskId: task.id }).catch((err: unknown) => {
      console.error("[rove kanban] issue link failed:", err)
      hooks.notifyError(t("kanban.linkFailed", { id: String(issue.id), error: userFacingErrorMessage(err) }))
    })
    const worktreePath = await orch.ensureWorktree(task.id)
    const spawn = buildIssueChatBackgroundSpawn({ issue, taskId: task.id, repoRoot, worktreePath, vendor, pins, api })
    getDefaultPtyRegistry().acquire(spawn.ptyKey, worktreePath, {
      command: spawn.command,
      initialInput: spawn.initialInput,
      firstMessage: spawn.firstMessage,
      engineBin: spawn.engineBin,
      engineVendor: spawn.engineVendor,
    })
    setTaskTabs(task.id, spawn.tabsSnapshot)
    return { task }
  }

  async function start(request: IssueChatStart): Promise<void> {
    setLastEnginePick(request.vendor, request.pins)
    try {
      const api = roveApiInvocation()
      if (request.placement === "project") {
        await startProjectTab(request, api)
        return
      }
      const { task } = await startWorktreeTask(request, api)
      await finish(request, task.id)
    } catch (err) {
      hooks.notifyError(t("tasks.toast.issueChatFailed", { error: userFacingErrorMessage(err) }))
    }
  }

  return { start }
}
