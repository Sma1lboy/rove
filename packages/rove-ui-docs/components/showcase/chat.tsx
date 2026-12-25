"use client"
import { Composer, Transcript, useScript } from "@/components/home/live-chat"
import { SESSIONS, type Session, lookOf } from "@/components/home/sessions"
import { SHOWCASE_COPY } from "@/components/showcase/copy"
import { useLang } from "@/lib/use-lang"
import { type AgentState, AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import type { MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"
import { Sheet } from "@sma1lboy/rove-ui/sheet.tsx"
import { StatusDots } from "@sma1lboy/rove-ui/status-dots.tsx"
import { showToast } from "@sma1lboy/rove-ui/toaster.tsx"
import { ToolbarSearch } from "@sma1lboy/rove-ui/toolbar-search.tsx"
import { useEffect, useState } from "react"


function Rail({
  sessions,
  states,
  open,
  onOpen,
  onNew,
}: {
  sessions: readonly Session[]
  states: Record<number, AgentState>
  open: number
  onOpen: (id: number) => void
  onNew: () => void
}) {
  const { lang, t: { site: c } } = useLang()
  const t = SHOWCASE_COPY[lang]
  const [query, setQuery] = useState("")
  const [page, setPage] = useState(0)
  const pages = [
    [c.sessions, "message"],
    [c.kanban, "layout-kanban"],
    [c.routines, "clock"],
    [c.machines, "device-laptop"],
  ] as const
  const found = sessions.filter((s) => s.title.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <nav aria-label={t.chat.pages} className="flex flex-col gap-0.5">
        {pages.map(([name, icon], i) => (
          <NavRow key={icon} icon={icon} active={page === i} onSelect={() => setPage(i)}>
            {name}
          </NavRow>
        ))}
      </nav>
      <div className="flex items-center gap-2">
        <ToolbarSearch
          label={c.searchSessions}
          clearLabel={t.clear}
          value={query}
          onChange={setQuery}
          className="min-w-0 flex-1"
        />
        <Button tone="primary" size="lg" onClick={onNew}>
          {c.newShort}
        </Button>
      </div>
      <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1 scrollbar-none">
        {found.map((s) => {
          const state = states[s.id] ?? s.ends
          return (
            <button
              key={s.id}
              type="button"
              aria-current={s.id === open}
              onClick={() => onOpen(s.id)}
              className="flex min-h-13 flex-none cursor-pointer items-center gap-3 rounded-item px-3 py-2 text-left transition-colors duration-120 hover:bg-accent focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-ring aria-[current=true]:bg-selected motion-reduce:transition-none"
            >
              <StatusDots key={lookOf(state)} look={lookOf(state)} />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate font-medium">{s.title}</span>
                <span className="truncate font-mono text-meta text-muted-foreground">{s.branch}</span>
              </span>
            </button>
          )
        })}
        {found.length === 0 && <p className="px-3 py-2 text-meta text-muted-foreground">{c.noSessionMatch}</p>}
      </div>
    </div>
  )
}

function Thread({
  session,
  onState,
  onRail,
}: {
  session: Session
  onState: (state: AgentState) => void
  onRail: () => void
}) {
  const { lang, t: { site: c } } = useLang()
  const t = SHOWCASE_COPY[lang]
  const chat = useScript(session.script, session.ends, true)
  const [menu, setMenu] = useState<MenuState | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the rail follows the chat's state, not the callback
  useEffect(() => onState(chat.state), [chat.state])
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col rounded-panel bg-panel">
      <header className="flex min-h-14 flex-none items-center gap-3 px-4">
        <Button variant="icon" aria-label={c.sessions} className="md:hidden!" onClick={onRail}>
          <Icon name="layout-sidebar" size="md" />
        </Button>
        <h1 className="min-w-0 truncate font-semibold text-title">{session.title}</h1>
        <Chip tone="muted" className="min-w-0 flex-initial! truncate font-mono max-md:hidden">
          {session.branch}
        </Chip>
        <AgentStatus state={chat.state} className="ml-auto flex-none w-narrow:hidden" />
        <Button
          variant="icon"
          aria-label={c.sessionActions}
          aria-haspopup="menu"
          className="w-narrow:ml-auto"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            setMenu({
              x: box.left,
              y: box.bottom + 4,
              right: box.right,
              target: e.currentTarget,
              items: [
                { label: c.markDone, key: "d", run: () => chat.finish("done") },
                {
                  label: c.copyBranch,
                  key: "c",
                  run: () => {
                    void navigator.clipboard?.writeText(session.branch)
                    showToast({ id: "branch", tone: "success", text: c.branchCopied })
                  },
                },
                {
                  label: t.chat.archive,
                  section: "end",
                  run: () => showToast({ id: "archive", tone: "info", text: t.chat.archiveOff }),
                },
              ],
            })
          }}
        >
          <Icon name="more" size="md" />
        </Button>
      </header>
      <div className="mx-auto flex min-h-0 w-full max-w-176 flex-1 flex-col gap-3 px-4 pb-4">
        <Transcript chat={chat} empty={c.emptyChat} />
        <Composer chat={chat} branch={session.branch} />
      </div>
      <Menu state={menu} onClose={() => setMenu(null)} />
    </main>
  )
}

export function ChatPage() {
  const { lang, t: { site: c } } = useLang()
  const [sessions, setSessions] = useState<readonly Session[]>(SESSIONS[lang])
  const [states, setStates] = useState<Record<number, AgentState>>({})
  const [open, setOpen] = useState(1)
  const [sheet, setSheet] = useState(false)
  const current = sessions.find((s) => s.id === open) ?? sessions[0]
  const add = () => {
    const id = Math.max(0, ...sessions.map((s) => s.id)) + 1
    setSessions([{ id, title: c.newSession, branch: `session-${id}`, ends: "waiting", script: [] }, ...sessions])
    setOpen(id)
  }
  const rail = (close?: () => void) => (
    <Rail
      sessions={sessions}
      states={states}
      open={current?.id ?? 0}
      onOpen={(id) => {
        setOpen(id)
        close?.()
      }}
      onNew={() => {
        add()
        close?.()
      }}
    />
  )
  return (
    <div className="flex h-dvh min-h-0 gap-3 bg-canvas p-3 text-body text-foreground">
      <aside aria-label={c.sessions} className="flex w-68 flex-none flex-col px-1 pt-1 max-md:hidden">
        {rail()}
      </aside>
      {current && (
        <Thread
          key={current.id}
          session={current}
          onRail={() => setSheet(true)}
          onState={(state) => setStates((old) => (old[current.id] === state ? old : { ...old, [current.id]: state }))}
        />
      )}
      {sheet && (
        <Sheet label={c.sessions} title={c.sessions} onClose={() => setSheet(false)}>
          {(close) => <div className="flex max-h-[70dvh] min-h-0 flex-col px-3 pb-3">{rail(close)}</div>}
        </Sheet>
      )}
    </div>
  )
}
