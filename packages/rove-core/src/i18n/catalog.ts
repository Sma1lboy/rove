import { en as automations, zh as automationsZh } from "./messages/automations"
import { en as common, zh as commonZh } from "./messages/common"
import { en as doctor, zh as doctorZh } from "./messages/doctor"
import { en as files, zh as filesZh } from "./messages/files"
import { en as gates, zh as gatesZh } from "./messages/gates"
import { en as help, zh as helpZh } from "./messages/help"
import { en as hints, zh as hintsZh } from "./messages/hints"
import { en as kanban, zh as kanbanZh } from "./messages/kanban"
import { en as keys, zh as keysZh } from "./messages/keys"
import { en as mods, zh as modsZh } from "./messages/mods"
import { en as newTask, zh as newTaskZh } from "./messages/newTask"
import { en as onboarding, zh as onboardingZh } from "./messages/onboarding"
import { en as ops, zh as opsZh } from "./messages/ops"
import { en as quickTask, zh as quickTaskZh } from "./messages/quickTask"
import { en as search, zh as searchZh } from "./messages/search"
import { en as settings, zh as settingsZh } from "./messages/settings"
import { en as tasks, zh as tasksZh } from "./messages/tasks"
import { en as terminal, zh as terminalZh } from "./messages/terminal"
import { en as update, zh as updateZh } from "./messages/update"
import { en as workItems, zh as workItemsZh } from "./messages/workItems"
import { en as workspace, zh as workspaceZh } from "./messages/workspace"
import { en as worktrees, zh as worktreesZh } from "./messages/worktrees"

export const en = {
  settings,
  tasks,
  terminal,
  files,
  newTask,
  onboarding,
  ops,
  update,
  quickTask,
  help,
  hints,
  common,
  keys,
  workspace,
  worktrees,
  kanban,
  automations,
  workItems,
  gates,
  doctor,
  mods,
  search,
}

export type Messages = typeof en

const zh: Messages = {
  settings: settingsZh,
  tasks: tasksZh,
  terminal: terminalZh,
  files: filesZh,
  newTask: newTaskZh,
  onboarding: onboardingZh,
  ops: opsZh,
  update: updateZh,
  quickTask: quickTaskZh,
  help: helpZh,
  hints: hintsZh,
  common: commonZh,
  keys: keysZh,
  workspace: workspaceZh,
  worktrees: worktreesZh,
  kanban: kanbanZh,
  automations: automationsZh,
  workItems: workItemsZh,
  gates: gatesZh,
  doctor: doctorZh,
  mods: modsZh,
  search: searchZh,
}

export const LOCALES = [
  { id: "en", label: "English", intl: "en-US" },
  { id: "zh", label: "中文", intl: "zh-CN" },
] as const

export type LocaleId = (typeof LOCALES)[number]["id"]

export const CATALOGS: Record<LocaleId, Messages> = { en, zh }

export const DEFAULT_LOCALE: LocaleId = "en"

export function isLocaleId(value: unknown): value is LocaleId {
  return typeof value === "string" && LOCALES.some((l) => l.id === value)
}
