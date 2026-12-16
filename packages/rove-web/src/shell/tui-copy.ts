import { macDesktopText } from "@sma1lboy/rove-client/keys/mac-desktop-keys.ts"
import { en as commonEn, zh as commonZh } from "@sma1lboy/rove-core/i18n/messages/common.ts"
import { en as doctorEn, zh as doctorZh } from "@sma1lboy/rove-core/i18n/messages/doctor.ts"
import { en as filesEn, zh as filesZh } from "@sma1lboy/rove-core/i18n/messages/files.ts"
import { en as newTaskEn, zh as newTaskZh } from "@sma1lboy/rove-core/i18n/messages/newTask.ts"
import { en as onboardingEn, zh as onboardingZh } from "@sma1lboy/rove-core/i18n/messages/onboarding.ts"
import { en as quickEn, zh as quickZh } from "@sma1lboy/rove-core/i18n/messages/quickTask.ts"
import { en as tasksEn, zh as tasksZh } from "@sma1lboy/rove-core/i18n/messages/tasks.ts"
import { en as termEn, zh as termZh } from "@sma1lboy/rove-core/i18n/messages/terminal.ts"
import { en as updateEn, zh as updateZh } from "@sma1lboy/rove-core/i18n/messages/update.ts"
import { en as workspaceEn, zh as workspaceZh } from "@sma1lboy/rove-core/i18n/messages/workspace.ts"
import { en as wtEn, zh as wtZh } from "@sma1lboy/rove-core/i18n/messages/worktrees.ts"
import { MAC_DESKTOP } from "../browser/desktop-browser.ts"
import { locale, lookup } from "../i18n/index.ts"

const CATALOGS = {
  common: { en: commonEn, zh: commonZh },
  doctor: { en: doctorEn, zh: doctorZh },
  files: { en: filesEn, zh: filesZh },
  newTask: { en: newTaskEn, zh: newTaskZh },
  onboarding: { en: onboardingEn, zh: onboardingZh },
  quickTask: { en: quickEn, zh: quickZh },
  tasks: { en: tasksEn, zh: tasksZh },
  terminal: { en: termEn, zh: termZh },
  update: { en: updateEn, zh: updateZh },
  workspace: { en: workspaceEn, zh: workspaceZh },
  worktrees: { en: wtEn, zh: wtZh },
} as const

export type CopyNamespace = keyof typeof CATALOGS

export function tc(ns: CopyNamespace, key: string, params?: Record<string, string | number>): string {
  const catalog = CATALOGS[ns]
  const found = lookup(catalog[locale.get()], key) ?? lookup(catalog.en, key) ?? key
  const text = (MAC_DESKTOP ? macDesktopText(found) : found).replaceAll("...", "…")
  return params ? text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match)) : text
}
