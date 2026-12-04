import { readFileSync, readdirSync, statSync, unlinkSync } from "node:fs"
import { join } from "node:path"
import { promptAttachmentsDir, roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"

export const ATTACHMENT_KEEP_DAYS_KEY = "attachments.keepDays"
const DEFAULT_KEEP_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000
const REFERENCE_FILES = ["tasks.json", "issues.json", "automations.json", "pending-starts.json"]
const OWN_FILE = /^(?:attach|paste|transcript)-/

export function normalizeKeepDays(value: unknown): number {
  const n =
    typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_KEEP_DAYS
}

export function sweepAttachments(opts: {
  readonly dir: string
  readonly keepDays: number
  readonly now: number
  readonly references: string
}): string[] {
  if (opts.keepDays === 0) return []
  let names: string[]
  try {
    names = readdirSync(opts.dir)
  } catch {
    return []
  }
  const removed: string[] = []
  for (const name of names) {
    if (!OWN_FILE.test(name) || opts.references.includes(name)) continue
    const path = join(opts.dir, name)
    try {
      const stat = statSync(path)
      if (!stat.isFile() || opts.now - stat.mtimeMs < opts.keepDays * DAY_MS) continue
      unlinkSync(path)
      removed.push(name)
    } catch {}
  }
  return removed
}

function readReferences(): string {
  return REFERENCE_FILES.map((file) => {
    try {
      return readFileSync(join(roveStateDir(), file), "utf8")
    } catch {
      return ""
    }
  }).join("\n")
}

export function startAttachmentSweep(log: (line: string) => void = () => {}): () => void {
  const run = (): void => {
    const removed = sweepAttachments({
      dir: promptAttachmentsDir(),
      keepDays: normalizeKeepDays(loadStateFile()[ATTACHMENT_KEEP_DAYS_KEY]),
      now: Date.now(),
      references: readReferences(),
    })
    if (removed.length > 0) log(`removed ${removed.length} attachment(s) past ${ATTACHMENT_KEEP_DAYS_KEY}`)
  }
  run()
  const timer = setInterval(run, DAY_MS)
  timer.unref?.()
  return () => clearInterval(timer)
}
