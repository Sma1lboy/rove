import { legendCap } from "@sma1lboy/rove-client/keys/help-groups.ts"
import type { SwipeAction } from "@sma1lboy/rove-ui/swipe-row.tsx"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { askBotMenu } from "../bots/ask-bot.ts"
import { inviteBot } from "../bots/bot-group-dialog.tsx"
import { canGroup } from "../bots/bot-groups.ts"
import { openBotLook } from "../bots/bot-look.tsx"
import { openSaveRole } from "../bots/bot-roles.tsx"
import { isBot, isConversation, isRoveBot } from "../bots/bots.ts"
import { startConversation } from "../bots/conversations/conversations.ts"
import { openChangeEngine } from "../engine-pick/session-engine.tsx"
import { t } from "../i18n/index.ts"
import { prefixHint } from "../keys/user-keys.ts"
import { everyRow } from "../lib/every-row.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { canShare, openShare } from "../relay/share/share-button.tsx"
import { canFork, codeHost, ownsCode } from "../review/code-home.ts"
import { prSettled } from "../review/pr-strip.ts"
import { archiveFlow } from "../sessions/archive/archive-flow.tsx"
import { openRetry } from "../sessions/retry.tsx"
import { newChatHere, openScratchShell, openTab } from "../sessions/task-dialogs.tsx"
import {
  deleteTaskDialog,
  fixChecksFlow,
  forgetProjectDialog,
  landFlow,
  openEditorFlow,
  syncBaseFlow,
} from "../sessions/task-flows.tsx"
import { FieldNotesDialog } from "../sessions/taskops-dialogs.tsx"
import { backToTasks, openCompare, openSessions } from "../shell/layout.ts"
import { tc } from "../shell/tui-copy.ts"
import { pinMenu } from "../spaces/pinned/pin-menu.ts"
import { splitMenu } from "../split/split-actions.tsx"
import { forgetUnsent } from "../transcript/outbox-store.ts"
import {
  type MenuItem,
  dialog,
  openNewSessionFrom,
  phoneRowMenu,
  startNewTask,
  startNewUngrouped,
  toast,
  tuckRare,
} from "../ui.ts"
import { ChoiceDialog, ConfirmDialog, TextDialog } from "../ui/controls/dialogs.tsx"
import { copy } from "../ui/copy-text.ts"
import { toggleMoveMode } from "./move-mode.ts"
import { isNoProject } from "./rail.ts"

const bound = (binding: string): Pick<MenuItem, "binding" | "key"> => ({
  binding,
  key: legendCap(binding) ?? undefined,
})

