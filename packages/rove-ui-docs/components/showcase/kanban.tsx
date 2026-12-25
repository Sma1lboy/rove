"use client"
import { SHOWCASE_COPY } from "@/components/showcase/copy"
import { useLang } from "@/lib/use-lang"
import { type AgentState, AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chip, type ChipTone } from "@sma1lboy/rove-ui/chip.tsx"
import { TextDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import type { MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { StatusDots } from "@sma1lboy/rove-ui/status-dots.tsx"
import { showToast } from "@sma1lboy/rove-ui/toaster.tsx"
import { ToolbarSearch } from "@sma1lboy/rove-ui/toolbar-search.tsx"
import { type MouseEvent, useState } from "react"

const COLUMN_IDS = ["backlog", "doing", "review", "done"] as const
type ColumnId = (typeof COLUMN_IDS)[number]
type LabelId = keyof (typeof SHOWCASE_COPY)["en"]["kanban"]["labels"]

interface Ticket {
  readonly id: number
  readonly title?: string
  readonly branch: string
  readonly column: ColumnId
  readonly labels: readonly (readonly [ChipTone, LabelId])[]
  readonly state?: AgentState
}

const TICKETS: readonly Ticket[] = [
  { id: 1, branch: "feat/export-md", column: "backlog", labels: [["info", "feature"]] },
  { id: 2, branch: "fix/shortcut-wrap", column: "backlog", labels: [["danger", "bug"], ["muted", "phone"]] },
  { id: 3, branch: "feat/engine-memory", column: "backlog", labels: [["muted", "settings"]] },
  { id: 4, branch: "fix/refund-rounding", column: "doing", labels: [["danger", "bug"]], state: "executing" },
  { id: 5, branch: "feat/session-search", column: "doing", labels: [["info", "feature"]], state: "reading" },
  { id: 6, branch: "feat/settings-page", column: "review", labels: [["warning", "needsYou"]], state: "waiting" },
  { id: 7, branch: "feat/docs-dark", column: "review", labels: [["success", "checksPass"]] },
  { id: 8, branch: "fix/upload-test", column: "done", labels: [["success", "merged"]] },
  { id: 9, branch: "feat/pairing", column: "done", labels: [["success", "merged"]] },
]

function TicketCard({
  ticket,
  title,
  onMenu,
}: { ticket: Ticket; title: string; onMenu: (e: MouseEvent<HTMLElement>) => void }) {
  const { lang } = useLang()
  const t = SHOWCASE_COPY[lang].kanban
  const running = ticket.column === "doing" && ticket.state
  return (
    <li
      onContextMenu={onMenu}
      className="flex flex-col gap-2.5 rounded-[calc(var(--radius-panel)-8px)] bg-panel p-3 motion-safe:animate-rise-in"
    >
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 font-medium leading-normal wrap-anywhere">{title}</p>
        <Button variant="icon" aria-label={t.actionsFor(title)} aria-haspopup="menu" onClick={onMenu}>
          <Icon name="more" size="md" />
        </Button>
      </div>
      <p className="flex min-w-0 items-center gap-1.5 font-mono text-meta text-muted-foreground">
        <Icon name="git-branch" size="xs" />
        <span className="truncate">{ticket.branch}</span>
      </p>
      <div className="flex min-h-5 flex-wrap items-center gap-1.5">
        {ticket.labels.map(([tone, label]) => (
          <Chip key={label} tone={tone}>
            {t.labels[label]}
          </Chip>
        ))}
        {running ? (
          <AgentStatus state={ticket.state ?? "thinking"} className="ml-auto" />
        ) : (
          ticket.state === "waiting" && <StatusDots look="waiting" className="ml-auto" />
        )}
      </div>
    </li>
  )
}

export function KanbanPage() {
  const { lang, t: { site: c } } = useLang()
  const t = SHOWCASE_COPY[lang].kanban
  const [tickets, setTickets] = useState(TICKETS)
  const columns = COLUMN_IDS.map((id) => ({ id, title: t.columns[id] }))
  const titleOf = (ticket: Ticket) => ticket.title ?? t.titles[ticket.id - 1] ?? ""
  const [query, setQuery] = useState("")
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [adding, setAdding] = useState<ColumnId>()
  const shown = tickets.filter((each) => titleOf(each).toLowerCase().includes(query.trim().toLowerCase()))

  const move = (ticket: Ticket, column: ColumnId) => {
    setTickets((all) => [...all.filter((each) => each.id !== ticket.id), { ...ticket, column }])
    showToast({
      id: "move",
      tone: "success",
      text: t.movedTo(t.columns[column]),
      action: { label: c.undo, run: () => setTickets((all) => all.map((each) => (each.id === ticket.id ? ticket : each))) },
    })
  }
  const actions = (ticket: Ticket) => (e: MouseEvent<HTMLElement>) => {
    e.preventDefault()
    const box = e.currentTarget.getBoundingClientRect()
    const byPointer = e.type === "contextmenu"
    setMenu({
      x: byPointer ? e.clientX : box.left,
      y: byPointer ? e.clientY : box.bottom + 4,
      right: byPointer ? undefined : box.right,
      target: e.currentTarget,
      items: [
        {
          label: t.moveTo,
          children: columns
            .filter((each) => each.id !== ticket.column)
            .map((each) => ({ label: each.title, run: () => move(ticket, each.id) })),
        },
        {
          label: c.copyBranch,
          key: "c",
          run: () => {
            void navigator.clipboard?.writeText(ticket.branch)
            showToast({ id: "branch", tone: "success", text: c.branchCopied })
          },
        },
        {
          label: t.deleteCard,
          section: "end",
          danger: true,
          run: () => setTickets((all) => all.filter((each) => each.id !== ticket.id)),
        },
      ],
    })
  }

  return (
    <div className="flex h-dvh min-h-0 flex-col bg-canvas text-body text-foreground">
      <header className="flex flex-none flex-wrap items-center justify-between gap-3 px-6 pt-6 pb-4 w-narrow:px-4 w-narrow:pt-4">
        <div className="flex flex-col gap-1">
          <h1 className="font-semibold text-2xl tracking-tight">{c.kanban}</h1>
          <p className="text-muted-foreground">{t.lead}</p>
        </div>
        <div className="flex items-center gap-2 w-narrow:w-full">
          <ToolbarSearch
            label={t.searchCards}
            clearLabel={SHOWCASE_COPY[lang].clear}
            value={query}
            onChange={setQuery}
            className="w-narrow:min-w-0 w-narrow:flex-1"
          />
          <Button tone="primary" size="lg" onClick={() => setAdding("backlog")}>
            {t.newCard}
          </Button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1 snap-x snap-mandatory gap-3 overflow-x-auto px-6 pb-6 scrollbar-none w-narrow:px-4 w-narrow:pb-4">
        {columns.map((column) => {
          const cards = shown.filter((each) => each.column === column.id)
          return (
            <section
              key={column.id}
              aria-label={column.title}
              className="flex min-h-0 w-72 min-w-64 flex-1 snap-center flex-col rounded-panel bg-foreground/3 p-2 w-narrow:w-[85%] w-narrow:flex-none"
            >
              <h2 className="flex min-h-9 flex-none items-center gap-2 px-2 font-semibold text-title">
                {column.title}
                <span className="font-mono font-normal text-meta text-subtle-foreground tabular-nums">{cards.length}</span>
              </h2>
              <ul className="m-0 flex min-h-0 flex-1 list-none flex-col gap-2 overflow-y-auto p-0 scrollbar-none">
                {cards.map((ticket) => (
                  <TicketCard key={ticket.id} ticket={ticket} title={titleOf(ticket)} onMenu={actions(ticket)} />
                ))}
                {cards.length === 0 && (
                  <li className="grid min-h-20 place-items-center px-3 text-center text-meta text-muted-foreground">
                    {query ? t.noMatch : t.empty}
                  </li>
                )}
              </ul>
              <Button className="mt-2 flex-none justify-start! bg-transparent!" onClick={() => setAdding(column.id)}>
                <Icon name="add" />
                {t.addCard}
              </Button>
            </section>
          )
        })}
      </div>
      <Menu state={menu} onClose={() => setMenu(null)} />
      {adding && (
        <TextDialog
          title={t.newCardIn(t.columns[adding])}
          submitLabel={t.addCard}
          cancelLabel={c.cancel}
          closeLabel={SHOWCASE_COPY[lang].close}
          onSubmit={async (title) => {
            const id = Math.max(0, ...tickets.map((each) => each.id)) + 1
            setTickets((all) => [...all, { id, title, branch: `session-${id}`, column: adding, labels: [["muted", "fresh"]] }])
          }}
          onClose={() => setAdding(undefined)}
        />
      )}
    </div>
  )
}
