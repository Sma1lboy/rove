"use client"
import { Card } from "@/components/home/card"
import { AFTER_SEND, SESSIONS, type Session, lookOf } from "@/components/home/sessions"
import { AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ChatBar, ChatChip, ContextRing, SendOrStop } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { ChatRow } from "@sma1lboy/rove-ui/chat-row.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { ConfirmDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import type { MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { StatusDots } from "@sma1lboy/rove-ui/status-dots.tsx"
import { showToast } from "@sma1lboy/rove-ui/toaster.tsx"
import { ToolbarSearch } from "@sma1lboy/rove-ui/toolbar-search.tsx"
import { useEffect, useState } from "react"

function SessionRow({ session, current, onOpen }: { session: Session; current: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      aria-current={current}
      onClick={onOpen}
      className="flex min-h-13 items-center gap-3 rounded-item px-3 py-2 text-left transition-colors duration-120 hover:bg-accent focus-visible:outline-1 focus-visible:outline-ring aria-[current=true]:bg-selected motion-reduce:transition-none"
    >
      <StatusDots key={session.state} look={lookOf(session.state)} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate font-medium">{session.title}</span>
        <span className="truncate font-mono text-meta text-muted-foreground">{session.branch}</span>
      </span>
    </button>
  )
}

export function SessionCards() {
  const [sessions, setSessions] = useState(SESSIONS)
  const [open, setOpen] = useState(1)
  const [query, setQuery] = useState("")
  const [draft, setDraft] = useState("")
  const [step, setStep] = useState(-1)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [asking, setAsking] = useState(false)

  const current = sessions.find((s) => s.id === open) ?? sessions[0]
  const change = (id: number, next: (session: Session) => Session) =>
    setSessions((all) => all.map((s) => (s.id === id ? next(s) : s)))
  const working = step >= 0 && step < AFTER_SEND.length - 1

  // biome-ignore lint/correctness/useExhaustiveDependencies: each step is timed from the one before it
  useEffect(() => {
    const state = AFTER_SEND[step]
    if (!state) return
    change(open, (s) => ({ ...s, state }))
    if (!working) return
    const timer = setTimeout(() => setStep(step + 1), 1500)
    return () => clearTimeout(timer)
  }, [step])

  const show = (id: number) => {
    setOpen(id)
    setStep(-1)
  }
  const send = () => {
    if (!draft.trim() || !current) return
    change(current.id, (s) => ({ ...s, lines: [...s.lines, { who: "you", text: draft.trim() }] }))
    setDraft("")
    setStep(0)
  }
  const add = () => {
    const id = Math.max(0, ...sessions.map((s) => s.id)) + 1
    setSessions([{ id, title: "New session", branch: `session-${id}`, state: "waiting", lines: [] }, ...sessions])
    show(id)
  }
  const found = sessions.filter((s) => s.title.toLowerCase().includes(query.trim().toLowerCase()))

  return (
    <>
      <Card
        title="Sessions"
        className="lg:col-span-4 lg:row-span-2"
        aside={
          <Button tone="primary" onClick={add}>
            New session
          </Button>
        }
      >
        <ToolbarSearch label="Search sessions" value={query} onChange={setQuery} />
        <div className="flex flex-col gap-0.5">
          {found.map((s) => (
            <SessionRow key={s.id} session={s} current={s.id === current?.id} onOpen={() => show(s.id)} />
          ))}
          {found.length === 0 && (
            <p className="px-3 py-2 text-meta text-muted-foreground">
              {sessions.length ? "No session with that title." : "No sessions. Start one."}
            </p>
          )}
        </div>
      </Card>

      <Card
        title={current?.title ?? "No session"}
        className="min-h-108 lg:col-span-5 lg:row-span-2"
        aside={
          current && (
            <Button
              variant="icon"
              aria-label="Session actions"
              aria-haspopup="menu"
              onClick={(e) => {
                const box = e.currentTarget.getBoundingClientRect()
                setMenu({
                  x: box.left,
                  y: box.bottom + 4,
                  right: box.right,
                  target: e.currentTarget,
                  items: [
                    {
                      label: "Mark as done",
                      key: "d",
                      run: () => {
                        setStep(-1)
                        change(current.id, (s) => ({ ...s, state: "done" }))
                      },
                    },
                    {
                      label: "Copy branch name",
                      key: "c",
                      run: () => {
                        void navigator.clipboard.writeText(current.branch)
                        showToast({ id: "branch", tone: "success", text: "Branch name copied" })
                      },
                    },
                    { label: "Delete session…", section: "end", danger: true, run: () => setAsking(true) },
                  ],
                })
              }}
            >
              <Icon name="more" size="md" />
            </Button>
          )
        }
      >
        <div className="flex flex-1 flex-col gap-2 px-1">
          {current?.lines.map((l, i) =>
            l.who === "tool" || l.who === "failed" ? (
              <ChatRow key={`${i}-${l.text}`} lead={l.who === "failed" ? "failed" : "ok"}>
                {l.text}
              </ChatRow>
            ) : (
              <p
                key={`${i}-${l.text}`}
                className={
                  l.who === "you"
                    ? "max-w-[85%] self-end rounded-overlay bg-secondary px-3.5 py-2 leading-normal"
                    : "max-w-[90%] py-1 leading-normal"
                }
              >
                {l.text}
              </p>
            ),
          )}
          {current && <AgentStatus state={current.state} className="pt-1" />}
        </div>
        <form
          className="flex flex-col rounded-overlay border-hairline border-transparent bg-secondary p-1.5 transition-colors duration-120 focus-within:border-ring focus-within:bg-panel"
          onSubmit={(e) => {
            e.preventDefault()
            send()
          }}
        >
          <input
            aria-label="Message"
            value={draft}
            disabled={!current}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Reply to the agent"
            className="bg-transparent px-2.5 py-2 text-body outline-none placeholder:text-subtle-foreground touch:text-base"
          />
          <ChatBar
            start={
              <>
                <ChatChip
                  icon={<Icon name="add" size="md" />}
                  label="Add a file"
                  title="Add a file"
                  part="add"
                  onClick={() => showToast({ id: "file", tone: "info", text: "Files are switched off in this demo" })}
                />
                {current && (
                  <Chip tone="muted" className="truncate pl-1">
                    {current.branch}
                  </Chip>
                )}
              </>
            }
            end={
              <>
                <ContextRing
                  percent={42}
                  label="42% of the context used"
                  onClick={() => showToast({ id: "context", tone: "info", text: "42% of the context used" })}
                />
                <SendOrStop
                  stops={working && !draft}
                  ready={draft.trim().length > 0}
                  busy={false}
                  sendLabel="Send"
                  stopLabel="Stop"
                  onStop={() => {
                    setStep(-1)
                    if (current) change(current.id, (s) => ({ ...s, state: "waiting" }))
                  }}
                />
              </>
            }
          />
        </form>
      </Card>

      <Menu state={menu} onClose={() => setMenu(null)} />
      {asking && current && (
        <ConfirmDialog
          title={`Delete "${current.title}"?`}
          body="The branch stays. Uncommitted changes are lost."
          confirmLabel="Delete"
          onConfirm={async () => {
            setStep(-1)
            setSessions(sessions.filter((s) => s.id !== current.id))
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  )
}
