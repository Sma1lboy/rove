import { homedir } from "node:os"
import { join } from "node:path"
import { SessionStartHookAdapter, sessionStartOnly } from "../session-hook-adapter.ts"

export const QODERCLI_HOOK_EVENT_MAP = sessionStartOnly("*")

export function qodercliSettingsPath(home: string = homedir()): string {
  const override = process.env.QODERCLI_CONFIG_DIR?.trim()
  return join(override || join(home, ".qoder"), "settings.json")
}

export class QodercliHookAdapter extends SessionStartHookAdapter {
  readonly vendor = "qodercli" as const
  protected readonly eventMap = QODERCLI_HOOK_EVENT_MAP

  globalSettingsPath(): string {
    return qodercliSettingsPath()
  }
}
