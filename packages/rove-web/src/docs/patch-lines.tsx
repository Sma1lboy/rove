import { useMemo } from "react"
import { lineNoRoom, parseUnifiedDiff } from "../diff/diff.ts"
import { PlainDiffLine } from "../diff/plain-diff-line.tsx"
import { t } from "../i18n/index.ts"
import { DOC_CHANGES } from "../ui/controls/editor.ts"
import { PLACEHOLDER_LINE } from "../ui/controls/text.ts"

const MAX_ROWS = 400

export function PatchLines({ patch, name }: { patch: string; name: string }) {
  const rows = useMemo(
    () => parseUnifiedDiff(patch, name).filter((row) => row.kind !== "meta" && row.kind !== "file"),
    [patch, name],
  )
  if (rows.length === 0) return <p className={PLACEHOLDER_LINE}>{t("docs.sameText")}</p>
  return (
    <div className={DOC_CHANGES} style={lineNoRoom(rows)} data-align-skip="diff text: only changed lines carry a sign">
      {rows.slice(0, MAX_ROWS).map((row, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: rows are rebuilt whole when the patch changes
        <PlainDiffLine key={i} row={row} />
      ))}
      {rows.length > MAX_ROWS && (
        <p className={PLACEHOLDER_LINE}>{t("docs.moreLines", { count: rows.length - MAX_ROWS })}</p>
      )}
    </div>
  )
}
