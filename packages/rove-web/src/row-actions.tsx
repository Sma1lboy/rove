/**
 * Right-click menus for rail rows, in the TUI's order (`tui/panes/sidebar/
 * tree-menu.ts`): tab rows add Close tab, task rows carry the task verbs,
 * project headers carry the project verbs. A verb with a rail key names its TUI binding id,
 * so the key that runs it and the chord shown beside it are the user's (`keybindings.yaml`).
 */

import { legendCap } from "@sma1lboy/rove-client/keys/help-groups.ts"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { ChoiceDialog, ConfirmDialog, TextDialog } from "./dialogs.tsx"
import { ChangeEngineDialog, type EngineCurrent } from "./engine-dialog.tsx"
import { t } from "./i18n/index.ts"
import { openCompare, openSessions } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { moveMode, setMoveMode } from "./move-mode.ts"
import { NewChatDialog } from "./new-chat-dialog.tsx"
import { startNewTask, startNewUngrouped } from "./new-session-view.tsx"
import { isNoProject } from "./rail.ts"
import { openRetry } from "./retry.tsx"
import { splitMenu } from "./split-actions.tsx"
import { newChatHere, openScratchShell, openTab } from "./task-dialogs.tsx"
import {
  archiveFlow,
  deleteTaskDialog,
  fixChecksFlow,
  forgetProjectDialog,
  landFlow,
  openEditorFlow,
  syncBaseFlow,
} from "./task-flows.tsx"
import { FieldNotesDialog, RunAgainDialog } from "./taskops-dialogs.tsx"
import { tc } from "./tui-copy.ts"
import { type MenuItem, dialog, openNewSessionFrom, toast } from "./ui.ts"
import type { SwipeAction } from "./ui/swipe-row.tsx"
import { prefixHint } from "./user-keys.ts"

const STATUSES = ["backlog", "in_progress", "in_review", "done", "canceled", "error"] as const
const STATUS_KEYS: Record<(typeof STATUSES)[number], string> = {
  backlog: "status.backlog",
  in_progress: "status.inProgress",
  in_review: "status.inReview",
  done: "status.done",
  canceled: "status.canceled",
  error: "status.error",
}

/** A menu entry that mirrors a rail key: the binding it runs by, and the chord it shows. */
const bound = (binding: string): Pick<MenuItem, "binding" | "key"> => ({
  binding,
  key: legendCap(binding) ?? undefined,
})

export async function copy(text: string | null | undefined, what: string): Promise<void> {
  if (!text) {
    toast(t("menu.nothingToCopy", { what }), "error")
    return
  }
  try {
    await navigator.clipboard.writeText(text)
    toast(t("menu.copied", { text }))
  } catch {
    toast(t("menu.copyFailed"), "error")
  }
}

/** What a project header knows about its place in the rail: the projects a move would land it beside. */
export interface ProjectInfo {
  readonly label: string
  /** A project of this machine: another machine's header is read-only here. */
  readonly local: boolean
  /** The topmost movable project, the one right above and the one right below; null where a move that way is dead. */
  readonly top: string | null
  readonly above: string | null
  readonly below: string | null
}

export function projectMenu(model: AppModel, repo: string, info: ProjectInfo): MenuItem[] {
  const items: MenuItem[] = [{ label: t("menu.newTask"), section: "open", run: () => startNewTask(repo) }]
  const move = (label: string, target: string | null, side: "before" | "after"): void => {
    if (target === null) return
    items.push({
      label,
      section: "edit",
      run: () =>
        void model.client
          .request("project.move", { repo, target, side })
          .catch((e) => toast(tc("tasks", "toast.moveFailed", { error: String(e) }), "error")),
    })
  }
  move(tc("tasks", "menu.moveToTop"), info.top, "before")
  move(tc("tasks", "menu.moveProjectUp"), info.above, "before")
  move(tc("tasks", "menu.moveProjectDown"), info.below, "after")
  items.push({ label: t("menu.viewSessions"), section: "open", run: () => openSessions(repo) })
  items.push({
    label: tc("tasks", "menu.fieldNotes"),
    section: "notes",
    run: () => dialog.set(<FieldNotesDialog model={model} repo={repo} />),
  })
  if (info.local) {
    items.push({
      label: tc("tasks", "menu.forgetProject"),
      section: "danger",
      danger: true,
      run: () => dialog.set(forgetProjectDialog(model, repo, info.label)),
    })
  }
  return items
}

