import { rollupPr } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { isRemoteRepoKey } from "@sma1lboy/rove-core/state/repos/repos.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { BOT_CHAT_CONNECTOR, runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import { workspaceCapabilities } from "@sma1lboy/rove-daemon/workspace.ts"
import type { TreeRow } from "./tree-core"

export type TreeMenuAction =
  | "moveToProject"
  | "open"
  | "toggleFold"
  | "forgetProject"
  | "fieldNotes"
  | "newChat"
  | "newShell"
  | "continueEngine"
  | "newScratchChat"
  | "newScratchShell"
  | "newTask"
  | "newTaskFromBranch"
  | "rename"
  | "pin"
  | "reorder"
  | "moveToTop"
  | "moveProjectUp"
  | "moveProjectDown"
  | "runAgain"
  | "muteNotifications"
  | "copyId"
  | "copyBranch"
  | "copyPath"
  | "openEditor"
  | "renameBranch"
  | "changeEngine"
  | "fixChecks"
  | "rerunChecks"
  | "syncBase"
  | "resolveConflicts"
  | "abortOperation"
  | "land"
  | "archive"
  | "delete"

export const TREE_MENU_SECTIONS = ["open", "edit", "git", "copy", "more", "danger"] as const
export type TreeMenuSection = (typeof TREE_MENU_SECTIONS)[number]

const SECTION_OF: Readonly<Record<TreeMenuAction, TreeMenuSection>> = {
  open: "open",
  newTask: "open",
  newScratchChat: "open",
  newScratchShell: "open",
  newChat: "open",
  newShell: "open",
  runAgain: "open",
  openEditor: "open",
  rename: "edit",
  pin: "edit",
  moveToTop: "edit",
  moveProjectUp: "edit",
  moveProjectDown: "edit",
  fieldNotes: "edit",
  fixChecks: "git",
  syncBase: "git",
  resolveConflicts: "git",
  abortOperation: "git",
  land: "git",
  copyId: "copy",
  copyBranch: "copy",
  copyPath: "copy",
  toggleFold: "more",
  continueEngine: "more",
  newTaskFromBranch: "more",
  reorder: "more",
  muteNotifications: "more",
  moveToProject: "more",
  renameBranch: "more",
  changeEngine: "more",
  rerunChecks: "more",
  archive: "danger",
  delete: "danger",
  forgetProject: "danger",
}

export function treeMenuSection(action: TreeMenuAction): TreeMenuSection {
  return SECTION_OF[action]
}

export interface TreeMenuItem {
  readonly action: TreeMenuAction
  readonly labelKey: string
  readonly danger?: boolean
  readonly bindingId?: string
}

export interface TreeMenuContext {
  readonly projectMovable?: boolean
  readonly projectFirst?: boolean
  readonly projectLast?: boolean
  readonly operationPaused?: boolean
  readonly notificationsMuted?: boolean
  readonly settled?: boolean
  readonly codeAway?: "session" | "files"
  readonly scratchSection?: boolean
  readonly movesOut?: boolean
}

function newTabVerbs(ctx: TreeMenuContext): TreeMenuItem[] {
  if (ctx.codeAway === "session") return [{ action: "newShell", labelKey: "tasks.menu.newShell" }]
  return [
    { action: "newChat", labelKey: "tasks.menu.newChat" },
    { action: "newShell", labelKey: "tasks.menu.newShell" },
    { action: "continueEngine", labelKey: "tasks.menu.continueEngine", bindingId: "chat.tab.fork" },
  ]
}

function stackVerbs(task: Task): TreeMenuItem[] {
  const stackable =
    workspaceCapabilities(task).ownsBranch &&
    task.branch !== "" &&
    !task.sharesWorkspaceOf &&
    !task.extraRepos?.length &&
    (task.origin?.machineId ?? "local") === "local" &&
    !isRemoteRepoKey(task.repo)
  return stackable ? [{ action: "newTaskFromBranch", labelKey: "tasks.menu.newTaskFromBranch" }] : []
}

function canMoveToProject(task: Task): boolean {
  return (
    !task.routine &&
    !task.parentTaskId &&
    !task.sharesWorkspaceOf &&
    !task.extraRepos?.length &&
    (task.origin?.machineId ?? "local") === "local" &&
    !isRemoteRepoKey(task.repo)
  )
}

function botVerbs(task: Task): TreeMenuItem[] {
  const chat = task.connector === BOT_CHAT_CONNECTOR
  const [hide, show, drop] = chat ? ["archive", "unarchive", "delete"] : ["hideBot", "showBot", "deleteBot"]
  return [
    { action: "rename", labelKey: "tasks.menu.rename", bindingId: "sidebar.rename" },
    {
      action: "pin",
      labelKey: task.pinned === true ? "tasks.menu.unpin" : "tasks.menu.pin",
      bindingId: "sidebar.pin",
    },
    { action: "copyId", labelKey: "tasks.menu.copyId" },
    { action: "archive", labelKey: `tasks.menu.${task.archived === true ? show : hide}` },
    { action: "delete", labelKey: `tasks.menu.${drop}`, danger: true, bindingId: "sidebar.delete" },
  ]
}

