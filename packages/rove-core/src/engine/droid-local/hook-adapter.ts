import { join } from "node:path"
import { SessionStartHookAdapter, sessionStartOnly } from "../session-hook-adapter.ts"
import { userHome } from "../vendor-home.ts"

export const DROID_HOOK_EVENT_MAP = sessionStartOnly()

export function droidSettingsPath(home: string = userHome()): string {
  return join(home, ".factory", "settings.json")
}

export class DroidHookAdapter extends SessionStartHookAdapter {
  readonly vendor = "droid" as const
  protected readonly eventMap = DROID_HOOK_EVENT_MAP

  globalSettingsPath(): string {
    return droidSettingsPath()
  }
}
