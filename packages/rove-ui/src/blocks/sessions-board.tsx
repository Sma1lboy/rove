import { useEffect, useState } from "react"
import { SessionCard, SessionCardSkeleton } from "../ai/session-card"
import { Button } from "../button"
import { cn } from "../cn"
import { Icon } from "../icon"
import { Arrive } from "../motion"
import { DEMO_SESSIONS, type DemoSession } from "./demo-data"

type Lane = "working" | "waiting" | "done"
interface Card extends DemoSession {
  readonly step: number
  readonly fresh: boolean
}

const LANES: readonly { id: Lane; title: string; empty: string }[] = [
  { id: "working", title: "Working", empty: "No agent is working." },
  { id: "waiting", title: "Needs you", empty: "Nothing is waiting for you." },
  { id: "done", title: "Not running", empty: "Every session is running." },
]
const DOING = [
  "Reading src/billing/refund.ts",
  "Editing src/billing/refund.ts",
  "Running bun test billing",
  "Writing test/refund.test.ts",
  "Running bun run lint",
]
const laneOf = (state: DemoSession["state"]): Lane =>
  state === "working" ? "working" : state === "waiting" || state === "error" ? "waiting" : "done"

export function SessionsBoard({
  sessions = DEMO_SESSIONS,
  live = true,
  loading = false,
  className,
}: {
  sessions?: readonly DemoSession[]
  live?: boolean
  loading?: boolean
  className?: string
}) {
  const [cards, setCards] = useState<readonly Card[]>(() => sessions.map((s) => ({ ...s, step: 0, fresh: false })))
  const [picked, setPicked] = useState<string | null>(null)
  useEffect(() => {
    if (!live || loading) return
    const id = window.setInterval(() => {
      setCards((was) =>
        was.map((card): Card => {
          if (card.state !== "working") return card.fresh ? { ...card, fresh: false } : card
          const step = card.step + 1
          if (step > DOING.length)
            return {
              ...card,
              step: 0,
              fresh: true,
              state: "waiting",
              stateLabel: "Needs you",
              preview: "Wants to run git push",
              updated: "now",
              unread: 1,
            }
          return {
            ...card,
            step,
            fresh: false,
            preview: DOING[step - 1] ?? card.preview,
            percent: Math.min(96, card.percent + 3),
            added: card.added + (step % 2 ? 4 : 0),
            updated: "now",
          }
        }),
      )
    }, 1800)
    return () => window.clearInterval(id)
  }, [live, loading])
  const answer = (id: string, allow: boolean) =>
    setCards((was) =>
      was.map(
        (card): Card =>
          card.id !== id
            ? card
            : allow
              ? {
                  ...card,
                  state: "working",
                  stateLabel: "Working",
                  preview: "Running git push",
                  unread: undefined,
                  fresh: true,
                  step: 2,
                }
              : {
                  ...card,
                  state: "done",
                  stateLabel: "Stopped by you",
                  preview: "You said no to the command",
                  unread: undefined,
                  fresh: true,
                },
      ),
    )
  return (
    <div
      className={cn(
        "@container/board flex h-full min-h-0 w-full min-w-0 flex-col gap-4 overflow-hidden rounded-[calc(var(--radius-panel)+16px)] bg-canvas p-4 text-left font-sans text-body text-foreground",
        className,
      )}
    >
      <header className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 px-1">
        <h2 className="m-0 text-display font-semibold">Sessions</h2>
        <span className="text-meta text-subtle-foreground tabular-nums">{cards.length} in this project</span>
        <Button tone="primary" size="lg" className="ml-auto">
          <Icon name="add" />
          New session
        </Button>
      </header>
      <div className="grid min-h-0 flex-1 auto-cols-[minmax(17rem,1fr)] grid-flow-col gap-4 overflow-x-auto scrollbar-thin @max-[36rem]/board:grid-flow-row @max-[36rem]/board:auto-rows-max @max-[36rem]/board:overflow-x-hidden @max-[36rem]/board:overflow-y-auto">
        {LANES.map((lane) => {
          const mine = cards.filter((card) => laneOf(card.state) === lane.id)
          return (
            <section key={lane.id} aria-label={lane.title} className="flex min-h-0 min-w-0 flex-col gap-2">
              <h3 className="m-0 flex items-center gap-2 px-1 text-meta font-medium text-muted-foreground">
                {lane.title}
                <span key={mine.length} className="text-subtle-foreground tabular-nums motion-safe:animate-pop">
                  {loading ? "" : mine.length}
                </span>
              </h3>
              <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto scrollbar-thin pb-1">
                {loading ? (
                  <>
                    <SessionCardSkeleton />
                    {lane.id === "working" && <SessionCardSkeleton />}
                  </>
                ) : mine.length ? (
                  mine.map((card) => (
                    <Arrive key={card.id} fresh={card.fresh}>
                      <SessionCard
                        title={card.title}
                        state={card.state}
                        stateLabel={card.stateLabel}
                        branch={card.branch}
                        model={card.model}
                        usage={{ percent: card.percent }}
                        added={card.added}
                        removed={card.removed}
                        updated={card.updated}
                        preview={card.preview}
                        unread={card.unread}
                        selected={picked === card.id}
                        onOpen={() => setPicked(card.id)}
                        actions={
                          card.state === "waiting" ? (
                            <>
                              <Button size="sm" onClick={() => answer(card.id, false)}>
                                Deny
                              </Button>
                              <Button size="sm" tone="primary" onClick={() => answer(card.id, true)}>
                                Allow
                              </Button>
                            </>
                          ) : undefined
                        }
                      />
                    </Arrive>
                  ))
                ) : (
                  <p className="m-0 rounded-panel px-4 py-6 text-center text-meta text-subtle-foreground outline-hairline outline-border/60 outline-dashed">
                    {lane.empty}
                  </p>
                )}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