function taskVerbs(task: Task, ctx: TreeMenuContext): TreeMenuItem[] {
  const verbs: TreeMenuItem[] = [{ action: "rename", labelKey: "tasks.menu.rename", bindingId: "sidebar.rename" }]
  verbs.push({
    action: "pin",
    labelKey: task.pinned === true ? "tasks.menu.unpin" : "tasks.menu.pin",
    bindingId: "sidebar.pin",
  })
  verbs.push({ action: "reorder", labelKey: "tasks.menu.reorder", bindingId: "sidebar.localMerge" })
  const away = ctx.codeAway === "session"
  if (!away && (task.hasPrompt || task.prompt !== undefined))
    verbs.push({ action: "runAgain", labelKey: "tasks.menu.runAgain" })
  verbs.push({
    action: "muteNotifications",
    labelKey: ctx.notificationsMuted === true ? "tasks.menu.unmuteNotifications" : "tasks.menu.muteNotifications",
  })
  if (ctx.movesOut) verbs.push({ action: "moveToProject", labelKey: "tasks.menu.moveOut" })
  if (canMoveToProject(task)) verbs.push({ action: "moveToProject", labelKey: "tasks.menu.moveToProject" })
  verbs.push({ action: "copyId", labelKey: "tasks.menu.copyId" })
  if (task.branch !== "") verbs.push({ action: "copyBranch", labelKey: "tasks.menu.copyBranch" })
  if (task.worktreePath !== "") verbs.push({ action: "copyPath", labelKey: "tasks.menu.copyPath" })
  if (!away) verbs.push({ action: "openEditor", labelKey: "tasks.menu.openEditor", bindingId: "tasks.openWorktree" })
  if (task.branch !== "")
    verbs.push({ action: "renameBranch", labelKey: "tasks.menu.renameBranch", bindingId: "tasks.renameBranch" })
  verbs.push({ action: "changeEngine", labelKey: "tasks.menu.changeEngine", bindingId: "tasks.cycleEngine" })
  if (rollupPr(task)?.checkState === "failing") {
    if (!away) verbs.push({ action: "fixChecks", labelKey: "tasks.menu.fixChecks", bindingId: "files.fixChecks" })
    verbs.push({ action: "rerunChecks", labelKey: "tasks.menu.rerunChecks" })
  }
  const lands = ctx.codeAway === "files" || (workspaceCapabilities(task).ownsBranch && task.branch !== "")
  if (lands) {
    verbs.push({ action: "syncBase", labelKey: "tasks.menu.syncBase", bindingId: "files.syncBase" })
  }
  if (ctx.operationPaused === true) {
    verbs.push({ action: "resolveConflicts", labelKey: "tasks.menu.resolveConflicts" })
    verbs.push({ action: "abortOperation", labelKey: "tasks.menu.abortOperation" })
  }
  if (lands && ctx.settled !== true) {
    verbs.push({ action: "land", labelKey: ctx.codeAway ? "tasks.menu.publish" : "tasks.menu.land" })
  }
  verbs.push({ action: "archive", labelKey: task.archived === true ? "tasks.menu.unarchive" : "tasks.menu.archive" })
  verbs.push({
    action: "delete",
    labelKey: "tasks.menu.delete",
    danger: true,
    bindingId: "sidebar.delete",
  })
  return verbs
}

export function treeMenuItems(row: TreeRow, ctx: TreeMenuContext = {}): TreeMenuItem[] {
  if (row.kind === "project" && ctx.scratchSection === true) {
    return [
      { action: "newScratchChat", labelKey: "tasks.menu.newScratchChat" },
      { action: "newScratchShell", labelKey: "tasks.menu.newShell" },
    ]
  }
  if (row.kind === "project") {
    const items: TreeMenuItem[] = [{ action: "newTask", labelKey: "tasks.menu.newTask", bindingId: "task.new" }]
    if (ctx.projectMovable) {
      if (!ctx.projectFirst) {
        items.push(
          { action: "moveToTop", labelKey: "tasks.menu.moveToTop" },
          { action: "moveProjectUp", labelKey: "tasks.menu.moveProjectUp" },
        )
      }
      if (!ctx.projectLast) items.push({ action: "moveProjectDown", labelKey: "tasks.menu.moveProjectDown" })
    }
    items.push(
      { action: "fieldNotes", labelKey: "tasks.menu.fieldNotes" },
      { action: "forgetProject", labelKey: "tasks.menu.forgetProject", danger: true },
    )
    return items
  }
  if (row.kind === "worktree" && runsBot(row.task.connector)) return botVerbs(row.task)
  if (row.kind === "worktree") {
    const items: TreeMenuItem[] = []
    if (row.fold) {
      items.push({
        action: "toggleFold",
        labelKey: row.fold.collapsed ? "tasks.menu.expandChildren" : "tasks.menu.collapseChildren",
      })
    }
    return [...items, ...newTabVerbs(ctx), ...stackVerbs(row.task), ...taskVerbs(row.task, ctx)]
  }
  return []
}
