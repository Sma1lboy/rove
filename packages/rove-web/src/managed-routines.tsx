import type { Automation } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { IconMoodSmile } from "@tabler/icons-react"
import type { TaskRow } from "rove-bridge/protocol"
import { BOT_ROUTINE_TAG } from "./bots.ts"
import { t } from "./i18n/index.ts"
import { openPage } from "./layout.ts"
import { routineBot } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { Chevron } from "./ui/chevron.tsx"
import { Swap } from "./ui/motion.tsx"

export function routinesForBot(rows: readonly Automation[], taskId: string) {
  return rows.filter((row) => row.tag !== BOT_ROUTINE_TAG && (row.target?.taskId ?? row.sessionTaskId) === taskId)
}

export function ManageBotRoutines({ task, rows }: { task: TaskRow; rows: readonly Automation[] }) {
  if (!routinesForBot(rows, task.id).length) return null
  const open = () => {
    openPage("routines")
    routineBot.set({ id: task.id, label: task.label })
  }
  return (
    <Button
      variant="link"
      hit="none"
      className="inline-flex min-h-6 items-center gap-1.5 self-start text-meta touch:min-h-10 transition-transform duration-150 active:scale-97 motion-reduce:active:scale-none motion-reduce:transition-none"
      onClick={open}
    >
      {t("bots.manageRoutines")}
      <Chevron right />
    </Button>
  )
}

export function RoutineScope({ label, count, clear }: { label: string; count: number; clear: () => void }) {
  return (
    <div className="mt-2.5 flex min-w-0 items-center gap-2 motion-safe:animate-fade-in narrow:mt-0">
      <IconMoodSmile className="size-4 flex-none text-muted" aria-hidden="true" />
      <span className="min-w-0 truncate font-medium" title={label}>
        {label}
      </span>
      <Swap on={count} className="font-mono text-meta text-muted">
        {count}
      </Swap>
      <Button
        variant="link"
        hit="none"
        className="shrink-0 touch:min-h-10 transition-transform duration-150 active:scale-97 motion-reduce:active:scale-none motion-reduce:transition-none"
        onClick={clear}
      >
        {t("bots.allRoutines")}
      </Button>
    </div>
  )
}