export interface ProjectInfo {
  readonly label: string
  readonly local: boolean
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

export function ungroupedMenu(model: AppModel): MenuItem[] {
  return [
    { label: t("menu.newChatNoFolder"), section: "open", run: () => startNewUngrouped() },
    {
      label: t("menu.newShell"),
      section: "open",
      run: () => void openScratchShell(model).catch((e) => toast(requestErrorText(e), "error")),
    },
  ]
}

function moveToProjectDialog(model: AppModel, task: TaskRow, saved: readonly string[]) {
  const ungrouped = isNoProject(task)
  const repos = saved.filter((repo) => !repo.startsWith("ssh://") && (ungrouped || repo !== task.repo))
  const choices = repos.map((repo) => {
    const name = repo.slice(repo.lastIndexOf("/") + 1)
    return { value: repo, label: repos.filter((other) => other.endsWith(`/${name}`)).length > 1 ? repo : name }
  })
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

export function rowSwipe(model: AppModel, task: TaskRow): { left?: SwipeAction; right: SwipeAction } {
  return {
    ...(isBot(task)
      ? {}
      : { left: { label: tc("tasks", "menu.archive"), tone: "neutral", run: () => void archiveFlow(model, task) } }),
    right: {
      label: task.pinned ? t("menu.unpin") : t("menu.pin"),
      tone: "accent",
      run: () =>
        void model
          .act("task.pin", { taskId: task.id, pinned: !task.pinned })
          .catch((e) => toast(requestErrorText(e), "error")),
    },
  }
}

function renameItem(model: AppModel, task: TaskRow): MenuItem {
  return {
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
  }
}

function pinItem(model: AppModel, task: TaskRow): MenuItem {
  return {
    label: task.pinned ? t("menu.unpin") : t("menu.pin"),
    section: "edit",
    phoneTop: true,
    ...bound("sidebar.pin"),
    run: () =>
      void model
        .act("task.pin", { taskId: task.id, pinned: !task.pinned })
        .catch((e) => toast(requestErrorText(e), "error")),
  }
}

const copyPath = (model: AppModel, task: TaskRow, what: string): void =>
  void model.client
    .request<{ task: { worktreePath?: string } }>("task.get", { taskId: task.id })
    .then((res) => copy(res.task.worktreePath, what))
    .catch((e) => toast(requestErrorText(e), "error"))

const copyIdItem = (task: TaskRow): MenuItem => ({
  label: tc("tasks", "menu.copyId"),
  section: "copy",
  run: () => void copy(task.id, t("menu.what.id")),
})
const newConversationItem = (model: AppModel, task: TaskRow): MenuItem => ({
  label: t("bots.newConversation"),
  section: "open",
  run: () => startConversation(model, task),
})

export function botManagementItems(model: AppModel, task: TaskRow): MenuItem[] {
  const items: MenuItem[] = task.machine ? [] : [newConversationItem(model, task)]
  if (!isRoveBot(task)) items.push({ label: t("bots.faceEdit"), section: "edit", run: () => openBotLook(model, task) })
  if (canGroup(task)) items.push({ label: t("bots.addToGroup"), section: "edit", run: () => inviteBot(model, task) })
  if (!isRoveBot(task) && !task.machine)
    items.push({ label: t("bots.roleSave"), section: "edit", run: () => openSaveRole(model, task) })
  items.push(renameItem(model, task), pinItem(model, task), copyIdItem(task), {
    label: tc("tasks", task.archived ? "menu.showBot" : "menu.hideBot"),
    section: "danger",
    run: () => void archiveFlow(model, task, "archive.botHidden"),
  })
  return items
}

function botMenu(model: AppModel, task: TaskRow): MenuItem[] {
  const items = botManagementItems(model, task)
  if (!task.machine)
    items.push({
      label: tc("tasks", "menu.deleteBot"),
      section: "danger",
      ...bound("sidebar.delete"),
      danger: true,
      run: () =>
        dialog.set(
          <ConfirmDialog
            title={tc("tasks", "confirm.deleteBotTitle", { title: task.label })}
            body={tc("tasks", "confirm.deleteBotBody")}
            confirmLabel={tc("tasks", "confirm.deleteBotConfirm")}
            onConfirm={() =>
              model.act<{ trash?: string }>("bots.delete", { taskId: task.id }).then((res) => {
                forgetUnsent(task.id)
                toast(tc("tasks", "toast.botDeleted", { title: task.label, path: res?.trash ?? "" }))
              })
            }
          />,
        ),
    })
  return items
}

function tabMenuItems(model: AppModel, task: TaskRow, tab: TabRow): MenuItem[] {
  return [
    {
      label: t("menu.closeTab"),
      section: "tab",
      phoneTop: true,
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
    },
    ...splitMenu(model, task.id, tab),
  ]
}

function openMenuItems(model: AppModel, task: TaskRow, tab: TabRow | null): MenuItem[] {
  const items: MenuItem[] = [{ label: t("menu.newChat"), section: "open", run: () => void newChatHere(model, task.id) }]
  if (!tab || tab.kind === "engine")
    items.push({
      label: t("menu.continueEngine"),
      section: "open",
      ...bound("chat.tab.fork"),
      run: () => openNewSessionFrom({ handoff: { taskId: task.id, tabId: tab?.id ?? "tab-1" } }),
    })
  items.push(...askBotMenu(model, task, tab))
  items.push({
    label: t("menu.newShell"),
    section: "open",
    run: () => void openTab(model, task.id, { kind: "shell" }).catch((e) => toast(requestErrorText(e), "error")),
  })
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
          .catch((e) => toast(requestErrorText(e), "error")),
    })
    items.push({
      label: t("menu.cancelStart"),
      section: "open",
      run: () =>
        void model.client
          .request("task.cancelScheduledStart", { taskId: task.id })
          .catch((e) => toast(requestErrorText(e), "error")),
    })
  }
  const host = codeHost(task)
  if (canFork(task)) {
    items.push({
      label: t("taskops.forkTitle"),
      section: "open",
      ...bound("chat.fork.new"),
      run: () => openNewSessionFrom({ forkOf: task.id }),
    })
  }
  if (task.hasPrompt && !(task.machine && task.workspaceOn)) {
    items.push({
      label: tc("tasks", "menu.runAgain"),
      section: "open",
      run: () => openNewSessionFrom({ runAgain: task.id }),
    })
    items.push({
      label: t("menu.retryEdit"),
      section: "open",
      rare: true,
      run: () => void openRetry(model, task),
    })
  }
  items.push({
    label: tc("tasks", "menu.openEditor"),
    section: "open",
    ...bound("tasks.openWorktree"),
    ...(host
      ? { rare: true, unavailable: t("elsewhere.editor", { host }) }
      : { run: () => void openEditorFlow(model, task) }),
  })
  return items
}

