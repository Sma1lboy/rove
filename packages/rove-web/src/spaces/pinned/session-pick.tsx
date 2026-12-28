import { SearchList } from "@sma1lboy/rove-ui/option-list.tsx"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t, useLocale } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { projectName } from "../../rail/rail.ts"
import { isNarrow } from "../../shell/layout.ts"
import { rankPaletteTasks } from "../../shell/palette/rank.ts"
import { closeDialog } from "../../ui.ts"
import { DialogShell } from "../../ui/controls/dialogs.tsx"
import { SESSION_PICK } from "../../ui/pages/spaces.ts"

const SHOWN = 8
const FOUND = 50

interface Props {
  readonly model: AppModel
  readonly title: string
  readonly rows: readonly TaskRow[]
  readonly onPick: (id: string) => void
}

export function SessionPick({ model, title, rows, onPick }: Props) {
  useLocale()
  const [query, setQuery] = useState("")
  const { tasks } = rankPaletteTasks(query, rows, model.visits.get(), FOUND, SHOWN)
  return (
    <DialogShell title={title} keeps>
      <div className={SESSION_PICK} data-session-pick="">
        <SearchList
          placeholder={t("spaces.pin.search", { count: rows.length })}
          empty={t("spaces.pin.noMatch")}
          rows={tasks.map((task) => ({
            key: task.id,
            text: task.label,
            detail: [projectName(task), task.branch].filter(Boolean).join(" · "),
          }))}
          query={query}
          onQuery={setQuery}
          autoFocus={!isNarrow()}
          onPick={(id) => {
            closeDialog()
            onPick(id)
          }}
        />
      </div>
    </DialogShell>
  )
}
