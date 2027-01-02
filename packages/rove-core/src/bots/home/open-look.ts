import { readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { writeTextAtomicSync } from "@sma1lboy/rove-daemon/daemon/infra/json-file.ts"
import { OWNER_ONLY_FILE_MODE } from "@sma1lboy/rove-daemon/daemon/infra/owner-only.ts"
import { memoryVersion, readMemory } from "../bot-files.ts"
import { botHome } from "../store.ts"
import { OPEN_TOPIC } from "./memory-lines.ts"
import { dayOf, namedTimes } from "./unfinished.ts"

export interface OpenLook {
  readonly list: string
  readonly at: number
}

const lookPath = (id: string, homeDir?: string): string => join(botHome(id, homeDir), ".known", "open-look.json")

export function readLook(id: string, homeDir?: string): OpenLook | null {
  try {
    const raw = JSON.parse(readFileSync(lookPath(id, homeDir), "utf8")) as Partial<OpenLook>
    return typeof raw.list === "string" && typeof raw.at === "number" ? { list: raw.list, at: raw.at } : null
  } catch {
    return null
  }
}

export function keepLook(id: string, at: number, homeDir?: string): void {
  const look: OpenLook = { list: readMemory(id, OPEN_TOPIC, homeDir).version, at }
  writeTextAtomicSync(lookPath(id, homeDir), JSON.stringify(look), OWNER_ONLY_FILE_MODE)
}

export const dropLook = (id: string, homeDir?: string): void => rmSync(lookPath(id, homeDir), { force: true })

export const lookStands = (text: string, look: OpenLook | null, now: number, backAt?: number): boolean =>
  look !== null &&
  look.list === memoryVersion(text) &&
  dayOf(look.at) === dayOf(now) &&
  !(backAt !== undefined && backAt > look.at) &&
  !namedTimes(text).some((at) => at > look.at && at <= now)
