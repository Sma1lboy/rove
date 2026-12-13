"use client"
import { LOOKS, useLook } from "@/components/preview"
import { AgentGlyph, type AgentState, AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { ConfirmDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { Choice, Group, IntRow, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { TextField } from "@sma1lboy/rove-ui/text-field.tsx"
import { ToolbarSearch } from "@sma1lboy/rove-ui/toolbar-search.tsx"
import { useTheme } from "next-themes"
import { type ReactNode, useEffect, useState } from "react"

const MODES = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const
const ENGINES = [
  { value: "claude", label: "Claude" },
  { value: "codex", label: "Codex" },
  { value: "gemini", label: "Gemini" },
] as const
const AFTER_SEND: readonly AgentState[] = ["thinking", "reading", "streaming", "executing", "done"]

type Session = { id: number; title: string; branch: string; state: AgentState; lines: readonly Line[] }
type Line = { who: "you" | "agent" | "tool"; text: string }

const SESSIONS: readonly Session[] = [
  {
    id: 1,
    title: "Refunds round to the cent",
    branch: "fix/refund-rounding",
    state: "executing",
    lines: [
      { who: "you", text: "A refund of 10.005 comes out as 10.00. It should be 10.01." },
      { who: "tool", text: "Read src/billing/refund.ts" },
      { who: "agent", text: "The amount is cut off, not rounded. I will round half up and add a test for it." },
      { who: "tool", text: "Edit src/billing/refund.ts" },
      { who: "tool", text: "Run bun test billing" },
    ],
  },
  {
    id: 2,
    title: "Search box in the session list",
    branch: "feat/session-search",
    state: "reading",
    lines: [
      { who: "you", text: "Add a search box above the session list. It filters by title as you type." },
      { who: "tool", text: "Search for SessionList" },
    ],
  },
  {
    id: 3,
    title: "Move settings to their own page",
    branch: "feat/settings-page",
    state: "done",
    lines: [
      { who: "you", text: "Settings live in a dialog today. Give them a page at /settings." },
      { who: "tool", text: "Edit src/routes.tsx" },
      { who: "agent", text: "Settings are at /settings now and the old dialog is gone. All 212 tests pass." },
    ],
  },
  {
    id: 4,
    title: "Flaky upload test",
    branch: "fix/upload-test",
    state: "error",
    lines: [
      { who: "you", text: "upload.test.ts fails about one run in five. Find out why." },
      { who: "tool", text: "Run bun test upload" },
      { who: "agent", text: "The test server did not start: port 4010 is already in use." },
    ],
  },
]

function Card({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col rounded-md border border-border bg-card text-card-foreground">
      <div className="flex min-h-11 items-center justify-between gap-2 border-border border-b px-3 py-2">
        <span className="truncate font-semibold text-body">{title}</span>
        {aside}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-3">{children}</div>
    </div>
  )
}

export function HomeExamples() {
  const { look, pick, style, dark } = useLook()
  const { setTheme } = useTheme()
  const [sessions, setSessions] = useState(SESSIONS)
  const [open, setOpen] = useState(1)
  const [query, setQuery] = useState("")
  const [draft, setDraft] = useState("")
  const [step, setStep] = useState(-1)
  const [asking, setAsking] = useState(false)
  const [notify, setNotify] = useState(true)
  const [engine, setEngine] = useState<string>("claude")
  const [size, setSize] = useState(13)

  const current = sessions.find((s) => s.id === open) ?? sessions[0]
  const live = current && step >= 0 ? AFTER_SEND[step] : current?.state
  useEffect(() => {
    if (step < 0 || step >= AFTER_SEND.length - 1) return
    const timer = setTimeout(() => setStep(step + 1), 1400)
    return () => clearTimeout(timer)
  }, [step])

  const send = () => {
    if (!draft.trim() || !current) return
    setSessions(
      sessions.map((s) =>
        s.id === current?.id ? { ...s, lines: [...s.lines, { who: "you", text: draft.trim() }] } : s,
      ),
    )
    setDraft("")
    setStep(0)
  }
  const add = () => {
    const id = Math.max(0, ...sessions.map((s) => s.id)) + 1
    setSessions([{ id, title: "New session", branch: `session-${id}`, state: "thinking", lines: [] }, ...sessions])
    setOpen(id)
    setStep(-1)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-fd-muted-foreground text-meta">
          Everything below is the library's own components. Click around.
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="Colours" value={look} picks={LOOKS} onPick={pick} />
          <Segmented label="Mode" value={dark ? "dark" : "light"} picks={MODES} onPick={setTheme} />
        </div>
      </div>
      <div
        style={style}
        className="grid gap-3 rounded-md border border-border bg-background p-3 text-body text-foreground lg:grid-cols-[18rem_minmax(0,1fr)_20rem]"
      >
        <Card
          title="Sessions"
          aside={
            <Button tone="primary" size="sm" onClick={add}>
              New session
            </Button>
          }
        >
          <ToolbarSearch label="Search sessions" placeholder="Search sessions" value={query} onChange={setQuery} />
          <div className="flex flex-col gap-1">
            {sessions
              .filter((s) => s.title.toLowerCase().includes(query.toLowerCase()))
              .map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-current={s.id === current?.id}
                  onClick={() => {
                    setOpen(s.id)
                    setStep(-1)
                  }}
                  className="flex min-h-11 items-start gap-2 rounded-sm px-2 py-2 text-left hover:bg-accent aria-[current=true]:bg-accent"
                >
                  <AgentGlyph
                    state={s.id === current?.id && live ? live : s.state}
                    className={s.state === "error" ? "mt-0.5 text-destructive" : "mt-0.5 text-primary"}
                  />
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="truncate">{s.title}</span>
                    <span className="truncate font-mono text-meta text-muted-foreground">{s.branch}</span>
                  </span>
                </button>
              ))}
          </div>
        </Card>

        <Card title={current?.title ?? "No session"} aside={current && <Chip tone="primary">{current.branch}</Chip>}>
          <div className="flex flex-1 flex-col gap-2">
            {current?.lines.map((l, i) =>
              l.who === "tool" ? (
                <div
                  key={`${i}-${l.text}`}
                  className="flex items-center gap-2 font-mono text-meta text-muted-foreground"
                >
                  <AgentGlyph state="done" />
                  {l.text}
                </div>
              ) : (
                <p
                  key={`${i}-${l.text}`}
                  className={
                    l.who === "you" ? "max-w-[85%] self-end rounded-md bg-secondary px-3 py-2" : "max-w-[85%] py-1"
                  }
                >
                  {l.text}
                </p>
              ),
            )}
            {live && <AgentStatus state={live} />}
          </div>
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1 [&>*]:w-full">
              <TextField
                label="Message"
                value={draft}
                placeholder="Reply to the agent"
                clearLabel="Clear"
                onChange={setDraft}
                onBlur={() => {}}
                onKeyDown={(e) => e.key === "Enter" && send()}
                onClear={() => setDraft("")}
              />
            </div>
            <Button tone="primary" onClick={send}>
              Send
            </Button>
          </div>
        </Card>

        <div className="flex min-w-0 flex-col gap-3">
          <Card title="Settings">
            <Group title="Sessions">
              <Toggle label="Notify when a session finishes" checked={notify} onChange={setNotify} />
              <Choice label="Default engine" value={engine} picks={ENGINES} onPick={setEngine} />
              <IntRow settingId="home-font-size" label="Font size" value={size} min={10} max={24} onCommit={setSize} />
            </Group>
          </Card>
          <Card title="Worktree">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-mono text-meta text-muted-foreground">
                {current ? `~/worktrees/${current.branch}` : "Nothing here"}
              </span>
              {current && (
                <Chip tone={current.state === "error" ? "danger" : "success"}>
                  {current.state === "error" ? "failing" : "clean"}
                </Chip>
              )}
            </div>
            <Button tone="dangerQuiet" disabled={!current} onClick={() => setAsking(true)}>
              Delete worktree…
            </Button>
            {asking && current && (
              <ConfirmDialog
                title="Delete this worktree?"
                body="The branch stays. Uncommitted changes are lost."
                confirmLabel="Delete"
                onConfirm={async () => {
                  setSessions(sessions.filter((s) => s.id !== current.id))
                  setStep(-1)
                }}
                onClose={() => setAsking(false)}
              />
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
