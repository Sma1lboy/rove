import { useMemo, useState } from "react"
import { droppedTopics, fileChanges } from "../file-changes.ts"
import { t } from "../i18n/index.ts"
import { reducedMotion } from "../ui.ts"
import { BOT_EMPTY, BOT_FOLD_TOGGLE, BOT_LINE_LEAD } from "./bot.ts"
import { Button } from "./button.tsx"
import { Chevron } from "./chevron.tsx"
import { DIFF_GUTTER, diffCodeClass } from "./diff-row.ts"
import { Fold } from "./motion.tsx"

type Props = { name: string; before: string; after: string }

function Changes({ name, before, after }: Props) {
  const rows = useMemo(() => fileChanges(before, after), [before, after])
  const missing = useMemo(() => (name === "MEMORY.md" ? droppedTopics(before, after) : []), [name, before, after])
  return (
    <div data-tp-part="file-changes" className="max-h-60 overflow-auto font-mono text-meta">
      {missing.length > 0 && (
        <p className="m-0 mb-1 font-sans text-warning wrap-anywhere">
          {t("bots.droppedTopics", { paths: missing.join(", ") })}
        </p>
      )}
      {rows === null ? (
        <p className={BOT_EMPTY}>{t("bots.reviewLarge")}</p>
      ) : rows.length === 0 ? (
        <p className={BOT_EMPTY}>{t("bots.reviewEndings")}</p>
      ) : (
        rows.map((row) => (
          <div key={`${row.kind}-${row.line}`} className="grid grid-cols-[5ch_minmax(0,1fr)] gap-2">
            <span className={DIFF_GUTTER}>{row.line}</span>
            <span className={diffCodeClass(row.kind)}>
              {row.kind === "add" ? "+ " : "− "}
              {row.text || "↵"}
            </span>
          </div>
        ))
      )}
    </div>
  )
}

export function FileChanges(props: Props) {
  const [open, setOpen] = useState(false)
  return (
    <div
      className="min-w-0 motion-safe:animate-fade-in"
      onTransitionEnd={(event) => {
        if (open && event.propertyName === "grid-template-rows")
          event.currentTarget.scrollIntoView({ block: "nearest", behavior: "smooth" })
      }}
    >
      <Button
        variant="row"
        className={BOT_FOLD_TOGGLE}
        aria-expanded={open}
        onClick={(event) => {
          const panel = event.currentTarget.parentElement
          if (!open && reducedMotion()) requestAnimationFrame(() => panel?.scrollIntoView({ block: "nearest" }))
          setOpen(!open)
        }}
      >
        <span className={BOT_LINE_LEAD}>
          <Chevron right={!open} />
        </span>
        {t("bots.reviewChanges")}
      </Button>
      <Fold open={open}>{open && <Changes {...props} />}</Fold>
    </div>
  )
}
