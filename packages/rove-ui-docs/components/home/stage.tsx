"use client"
import { Card } from "@/components/home/card"
import { Composer, Transcript, useOnScreen, useScript } from "@/components/home/live-chat"
import { ControlsCard, MenuCard, SettingsCard, StatesCard } from "@/components/home/piece-cards"
import { SESSIONS, type Session, lookOf } from "@/components/home/sessions"
import { useHomeTheme } from "@/lib/home-theme"
import { themeStyle } from "@/lib/look"
import { paletteOf } from "@/lib/presets"
import { useLang } from "@/lib/use-lang"
import type { AgentState } from "@sma1lboy/rove-ui/agent-status.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ConfirmDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import type { MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { StatusDots } from "@sma1lboy/rove-ui/status-dots.tsx"
import { showToast } from "@sma1lboy/rove-ui/toaster.tsx"
import { ToolbarSearch } from "@sma1lboy/rove-ui/toolbar-search.tsx"
import { type MouseEvent, useEffect, useState } from "react"

const FILL = "relative max-xl:h-116"

export function ChatCard({
  session,
  playing,
  onState,
  onMenu,
  className = "order-first xl:order-none xl:col-span-5 xl:row-span-3",
}: {
  session: Session
  playing: boolean
  onState?: (state: AgentState) => void
  onMenu?: (e: MouseEvent<HTMLElement>, finish: (state: AgentState) => void) => void
  className?: string
}) {
  const chat = useScript(session.script, session.ends, playing)
  const { t: { site: c } } = useLang()
  // biome-ignore lint/correctness/useExhaustiveDependencies: the list row follows the chat's state, not the callback
  useEffect(() => onState?.(chat.state), [chat.state])
  return (
    <Card
      title={session.title}
      className={`${FILL} ${className}`}
      aside={
        onMenu && (
          <Button
            variant="icon"
            aria-label={c.sessionActions}
            aria-haspopup="menu"
            onClick={(e) => onMenu(e, chat.finish)}
          >
            <Icon name="more" size="md" />
          </Button>
        )
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3 xl:absolute xl:inset-4 xl:top-15">
        <Transcript chat={chat} empty={c.emptyChat} />
        <Composer chat={chat} branch={session.branch} />
      </div>
    </Card>
  )
}

export function Stage() {
  const { t: { site: c }, lang } = useLang()
  const [sessions, setSessions] = useState(SESSIONS[lang])
  const [states, setStates] = useState<Record<number, AgentState>>({})
  const [open, setOpen] = useState(1)
  const [query, setQuery] = useState("")
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [asking, setAsking] = useState<Session>()
  const [ref, seen] = useOnScreen<HTMLDivElement>()
  const theme = useHomeTheme()
  const current = sessions.find((s) => s.id === open) ?? sessions[0]
  const found = sessions.filter((s) => s.title.toLowerCase().includes(query.trim().toLowerCase()))

  const add = () => {
    const id = Math.max(0, ...sessions.map((s) => s.id)) + 1
    setSessions([{ id, title: c.newSession, branch: `session-${id}`, ends: "waiting", script: [] }, ...sessions])
    setOpen(id)
  }
  const actions = (session: Session, finish?: (state: AgentState) => void) => (e: MouseEvent<HTMLElement>) => {
    e.preventDefault()
    const box = e.currentTarget.getBoundingClientRect()
    const byPointer = e.type === "contextmenu"
    setMenu({
      x: byPointer ? e.clientX : box.left,
      y: byPointer ? e.clientY : box.bottom + 4,
      ...(byPointer ? {} : { right: box.right }),
      target: e.currentTarget,
      items: [
        {
          label: c.markDone,
          key: "d",
          run: () => {
            finish?.("done")
            setStates((old) => ({ ...old, [session.id]: "done" }))
          },
        },
        {
          label: c.copyBranch,
          key: "c",
          run: () => {
            void navigator.clipboard?.writeText(session.branch)
            showToast({ id: "branch", tone: "success", text: c.branchCopied })
          },
        },
        { label: c.deleteSessionAsk, section: "end", danger: true, run: () => setAsking(session) },
      ],
    })
  }

  return (
    <section ref={ref} aria-label={c.stageLabel} className="grid gap-3 text-body lg:grid-cols-2 xl:grid-cols-12">
      <Card
        title={c.sessions}
        className="xl:col-span-3 xl:row-span-3"
        aside={
          <Button tone="primary" onClick={add}>
            {c.newShort}
          </Button>
        }
      >
        <ToolbarSearch label={c.searchSessions} value={query} onChange={setQuery} />
        <div className="flex min-h-0 flex-col gap-0.5 xl:overflow-y-auto xl:scrollbar-none">
          {found.map((s) => {
            const state = states[s.id] ?? (s.id === current?.id ? "thinking" : s.ends)
            return (
              <button
                key={s.id}
                type="button"
                aria-current={s.id === current?.id}
                onClick={() => setOpen(s.id)}
                onContextMenu={actions(s)}
                className="flex min-h-13 flex-none items-center gap-3 rounded-item px-3 py-2 text-left transition-colors duration-120 hover:bg-accent focus-visible:outline-1 focus-visible:outline-ring aria-[current=true]:bg-selected motion-reduce:transition-none"
              >
                <StatusDots key={lookOf(state)} look={lookOf(state)} />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate font-medium">{s.title}</span>
                  <span className="truncate font-mono text-meta text-muted-foreground">{s.branch}</span>
                </span>
              </button>
            )
          })}
          {found.length === 0 && (
            <p className="px-3 py-2 text-meta text-muted-foreground">
              {sessions.length ? c.noSessionMatch : c.noSessions}
            </p>
          )}
        </div>
      </Card>

      {current ? (
        <ChatCard
          key={current.id}
          session={current}
          playing={seen}
          onState={(state) => setStates((old) => (old[current.id] === state ? old : { ...old, [current.id]: state }))}
          onMenu={(e, finish) => actions(current, finish)(e)}
        />
      ) : (
        <Card title={c.noSession} className="order-first xl:order-none xl:col-span-5 xl:row-span-3">
          <p className="m-auto text-muted-foreground">{c.startSession}</p>
        </Card>
      )}

      <ControlsCard fill="bg-[color-mix(in_oklab,var(--primary)_8%,var(--panel))]" />
      <MenuCard />
      <StatesCard
        key={`${theme.base} ${theme.accent}`}
        style={{ ...themeStyle(paletteOf(theme, "dark"), true), colorScheme: "dark" }}
      />
      <SettingsCard short />

      <Menu state={menu} onClose={() => setMenu(null)} />
      {asking && (
        <ConfirmDialog
          title={c.deleteTitle(asking.title)}
          body={c.deleteBody}
          confirmLabel={c.delete}
          cancelLabel={c.cancel}
          onConfirm={async () => setSessions((all) => all.filter((s) => s.id !== asking.id))}
          onClose={() => setAsking(undefined)}
        />
      )}
    </section>
  )
}