/** The Ungrouped header's verbs: a conversation or a shell that lives in no project. */
export function ungroupedMenu(model: AppModel): MenuItem[] {
  return [
    { label: t("menu.newChatNoFolder"), section: "open", run: () => startNewUngrouped() },
    {
      label: t("menu.newShell"),
      section: "open",
      run: () => void openScratchShell(model).catch((e) => toast(String(e), "error")),
    },
  ]
}

/** Shift+M / "Reorder": j/k then move the cursor row at its level; the rail owns the keys, so hand it focus. */
function enterMoveMode(): void {
  setMoveMode(!moveMode.get())
  document.querySelector<HTMLElement>(".rail")?.focus()
}

/** Where a task can regroup: Ungrouped first (a directory session in a project), then this machine's other saved projects. Moving only regroups; the checkout stays. */
function moveToProjectDialog(model: AppModel, task: TaskRow, saved: readonly string[]) {
  const ungrouped = isNoProject(task)
  const repos = saved.filter((repo) => !repo.startsWith("ssh://") && (ungrouped || repo !== task.repo))
  const choices = repos.map((repo) => {
    const name = repo.slice(repo.lastIndexOf("/") + 1)
    return { value: repo, label: repos.filter((other) => other.endsWith(`/${name}`)).length > 1 ? repo : name }
  })
  // `""` is no repo path: it stands for Ungrouped, which holds directory sessions only.
  if (task.kind === "dir" && !ungrouped) choices.unshift({ value: "", label: tc("tasks", "moveToProject.ungrouped") })
  if (choices.length === 0) {
    toast(tc("tasks", "moveToProject.empty"), "error")
    return null
  }
  return (
    <ChoiceDialog
      title={tc("tasks", "moveToProject.title")}
      choices={choices}
      onPick={async (repo) => {
        await model.client.request("task.moveToProject", { taskId: task.id, repo: repo || null })
        toast(tc("tasks", "toast.movedToProject", { project: choices.find((c) => c.value === repo)?.label ?? repo }))
      }}
    />
  )
}

/** A phone's swipes on a session row, the long-press menu's two most-used entries: left archives, right pins. */
export function rowSwipe(model: AppModel, task: TaskRow): { left: SwipeAction; right: SwipeAction } {
  return {
    left: { label: tc("tasks", "menu.archive"), tone: "neutral", run: () => void archiveFlow(model, task) },
    right: {
      label: task.pinned ? t("menu.unpin") : t("menu.pin"),
      tone: "accent",
      run: () =>
        void model.act("task.pin", { taskId: task.id, pinned: !task.pinned }).catch((e) => toast(String(e), "error")),
    },
  }
}

