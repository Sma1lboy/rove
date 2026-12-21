import {
  type BuiltinModId,
  isBuiltinModInstalled,
  setBuiltinModInstalled,
} from "@sma1lboy/rove-daemon/mods/builtin-mods.ts"
import { issuesMod } from "./issues/mod"
import { kanbanMod } from "./kanban/mod"
import type { BundledMod } from "./types"

export const BUNDLED_MODS: readonly BundledMod[] = [kanbanMod, issuesMod]

export function isBundledModInstalled(id: BuiltinModId): boolean {
  return isBuiltinModInstalled(id)
}

export function setBundledModInstalled(id: BuiltinModId, installed: boolean): void {
  setBuiltinModInstalled(id, installed)
}
