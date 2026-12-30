import { useState } from "react"
import { Conversation } from "../ai/conversation"
import { AI_FOCUS } from "../ai/copy-button"
import { PromptSuggestions } from "../ai/prompt-suggestions"
import { TokenUsage } from "../ai/token-usage"
import { CelestialPlate } from "../celestial"
import { cn } from "../cn"
import { CountPill } from "../count-badge"
import { Icon } from "../icon"
import { iconButton } from "../recipes"
import { StatusDots } from "../status-dots"
import { AgentTurn } from "./agent-turn"
import { Composer } from "./composer"
import { DEMO_MODELS, DEMO_PROMPTS, DEMO_SESSIONS, type DemoSession, FIX_TURN, SHORT_TURN } from "./demo-data"
import type { Step } from "./playback"

interface Turn {
  readonly id: number
  readonly ask: string
  readonly steps: readonly Step[]
  readonly start: "begin" | "end"
}

const WAITING_TURN: readonly Step[] = [
  { kind: "reasoning", text: "The address box has a fixed height. The text needs to wrap and the box needs to grow." },
  { kind: "tool", name: "Edit", summary: "src/invoice/address.tsx", ms: 600, output: "Changed 7 lines." },
  { kind: "approval", title: "Run this command?", tool: "Bash", detail: "bun run build" },
  { kind: "text", text: "The build passes and long addresses now wrap onto a second line." },
]

const firstTurns = (session: DemoSession): Turn[] =>
  session.state === "idle"
    ? []
    : [
        {
          id: 0,
          ask: session.ask,
          steps: session.state === "working" ? FIX_TURN : session.state === "waiting" ? WAITING_TURN : SHORT_TURN,
          start: session.state === "working" || session.state === "waiting" ? "begin" : "end",
        },
      ]

const ROW = `group/row flex min-h-9 w-full min-w-0 cursor-pointer items-center gap-2 rounded-item border-none px-3 py-1 text-left font-sans text-body transition-colors duration-120 ease-out motion-reduce:transition-none touch:min-h-11 ${AI_FOCUS} focus-visible:-outline-offset-1!`
const SIDE =
  "flex w-60 flex-none flex-col gap-2 @max-[46rem]/chat:absolute @max-[46rem]/chat:inset-y-2 @max-[46rem]/chat:left-2 @max-[46rem]/chat:z-10 @max-[46rem]/chat:w-[min(17rem,calc(100%-4rem))] @max-[46rem]/chat:rounded-panel @max-[46rem]/chat:bg-canvas @max-[46rem]/chat:p-2 @max-[46rem]/chat:shadow-dialog @max-[46rem]/chat:transition-[translate,opacity] @max-[46rem]/chat:duration-180 @max-[46rem]/chat:ease-snap motion-reduce:transition-none!"

