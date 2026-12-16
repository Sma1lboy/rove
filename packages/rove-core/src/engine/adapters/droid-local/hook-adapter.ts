import { join } from "node:path"
import { userHome } from "../../core/vendor-home.ts"
import { SessionStartHookAdapter, sessionStartOnly } from "../../hooks/session-hook-adapter.ts"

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
