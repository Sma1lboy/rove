import { createTwoFilesPatch } from "diff"
import { useMemo } from "react"
import { lineNoRoom, parseUnifiedDiff } from "../diff/diff.ts"
import { PlainDiffLine } from "../diff/plain-diff-line.tsx"
import { t } from "../i18n/index.ts"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { COMPARE_TEXT } from "../ui/controls/editor.ts"
import { HINT, PLACEHOLDER_LINE } from "../ui/controls/text.ts"

const GIVE_UP_MS = 2000

export function CompareDialog({ name, disk, mine }: { name: string; disk: string; mine: string }) {
  const rows = useMemo(() => {
    const patch = createTwoFilesPatch(name, name, disk, mine, "", "", { context: 3, timeout: GIVE_UP_MS })
    return patch === undefined ? null : parseUnifiedDiff(patch).filter((row) => row.kind !== "meta")
  }, [name, disk, mine])
  return (
    <DialogShell title={t("editor.compareTitle", { name })} wide keeps>
      <p className={HINT}>{t("editor.compareLegend")}</p>
      {rows ? (
        <div className={COMPARE_TEXT} style={lineNoRoom(rows)}>
          {rows.map((row, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows are rebuilt whole when either text changes
            <PlainDiffLine key={i} row={row} />
          ))}
        </div>
      ) : (
        <p className={PLACEHOLDER_LINE}>{t("editor.tooDifferent")}</p>
      )}
    </DialogShell>
  )
}
