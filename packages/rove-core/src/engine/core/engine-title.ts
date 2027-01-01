import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { stripStatusPrefix, titleIsPlaceholder, titleSessionId, titleTurnHint } from "../screen/terminal-title.ts"
import { BUILTIN_ENGINE_SPECS, engineSpec } from "./engine-spec.ts"

const ALL_STATUS_PREFIXES: readonly string[] = [
  ...new Set(Object.values(BUILTIN_ENGINE_SPECS).flatMap((spec) => spec.terminalTitle?.statusPrefixes ?? [])),
]

export function engineStatusPrefixes(vendor: VendorId): readonly string[] {
  const declared = engineSpec(vendor).terminalTitle?.statusPrefixes
  return declared && declared.length > 0 ? declared : ALL_STATUS_PREFIXES
}

export function stripEngineStatusPrefix(title: string, vendor: VendorId | null | undefined): string {
  return stripStatusPrefix(title, vendor ? engineStatusPrefixes(vendor) : ALL_STATUS_PREFIXES)
}

export function engineTitleTurnHint(vendor: VendorId, title: string, statusLost = false): "working" | "rest" | null {
  const { terminalTitle, programStatus } = engineSpec(vendor)
  const bare = !terminalTitle?.statusPrefixes?.some((prefix) => title.trim().startsWith(prefix))
  return statusLost && programStatus && bare ? null : titleTurnHint(terminalTitle, title)
}

export function programStatusTurnOver(app: string | undefined, msg: string | undefined): boolean {
  if (!app || !msg) return false
  return Object.values(BUILTIN_ENGINE_SPECS).some(
    (spec) => spec.programStatus?.app === app && spec.programStatus.turnOverWhileWorking.test(msg),
  )
}

export function engineSessionIdFromTitle(vendor: VendorId, title: string): string | null {
  return titleSessionId(engineSpec(vendor).terminalTitle, title)
}

const WINDOWS_PROGRAM_PATH = /^[a-z]:\\[^"<>|]*\.exe(?: - .*)?$/i

export function isEnginePlaceholderTitle(title: string, vendor: VendorId): boolean {
  return WINDOWS_PROGRAM_PATH.test(title.trim()) || titleIsPlaceholder(engineSpec(vendor).terminalTitle, title)
}
