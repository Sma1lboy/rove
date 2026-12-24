import { readFileSync } from "node:fs"
import { join } from "node:path"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { realPathOrSelf } from "../../lib/node/real-path.ts"

export const NOTE_INJECTION_CAP = 15

export interface StoredFieldNote {
  readonly id?: number
  readonly at: string
  readonly text: string
  readonly taskId: string
  readonly author: string
}

function fieldNotesPath(): string {
  return join(roveStateDir(), "notes.json")
}

export function readFieldNotes(repoRoot: string, path = fieldNotesPath()): readonly StoredFieldNote[] {
  if (!repoRoot) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"))
  } catch {
    return []
  }
  const repos = (parsed as { repos?: Record<string, unknown> } | null)?.repos
  if (!repos || typeof repos !== "object") return []
  const target = realPathOrSelf(repoRoot)
  for (const record of Object.values(repos)) {
    if (!record || typeof record !== "object") continue
    const typed = record as { repoRoot?: unknown; notes?: unknown }
    if (typeof typed.repoRoot !== "string" || realPathOrSelf(typed.repoRoot) !== target) continue
    if (!Array.isArray(typed.notes)) return []
    return typed.notes
      .filter(
        (n): n is StoredFieldNote => !!n && typeof n === "object" && typeof (n as StoredFieldNote).text === "string",
      )
      .slice(0, NOTE_INJECTION_CAP)
  }
  return []
}
