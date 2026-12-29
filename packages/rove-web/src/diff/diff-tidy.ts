import type { PatchNote } from "@sma1lboy/rove-core/lib/pure/diff-patch.ts"
import { t } from "../i18n/index.ts"
import type { DiffRow } from "./diff.ts"
import { patchNoteText } from "./patch-note.ts"

export const GAP_STEP = 50

export interface DiffGap {
  readonly id: string
  readonly lines: number
  readonly first: boolean
  readonly end: number
}

export type OpenGaps = ReadonlyMap<string, readonly string[]>

const NONE: OpenGaps = new Map()
const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/
const NOISE = /^(index |--- |\+\+\+ |similarity index |dissimilarity index |rename to |copy to )/
const FACT = /^(new file mode|deleted file mode|old mode|new mode|rename from|copy from) (.*)$/

const quiet = (path: string | null, text: string): DiffRow => ({ kind: "meta", text, oldNo: null, newNo: null, path })
const firstOf = (start: string | undefined, count: string | undefined): number =>
  Number(start) + (count === "0" ? 1 : 0)

export function tidyRows(raw: readonly DiffRow[], open: OpenGaps = NONE): DiffRow[] {
  const out: DiffRow[] = []
  let head = -1
  let hunks = 0
  let last = 0
  let mode: string | undefined
  let from: string | undefined
  let told = false
  const note = (path: string | null, what: PatchNote) => {
    told = true
    out.push(quiet(path, patchNoteText(what)))
  }
  const close = () => {
    const file = out[head]
    if (!file || hunks > 0 || told) return
    if (from !== undefined) note(file.path, { kind: "rename", from, to: file.path ?? "" })
    else if (file.change) note(file.path, { kind: "empty-file", change: file.change })
  }
  for (const row of raw) {
    if (row.kind === "file") {
      close()
      head = out.length
      hunks = last = 0
      mode = from = undefined
      told = false
      out.push(row)
      continue
    }
    if (row.kind === "meta" && hunks === 0 && !row.stub) {
      if (NOISE.test(row.text)) continue
      const [, what, value = ""] = FACT.exec(row.text) ?? []
      if (what === "new file mode" || what === "deleted file mode")
        out[head] = { ...(out[head] as DiffRow), change: what === "new file mode" ? "added" : "deleted" }
      else if (what === "old mode") mode = value
      else if (what === "new mode") note(row.path, { kind: "mode", from: mode ?? "", to: value })
      else if (what) from = value
      else if (row.text.startsWith("Binary files ")) note(row.path, { kind: "binary" })
      else out.push(row)
      continue
    }
    if (row.stub) told = true
    const at = row.kind === "hunk" ? HUNK.exec(row.text) : null
    if (!at) {
      out.push(row)
      last = row.newNo ?? last
      continue
    }
    if (hunks === 0 && from !== undefined) out.push(quiet(row.path, t("preview.renamedFrom", { from })))
    const [was, now] = [firstOf(at[1], at[2]), firstOf(at[3], at[4])]
    const hidden = now - 1 - last
    const id = `${row.path}\0${now}`
    const above = (open.get(id) ?? []).slice(-Math.max(hidden, 0))
    const lines = hidden - above.length
    if (lines > 0)
      out.push({
        ...row,
        text: at[5]?.trim() ?? "",
        gap: { id, lines, first: hunks === 0, end: now - 1 - above.length },
      })
    above.forEach((text, i) => {
      const newNo = now - above.length + i
      out.push({ kind: "ctx", text, oldNo: newNo + was - now, newNo, path: row.path })
    })
    hunks++
    last = Math.max(last, now - 1)
  }
  close()
  return out
}

export function linesAbove(text: string, gap: DiffGap): string[] {
  return text.split(/\r?\n/).slice(Math.max(0, gap.end - Math.min(gap.lines, GAP_STEP)), gap.end)
}