function editMenuItems(model: AppModel, task: TaskRow, local: boolean): MenuItem[] {
  const items: MenuItem[] = []
  if (task.groupTitle) {
    items.push({
      label: t("menu.ungroup"),
      section: "edit",
      run: () => void model.act("task.group", { taskId: task.id }),
    })
  } else if (task.groupId) {
    const groupId = task.groupId
    items.push({ label: t("compare.menu"), section: "open", run: () => openCompare(groupId) })
  }
  items.push(renameItem(model, task), pinItem(model, task))
  if (local && !task.archived) {
    items.push({
      label: tc("tasks", "menu.reorder"),
      section: "edit",
      rare: true,
      ...bound("sidebar.localMerge"),
      run: () => {
        backToTasks()
        toggleMoveMode()
      },
    })
  }
  const parent = task.parentTaskId ? everyRow(model).find((row) => row.id === task.parentTaskId) : undefined
  if (local && parent && parent.repo !== task.repo) {
    items.push({
      label: tc("tasks", "menu.moveOut"),
      section: "edit",
      phoneTop: true,
      run: () => void model.act("task.moveOut", { taskId: task.id }),
    })
  }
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
          .catch((e) => toast(requestErrorText(e), "error")),
    })
  }
  if (local) {
    items.push({
      label: t("menu.changeEngine"),
      section: "edit",
      rare: true,
      ...bound("tasks.cycleEngine"),
      run: () => openChangeEngine(model, task.id),
    })
  }
  return items
}

function gitAndTailMenuItems(model: AppModel, task: TaskRow): MenuItem[] {
  const c = model.client
  const items: MenuItem[] = []
  if (task.pr?.checkState === "failing") {
    items.push({
      label: tc("tasks", "menu.fixChecks"),
      section: "git",
      key: prefixHint("files.fixChecks"),
      run: () => void fixChecksFlow(model, task.id),
    })
  }
  if (ownsCode(task) && task.branch && !task.machine?.stale) {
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
  if (ownsCode(task) && task.branch && !prSettled(task, everyRow(model))) {
    items.push({
      label: codeHost(task) ? t("taskops.publishButton") : tc("tasks", "menu.land"),
      section: "git",
      run: () => void landFlow(model, task),
    })
  }
  const copies: MenuItem[] = [{ label: t("menu.copyWhat.id"), run: () => void copy(task.id, t("menu.what.id")) }]
  if (task.branch)
    copies.push({ label: t("menu.copyWhat.branch"), run: () => void copy(task.branch, t("menu.what.branch")) })
  copies.push({ label: t("menu.copyWhat.path"), run: () => copyPath(model, task, t("menu.what.path")) })
  items.push({ label: t("menu.copy"), section: "copy", children: copies })
  if (canShare(task)) {
    items.push({
      label: t("guest.menuShare"),
      section: "copy",
      run: () => openShare(model, task),
    })
  }
  items.push({
    label: tc("tasks", task.archived ? "menu.unarchive" : "menu.archive"),
    section: "danger",
    phoneTop: true,
    run: () => void archiveFlow(model, task),
  })
  items.push({
    label: t("menu.removeSession"),
    section: "danger",
    ...bound("sidebar.delete"),
    danger: true,
    run: () => dialog.set(deleteTaskDialog(model, task)),
  })
  return items
}

export function sessionTabMenu(model: AppModel, task: TaskRow, tab: TabRow, phone: boolean): MenuItem[] {
  return (phone ? phoneRowMenu : tuckRare)(taskMenu(model, task, tab), t("menu.more"))
}

export function taskMenu(model: AppModel, task: TaskRow, tab: TabRow | null): MenuItem[] {
  return withPinItem(model, task, sessionMenu(model, task, tab))
}

function withPinItem(model: AppModel, task: TaskRow, items: MenuItem[]): MenuItem[] {
  const pin = pinMenu(model, task)
  const at = items.findIndex((item) => item.section === "copy" || item.section === "danger")
  if (!pin) return items
  return at < 0 ? [...items, pin] : [...items.slice(0, at), pin, ...items.slice(at)]
}

function sessionMenu(model: AppModel, task: TaskRow, tab: TabRow | null): MenuItem[] {
  const items = tab ? tabMenuItems(model, task, tab) : []
  if (isBot(task)) return [...items, ...botMenu(model, task)]
  if (isConversation(task)) {
    const ends = gitAndTailMenuItems(model, task).filter((item) => item.section === "danger")
    return [newConversationItem(model, task), renameItem(model, task), pinItem(model, task), copyIdItem(task), ...ends]
  }
  const local = !task.machine
  return [
    ...items,
    ...openMenuItems(model, task, tab),
    ...editMenuItems(model, task, local),
    ...gitAndTailMenuItems(model, task),
  ]
}
