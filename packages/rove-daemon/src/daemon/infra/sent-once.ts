import { createHash, randomUUID } from "node:crypto"
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { OWNER_ONLY_DIR_MODE, OWNER_ONLY_FILE_MODE } from "./owner-only.ts"
import { defaultSentOnceDir } from "./paths.ts"

const KEEP_MS = 15 * 60_000

export interface SentNote {
  readonly step?: string
  readonly result?: unknown
}

const fileOf = (dir: string, once: string): string =>
  join(dir, `${createHash("sha256").update(once).digest("hex").slice(0, 32)}.json`)

function dropOld(dir: string): void {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    try {
      if (Date.now() - statSync(path).mtimeMs > KEEP_MS) rmSync(path, { force: true })
    } catch {}
  }
}

export function claimSend(side: "bridge" | "daemon", once: string): SentNote | null {
  const dir = join(defaultSentOnceDir(), side)
  try {
    mkdirSync(dir, { recursive: true, mode: OWNER_ONLY_DIR_MODE })
    dropOld(dir)
    writeFileSync(fileOf(dir, once), "{}", { flag: "wx", mode: OWNER_ONLY_FILE_MODE })
    return null
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") return null
  }
  try {
    return JSON.parse(readFileSync(fileOf(dir, once), "utf8")) as SentNote
  } catch {
    return {}
  }
}

export function noteSend(side: "bridge" | "daemon", once: string, note: SentNote | null): void {
  const path = fileOf(join(defaultSentOnceDir(), side), once)
  try {
    if (note === null) {
      rmSync(path, { force: true })
      return
    }
    const next = `${path}.${randomUUID()}`
    writeFileSync(next, JSON.stringify(note), { mode: OWNER_ONLY_FILE_MODE })
    renameSync(next, path)
  } catch {}
}

export const SEND_UNKNOWN = "Rove restarted while this message was going in, so it may or may not have arrived"
