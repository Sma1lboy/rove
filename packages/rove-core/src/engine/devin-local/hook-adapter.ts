import { homedir } from "node:os"
import { join } from "node:path"
import { SessionStartHookAdapter, sessionStartOnly } from "../session-hook-adapter.ts"

export const DEVIN_HOOK_EVENT_MAP = sessionStartOnly()

export function devinSettingsPath(home: string = homedir()): string {
  const xdg = process.env.XDG_CONFIG_HOME?.trim()
  return join(xdg || join(home, ".config"), "devin", "config.json")
}

export class DevinHookAdapter extends SessionStartHookAdapter {
  readonly vendor = "devin" as const
  protected readonly eventMap = DEVIN_HOOK_EVENT_MAP

  globalSettingsPath(): string {
    return devinSettingsPath()
  }
}