export function ChatPage({
  sessions = DEMO_SESSIONS,
  className,
}: {
  sessions?: readonly DemoSession[]
  className?: string
}) {
  const [current, setCurrent] = useState(sessions[0]?.id ?? "")
  const [turns, setTurns] = useState<Readonly<Record<string, readonly Turn[]>>>(() =>
    Object.fromEntries(sessions.map((s) => [s.id, firstTurns(s)])),
  )
  const [states, setStates] = useState<Readonly<Record<string, DemoSession["state"]>>>(() =>
    Object.fromEntries(sessions.map((s) => [s.id, s.state])),
  )
  const [draft, setDraft] = useState("")
  const [model, setModel] = useState("opus")
  const [side, setSide] = useState(false)
  const session = sessions.find((s) => s.id === current) ?? sessions[0]
  if (!session) return null
  const list = turns[session.id] ?? []
  const state = states[session.id] ?? "idle"
  const busy = state === "working" || state === "waiting"
  const mark = (next: DemoSession["state"]) => setStates((was) => ({ ...was, [session.id]: next }))
  const send = (text: string) => {
    setTurns((was) => ({
      ...was,
      [session.id]: [
        ...list.map((turn) => ({ ...turn, start: "end" as const })),
        { id: list.length, ask: text, steps: list.length % 2 ? FIX_TURN : SHORT_TURN, start: "begin" as const },
      ],
    }))
    mark("working")
  }
  const label = {
    working: "Working",
    waiting: "Needs you",
    paused: "Paused",
    error: "Stopped",
    done: "Done",
    idle: "Idle",
  }
  return (
    <div
      className={cn(
        "@container/chat relative flex h-full min-h-0 w-full min-w-0 gap-2 overflow-hidden rounded-[calc(var(--radius-panel)+8px)] bg-canvas p-2 text-left font-sans text-body text-foreground",
        className,
      )}
    >
      {side && (
        <button
          type="button"
          aria-label="Close the session list"
          className="absolute inset-0 z-10 hidden cursor-default border-none bg-foreground/20 motion-safe:animate-fade-in @max-[46rem]/chat:block"
          onClick={() => setSide(false)}
        />
      )}
      <nav
        aria-label="Sessions"
        className={cn(
          SIDE,
          !side && "@max-[46rem]/chat:pointer-events-none @max-[46rem]/chat:-translate-x-4 @max-[46rem]/chat:opacity-0",
        )}
      >
        <div className="flex min-h-10 items-center justify-between pr-1 pl-2">
          <span className="text-title font-semibold">Sessions</span>
          <button type="button" title="New session" aria-label="New session" className={cn(iconButton(), AI_FOCUS)}>
            <Icon name="edit-box" />
          </button>
        </div>
        <ul className="m-0 flex min-h-0 flex-1 list-none flex-col gap-0.5 overflow-y-auto scrollbar-quiet p-0">
          {sessions.map((s) => {
            const on = s.id === session.id
            const at = states[s.id] ?? s.state
            return (
              <li key={s.id}>
                <button
                  type="button"
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    ROW,
                    on
                      ? "bg-selected text-foreground"
                      : "bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                  onClick={() => {
                    setCurrent(s.id)
                    setSide(false)
                  }}
                >
                  <StatusDots look={at} />
                  <span className="min-w-0 flex-1 truncate" data-tip={s.title} data-tip-cut="">
                    {s.title}
                  </span>
                  {s.unread && !on ? (
                    <CountPill count={s.unread} />
                  ) : (
                    <span className="flex-none text-meta text-subtle-foreground tabular-nums">{s.updated}</span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
        <TokenUsage
          className="rounded-overlay bg-panel p-3"
          used={84200}
          limit={200000}
          cost="$1.42"
          parts={[
            { label: "Files", tokens: 51200, tone: "info" },
            { label: "Chat", tokens: 24800, tone: "primary" },
            { label: "Tools", tokens: 8200, tone: "success" },
          ]}
        />
      </nav>
      <main className="flex min-w-0 flex-1 flex-col rounded-panel bg-panel">
        <header className="flex min-h-12 min-w-0 items-center gap-2 pr-3 pl-4 @max-[46rem]/chat:pl-2">
          <button
            type="button"
            title="Sessions"
            aria-label="Show the session list"
            aria-expanded={side}
            className={cn(iconButton(), AI_FOCUS, "hidden @max-[46rem]/chat:grid")}
            onClick={() => setSide(true)}
          >
            <Icon name="layout-sidebar" />
          </button>
          <h2 className="m-0 min-w-0 truncate text-title font-semibold" data-tip={session.title} data-tip-cut="">
            {session.title}
          </h2>
          <span className="flex min-w-0 flex-initial items-center gap-1 font-mono text-meta text-subtle-foreground @max-[34rem]/chat:hidden">
            <Icon name="git-branch" />
            <span className="truncate" data-tip={session.branch} data-tip-cut="">
              {session.branch}
            </span>
          </span>
          <span className="ml-auto flex flex-none items-center gap-2 text-meta text-muted-foreground">
            <StatusDots look={state} />
            <span className="@max-[26rem]/chat:hidden">{label[state]}</span>
          </span>
        </header>
        <Conversation
          key={session.id}
          empty={
            list.length ? undefined : (
              <>
                <CelestialPlate scene="orbit" className="size-20 text-subtle-foreground" />
                <p className="m-0 text-display font-semibold">What should we work on?</p>
                <p className="m-0 mb-2 text-body text-muted-foreground">
                  The agent works in its own branch of this project.
                </p>
                <PromptSuggestions items={DEMO_PROMPTS} layout="grid" onPick={(item) => send(item.text)} />
              </>
            )
          }
        >
          {list.map((turn, i) => (
            <AgentTurn
              key={turn.id}
              ask={turn.ask}
              steps={turn.steps}
              start={turn.start}
              avatars={false}
              playing={i < list.length - 1 || state !== "paused"}
              time={i === 0 ? session.updated : "now"}
              onDone={() => mark("done")}
              onRetry={i === list.length - 1 ? () => send(turn.ask) : undefined}
            />
          ))}
        </Conversation>
        <div className="mx-auto w-full max-w-(--conversation-width,46rem) px-4 pb-4">
          <Composer
            value={draft}
            onChange={setDraft}
            onSend={send}
            onStop={() => mark("paused")}
            busy={busy}
            models={DEMO_MODELS}
            model={model}
            onModel={setModel}
            percent={session.percent}
            placeholder={list.length ? "Reply to the agent" : "Ask for a change"}
          />
        </div>
      </main>
    </div>
  )
}
