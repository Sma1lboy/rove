import { useEffect, useState } from "react"
import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import { BotAvatar } from "./bot-avatar.tsx"
import { isBot } from "./bots.ts"
import { t } from "./i18n/index.ts"
import { InboxPeek } from "./inbox-peek.tsx"
import type { AppModel } from "./model.ts"
import { BOT_ASK, BOT_AVATAR_ROW } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { Chevron } from "./ui/chevron.tsx"
import { EASE_COLORS, Fold, Swap } from "./ui/motion.tsx"

function uniqueBotOwner(source: TaskRow, visible: Map<string, TaskRow>) {
  const seen = new Set<string>()
  const stack = [source]
  let bot: TaskRow | undefined
  while (stack.length) {
    const task = stack.pop()
    if (!task || seen.has(task.id)) continue
    seen.add(task.id)
    if (isBot(task)) {
      if (bot && bot.id !== task.id) return
      bot = task
      continue
    }
    for (const id of [task.parentTaskId, task.dispatcherTaskId]) {
      if (!id) continue
      const parent = visible.get(id)
      if (!parent) return
      stack.push(parent)
    }
  }
  return bot
}

function botDecisions({ tasks, gates = [] }: TasksPayload) {
  const visible = new Map(tasks.filter((task) => !task.archived).map((task) => [task.id, task]))
  return gates.flatMap((gate) => {
    if (gate.status !== "open") return []
    const source = visible.get(gate.taskId)
    const bot = source && uniqueBotOwner(source, visible)
    return bot && source ? [{ bot, source, gate }] : []
  })
}

export function BotDecisions({ model, payload }: { model: AppModel; payload: TasksPayload }) {
  const [open, setOpen] = useState(true)
  const decisions = botDecisions(payload)
  const [selected, setSelected] = useState<string | null>(null)
  const bots = new Map<string, { label: string; count: number }>()
  for (const { bot } of decisions) {
    bots.set(bot.id, { label: bot.label, count: (bots.get(bot.id)?.count ?? 0) + 1 })
  }
  const active = bots.size > 1 && selected && bots.has(selected) ? selected : null
  useEffect(() => {
    if (!active) setSelected(null)
  }, [active])
  const label = t("inbox.decisions")
  return (
    <section aria-label={label} className="mt-3">
      {decisions.length ? (
        <>
          <Button variant="pill" className="touch:min-h-10" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Chevron right={!open} />
            {label}
            <Swap on={decisions.length} className="text-warning">
              {decisions.length}
            </Swap>
          </Button>
          <Fold open={open}>
            {bots.size > 1 && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">
                <Button
                  variant="pill"
                  className="touch:min-h-10"
                  aria-current={!active}
                  onClick={() => setSelected(null)}
                >
                  {t("runLog.all")}
                </Button>
                {Array.from(bots, ([id, { label, count }]) => (
                  <Button
                    key={id}
                    variant="pill"
                    className="max-w-full touch:min-h-10"
                    aria-current={active === id}
                    onClick={() => setSelected(id)}
                  >
                    <span className="truncate">{label}</span>
                    <Swap on={count}>{count}</Swap>
                  </Button>
                ))}
              </div>
            )}
            <div className="flex flex-col gap-2 pt-2">
              {decisions.map((decision) => (
                <DecisionCard
                  key={decision.gate.id}
                  model={model}
                  decision={decision}
                  hidden={!!active && active !== decision.bot.id}
                />
              ))}
            </div>
          </Fold>
        </>
      ) : (
        <output className="text-meta text-muted motion-safe:animate-blur-in">{label} · 0</output>
      )}
    </section>
  )
}

function DecisionCard({
  model,
  decision: { bot, source, gate },
  hidden,
}: {
  model: AppModel
  decision: ReturnType<typeof botDecisions>[number]
  hidden: boolean
}) {
  const [open, setOpen] = useState(true)
  return (
    <div className={hidden ? "hidden" : `${BOT_ASK} wrap-anywhere motion-safe:animate-blur-in`}>
      <Button
        variant="row"
        className={`${EASE_COLORS} flex w-full flex-col justify-center gap-1 rounded-sm text-left hover:bg-hover active:scale-99 touch:min-h-10 motion-reduce:active:scale-none`}
        aria-expanded={open}
        aria-label={t(open ? "rail.collapseGroup" : "rail.expandGroup", { name: `${bot.label} · ${gate.question}` })}
        onClick={() => setOpen(!open)}
      >
        <span className="flex w-full items-center gap-2">
          <BotAvatar task={bot} action="waiting" className={BOT_AVATAR_ROW} />
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
            <strong>{bot.label}</strong>
            {source.id !== bot.id && <span className="text-meta text-muted">{source.label}</span>}
          </span>
          <Chevron right={!open} className="text-muted" />
        </span>
        {!open && (
          <span className="line-clamp-2 text-meta text-muted motion-safe:animate-blur-in">{gate.question}</span>
        )}
      </Button>
      <Fold open={open}>
        <InboxPeek
          model={model}
          mode="gate"
          gate={gate}
          taskId={source.id}
          tabId={null}
          onOpenTab={() => model.select(source.id, gate.tabId)}
        />
      </Fold>
    </div>
  )
}
