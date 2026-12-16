import { readFileSync } from "node:fs"
import { activityHookAdapters } from "./hook-adapter.ts"

export interface HookConfigIssue {
  readonly file: string
  readonly reason: string
}

export function hookConfigIssues(): HookConfigIssue[] {
  const issues: HookConfigIssue[] = []
  for (const adapter of activityHookAdapters()) {
    if (!adapter.hookConfigRefusal) continue
    const file = adapter.globalSettingsPath()
    if (!file) continue
    let raw: string
    try {
      raw = readFileSync(file, "utf8")
    } catch {
      continue
    }
    const reason = adapter.hookConfigRefusal(raw)
    if (reason) issues.push({ file, reason })
  }
  return issues
}