export function taskMenu(model: AppModel, task: TaskRow, tab: TabRow | null): MenuItem[] {
  const c = model.client
  const items: MenuItem[] = []
  if (tab) {
    items.push({
      label: t("menu.closeTab"),
      section: "tab",
      run: () =>
        dialog.set(
          <ConfirmDialog
            title={t("confirm.closeTabTitle", { tab: tab.title ?? tab.engineName ?? tab.id })}
            body={t("confirm.closeTabBody")}
            confirmLabel={t("menu.closeTab")}
            onConfirm={async () => {
              await model.closeTab(task.id, tab.id)
            }}
          />,
        ),
    })
    items.push(...splitMenu(model, task.id, tab))
  }

  // Open: what starts work in this task.
  // A click starts a child task sharing this directory on the engine this project used last (the TUI's ctrl+t); the picker is its own item.
  items.push({
    label: t("menu.newChat"),
    section: "open",
    run: () => void newChatHere(model, task.id),
  })
  items.push({
    label: t("menu.newChatPick"),
    section: "open",
    rare: true,
    run: () => dialog.set(<NewChatDialog model={model} taskId={task.id} />),
  })
  // Moves the conversation (tab-scoped from a tab's menu) to another engine in this directory.
  items.push({
    label: t("menu.continueEngine"),
    section: "open",
    rare: true,
    ...bound("chat.tab.fork"),
    run: () => dialog.set(<NewChatDialog model={model} taskId={task.id} context="continue" sourceTabId={tab?.id} />),
  })
  items.push({
    label: t("menu.newShell"),
    section: "open",
    run: () => void openTab(model, task.id, { kind: "shell" }).catch((e) => toast(String(e), "error")),
  })
  // Stacks a new task on this one's branch; only a single-repo managed branch on this machine resolves as a base here.
  if (
    task.kind === "task" &&
    task.ownsBranch === true &&
    task.branch &&
    !task.sharesWorkspaceOf &&
    !task.machine &&
    !task.extraRepoCount
  ) {
    items.push({
      label: tc("tasks", "menu.newTaskFromBranch"),
      section: "open",
      rare: true,
      run: () => openNewSessionFrom({ repo: task.repo, baseBranch: task.branch, worktree: true }),
    })
  }
  if (task.startsAt) {
    items.push({
      label: t("menu.startNow"),
      section: "open",
      run: () =>
        void model.client
          .request("task.startScheduledNow", { taskId: task.id })
          .catch((e) => toast(String(e), "error")),
    })
    items.push({
      label: t("menu.cancelStart"),
      section: "open",
      run: () =>
        void model.client
          .request("task.cancelScheduledStart", { taskId: task.id })
          .catch((e) => toast(String(e), "error")),
    })
  }
  if (task.hasPrompt) {
    items.push({
      label: tc("tasks", "menu.runAgain"),
      section: "open",
      run: () => dialog.set(<RunAgainDialog model={model} task={task} />),
    })
    items.push({
      label: t("menu.retryEdit"),
      section: "open",
      rare: true,
      run: () => void openRetry(model, task),
    })
  }
  // A task on another machine runs its verbs there; what only this machine can do stays off its menu:
  // an editor on its files, the local rail order, and this machine's engine list.
  const local = !task.machine
  if (local) {
    items.push({
      label: tc("tasks", "menu.openEditor"),
      section: "open",
      ...bound("tasks.openWorktree"),
      run: () => void openEditorFlow(model, task.id),
    })
  }

  // A parallel round's attempts side by side, from any one of them.
  if (task.groupId) {
    const groupId = task.groupId
    items.push({ label: t("compare.menu"), section: "open", run: () => openCompare(groupId) })
  }

  // Edit: the task's own fields and place in the rail.
  items.push({
    label: t("menu.rename"),
    section: "edit",
    ...bound("sidebar.rename"),
    run: () =>
      dialog.set(
        <TextDialog
          title={t("menu.rename")}
          initial={task.title}
          submitLabel={t("dialog.save")}
          onSubmit={(title) => model.act("task.rename", { taskId: task.id, title }).then(() => {})}
        />,
      ),
  })
  items.push({
    label: task.pinned ? t("menu.unpin") : t("menu.pin"),
    section: "edit",
    ...bound("sidebar.pin"),
    run: () =>
      void model.act("task.pin", { taskId: task.id, pinned: !task.pinned }).catch((e) => toast(String(e), "error")),
  })
  // An archived task has no rail row to move.
  if (local && !task.archived) {
    items.push({
      label: tc("tasks", "menu.reorder"),
      section: "edit",
      rare: true,
      ...bound("sidebar.localMerge"),
      run: () => enterMoveMode(),
    })
  }
  items.push({
    label: t("menu.setStatus"),
    section: "edit",
    children: STATUSES.map(
      (s): MenuItem => ({
        label: t(STATUS_KEYS[s]),
        checked: s === task.status,
        run: () =>
          void model.act("task.setStatus", { taskId: task.id, status: s }).catch((e) => toast(String(e), "error")),
      }),
    ),
  })
  // Top-level, local, single-repo rows only; the daemon refuses the rest (`update --project`).
  if (local && !task.routine && !task.parentTaskId && !task.extraRepoCount) {
    items.push({
      label: tc("tasks", "menu.moveToProject"),
      section: "edit",
      rare: true,
      run: () =>
        void model.client
          .request<{ repos: string[] }>("repos.list")
          .then((res) => {
            const picker = moveToProjectDialog(model, task, res.repos)
            if (picker) dialog.set(picker)
          })
          .catch((e) => toast(String(e), "error")),
    })
  }
  if (local) {
    items.push({
      label: t("menu.changeEngine"),
      section: "edit",
      rare: true,
      // The menu picks; the key cycles (TUI: `tasks.cycleEngine` hint on the picker entry).
      ...bound("tasks.cycleEngine"),
      run: () =>
        dialog.set(
          <ChangeEngineDialog
            model={model}
            current={async () =>
              (await model.client.request<{ task: EngineCurrent }>("task.get", { taskId: task.id })).task
            }
            onSet={async (pick) => {
              await model.client.request("task.setEngine", {
                taskId: task.id,
                engine: pick.engine.id,
                ...(pick.effort === undefined ? {} : { effort: pick.effort }),
                ...(pick.model === undefined ? {} : { model: pick.model }),
              })
              toast(tc("tasks", "toast.engineSwitched", { engine: pick.engine.name }))
            }}
          />,
        ),
    })
  }

  // Git: the branch and its PR.
  if (task.pr?.checkState === "failing") {
    items.push({
      label: tc("tasks", "menu.fixChecks"),
      section: "git",
      key: prefixHint("files.fixChecks"),
      run: () => void fixChecksFlow(model, task.id, t("taskops.fixSent")),
    })
  }
  // Sync with base runs this daemon's merge; another machine's worktree is not here.
  if (task.kind === "task" && task.branch && local) {
    items.push({
      label: tc("tasks", "menu.syncBase"),
      section: "git",
      rare: true,
      key: prefixHint("files.syncBase"),
      run: () => void syncBaseFlow(model, task.id),
    })
  }
  if (task.branch) {
    items.push({
      label: t("menu.renameBranch"),
      section: "git",
      rare: true,
      ...bound("tasks.renameBranch"),
      run: () =>
        dialog.set(
          <TextDialog
            title={t("menu.renameBranch")}
            initial={task.branch}
            submitLabel={t("dialog.save")}
            onSubmit={(branch) => c.request("task.setBranch", { taskId: task.id, branch }).then(() => {})}
          />,
        ),
    })
  }
  if (task.kind === "task" && task.branch) {
    items.push({ label: t("menu.land"), section: "git", run: () => void landFlow(model, task) })
  }

  // Copy: one entry, its choices a level down.
  const copies: MenuItem[] = [{ label: t("menu.copyWhat.id"), run: () => void copy(task.id, t("menu.what.id")) }]
  if (task.branch)
    copies.push({ label: t("menu.copyWhat.branch"), run: () => void copy(task.branch, t("menu.what.branch")) })
  copies.push({
    label: t("menu.copyWhat.path"),
    run: () =>
      void c
        .request<{ task: { worktreePath?: string } }>("task.get", { taskId: task.id })
        .then((res) => copy(res.task.worktreePath, t("menu.what.path")))
        .catch((e) => toast(String(e), "error")),
  })
  items.push({ label: t("menu.copy"), section: "copy", children: copies })

  // Hides the row and its children; opening the project again brings an archived main back.
  items.push({
    label: tc("tasks", task.archived ? "menu.unarchive" : "menu.archive"),
    section: "danger",
    run: () => void archiveFlow(model, task),
  })
  items.push({
    // Say what goes: a conversation in a folder (a project's checkout included) or a task with its worktree.
    label: t("menu.removeSession"),
    section: "danger",
    ...bound("sidebar.delete"),
    danger: true,
    run: () => dialog.set(deleteTaskDialog(model, task)),
  })
  return items
}
