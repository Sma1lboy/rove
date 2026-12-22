import { macDesktopText } from "@sma1lboy/rove-client/keys/mac-desktop-keys.ts"
import { MAC_DESKTOP } from "../browser/desktop-browser.ts"
import { lookupTui, tuiCopy } from "../i18n/index.ts"

function fill(template: string, params?: Record<string, string | number>): string {
  const text = MAC_DESKTOP ? macDesktopText(template) : template
  return params ? text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match)) : text
}

export const helpText = (key: string, params?: Record<string, string | number>): string =>
  fill(lookupTui("help", key) ?? key, params)

export const terminalText = (key: string, params?: Record<string, string | number>): string =>
  fill(lookupTui("terminal", key) ?? key, params)

export function actionDesc(id: string): string {
  const desc: Record<string, string> = tuiCopy("keys").desc
  return desc[id] ?? id
}

export function actionLabel(id: string): string {
  const label = actionDesc(id)
  const dash = label.search(/\s—\s|——/)
  return dash > 0 ? label.slice(0, dash) : label
}

export function categoryName(name: string): string {
  const category: Record<string, string> = tuiCopy("keys").category
  return category[name] ?? name
}

export const workspaceText = (key: string, params?: Record<string, string | number>): string =>
  fill(lookupTui("workspace", key) ?? key, params)

export const tasksText = (key: string, params?: Record<string, string | number>): string =>
  fill(lookupTui("tasks", key) ?? key, params)
