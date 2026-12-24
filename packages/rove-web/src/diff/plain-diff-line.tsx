import { DIFF_GUTTER, OLD_GUTTER, diffCodeClass, diffRowClass, diffSignClass } from "../ui/review/diff-row.ts"
import type { DiffRow } from "./diff.ts"

export function PlainDiffLine({ row }: { row: DiffRow }) {
  return (
    <div className={diffRowClass(row.kind, { cursor: false, noted: false })}>
      <span className={OLD_GUTTER}>{row.oldNo ?? ""}</span>
      <span className={DIFF_GUTTER}>{row.newNo ?? ""}</span>
      <span className={diffSignClass(row.kind, false)}>
        {row.kind === "add" ? "+" : row.kind === "del" ? "−" : " "}
      </span>
      <span className={diffCodeClass(row.kind)}>{row.text}</span>
    </div>
  )
}
