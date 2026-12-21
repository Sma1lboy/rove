import { readFileSync } from "node:fs"
import { kvStatePath } from "@sma1lboy/rove-core/env.ts"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import { updateStateFile } from "@sma1lboy/rove-core/state/store.ts"

export const RENAMED_KEY_PREFIXES: readonly { readonly from: string; readonly to: string }[] = [
  { from: "autoEffort.", to: "autoRouting." },
]

export interface StateKeyMigrationResult {
  readonly moved: number
  readonly superseded: number
}

const NOTHING: StateKeyMigrationResult = { moved: 0, superseded: 0 }

function legacyRename(key: string): string | undefined {
  for (const { from, to } of RENAMED_KEY_PREFIXES) {
    if (key.startsWith(from)) return `${to}${key.slice(from.length)}`
  }
  return undefined
}

function isStateObject(text: string): boolean {
  try {
    const parsed: unknown = JSON.parse(text)
    return isObject(parsed)
  } catch {
    return false
  }
}

export function migrateRenamedStateKeys(): StateKeyMigrationResult {
  let text: string
  try {
    text = readFileSync(kvStatePath(), "utf8")
  } catch {
    return NOTHING
  }
  if (!RENAMED_KEY_PREFIXES.some(({ from }) => text.includes(`"${from}`))) return NOTHING
  if (!isStateObject(text)) return NOTHING

  let moved = 0
  let superseded = 0
  try {
    updateStateFile((state) => {
      for (const [key, value] of Object.entries(state)) {
        const renamed = legacyRename(key)
        if (renamed === undefined) continue
        if (renamed in state) superseded += 1
        else {
          state[renamed] = value
          moved += 1
        }
        delete state[key]
      }
      return moved + superseded > 0
    })
  } catch {
    return NOTHING
  }
  return { moved, superseded }
}
