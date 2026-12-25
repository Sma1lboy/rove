"use client"
import { MenuList } from "@/components/home/piece-cards"
import { SESSIONS, lookOf, settled } from "@/components/home/sessions"
import { Thumb } from "@/components/thumbs"
import type { CatalogGroup } from "@/lib/catalog"
import { GROUPS } from "@/lib/i18n"
import { useLang } from "@/lib/use-lang"
import { type AgentState, AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { type CelestialScene, CelestialPlate } from "@sma1lboy/rove-ui/celestial.tsx"
import { SendOrStop } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { ChatRow } from "@sma1lboy/rove-ui/chat-row.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { ConfirmDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { Pagination } from "@sma1lboy/rove-ui/display/pagination.tsx"
import { Progress } from "@sma1lboy/rove-ui/display/progress.tsx"
import { Stat } from "@sma1lboy/rove-ui/display/stat.tsx"
import { Stepper } from "@sma1lboy/rove-ui/display/stepper.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import type { MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"
import { NumberField } from "@sma1lboy/rove-ui/number-field.tsx"
import { PairDigits } from "@sma1lboy/rove-ui/pair-digits.tsx"
import { SURFACE } from "@sma1lboy/rove-ui/popover-recipes.ts"
import { Popover } from "@sma1lboy/rove-ui/popover.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { StatusDots } from "@sma1lboy/rove-ui/status-dots.tsx"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { TextField } from "@sma1lboy/rove-ui/text-field.tsx"
import { type ToastTone, showToast } from "@sma1lboy/rove-ui/toaster.tsx"
import Link from "next/link"
import { type ReactNode, useEffect, useState } from "react"
import { createPortal } from "react-dom"

function Controls() {
  const [tab, setTab] = useState("chat")
  const [on, setOn] = useState(true)
  const { t: { site: c } } = useLang()
  const tabs = [
    { id: "chat", label: c.chat },
    { id: "diff", label: c.diff },
    { id: "terminal", label: c.terminal },
  ]
  return (
    <div className="flex flex-col items-center gap-4">
      <Tabs label={c.session} boxed tabs={tabs} value={tab} onChange={setTab} />
      <div className="flex items-center gap-2.5">
        <Button tone="primary">{c.save}</Button>
        <Button>{c.cancel}</Button>
        <Switch on={on} aria-label={c.notifyMe} onClick={() => setOn(!on)} />
      </div>
    </div>
  )
}

export function Fields() {
  const [name, setName] = useState("fix/refund-rounding")
  const [size, setSize] = useState(13)
  const { t: { site: c } } = useLang()
  return (
    <div className="flex w-56 max-w-full flex-col gap-2.5 touch:w-64">
      <TextField
        label={c.branch}
        placeholder={c.branchName}
        value={name}
        invalid={!name.trim()}
        clearLabel={c.clear}
        onChange={setName}
        onBlur={() => {}}
        onKeyDown={() => {}}
        onClear={() => setName("")}
      />
      <div className="flex min-h-8 items-center justify-between gap-3">
        {name.trim() ? (
          <span className="pl-1 text-muted-foreground">{c.fontSize}</span>
        ) : (
          <ErrorLine className="pl-1">{c.branchNeedsName}</ErrorLine>
        )}
        {name.trim() && <NumberField label={c.fontSize} value={size} min={10} max={24} onCommit={setSize} />}
      </div>
    </div>
  )
}

export function Overlays({ open }: { open?: boolean }) {
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [asking, setAsking] = useState(false)
  const { t: { site: c } } = useLang()
  return (
    <div className={open ? "flex flex-col items-start gap-2" : "flex flex-wrap items-center justify-center gap-2"}>
      {!open && (
        <Button
          aria-haspopup="menu"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            setMenu({
              x: box.left,
              y: box.bottom + 4,
              target: e.currentTarget,
              items: [
                { label: c.rename, key: "r", run: () => {} },
                {
                  label: c.moveTo,
                  children: [
                    { label: c.backlog, run: () => {} },
                    { label: c.inReview, run: () => {} },
                  ],
                },
                { label: c.deleteAsk, section: "end", danger: true, run: () => setAsking(true) },
              ],
            })
          }}
        >
          {c.menu}
        </Button>
      )}
      <Popover label={c.popover} title={c.branchDetails} sans>
        {() => (
          <div className="flex flex-col gap-1 p-4">
            <strong className="font-semibold text-body">fix/refund-rounding</strong>
            <p className="m-0 text-muted-foreground">{c.branchDetailsBody}</p>
          </div>
        )}
      </Popover>
      <Button onClick={() => setAsking(true)}>{c.dialog}</Button>
      <Menu state={menu} onClose={() => setMenu(null)} />
      {asking &&
        createPortal(
          <ConfirmDialog
            title={c.deleteThisSession}
            body={c.deleteBody}
            confirmLabel={c.delete}
            cancelLabel={c.cancel}
            onConfirm={async () => {}}
            onClose={() => setAsking(false)}
          />,
          document.body,
        )}
    </div>
  )
}

function OpenOverlays() {
  return (
    <div className="flex items-center justify-center gap-4">
      <div className={`w-46 p-edge-1 ${SURFACE}`}>
        <MenuList />
      </div>
      <Overlays open />
    </div>
  )
}

function Rows() {
  const { t: { site: c } } = useLang()
  const pages = [
    [c.sessions, "message"],
    [c.kanban, "layout-kanban"],
    [c.routines, "clock"],
  ] as const
  const [page, setPage] = useState<string>(pages[0][0])
  return (
    <nav aria-label={c.examplePages} className="flex w-52 max-w-full flex-col gap-0.5">
      {pages.map(([name, icon]) => (
        <NavRow key={name} icon={icon} active={page === name} onSelect={() => setPage(name)}>
          {name}
        </NavRow>
      ))}
    </nav>
  )
}

const TURN: readonly AgentState[] = ["thinking", "reading", "executing", "verifying", "done"]

function Agents() {
  const [step, setStep] = useState(TURN.length - 1)
  const state = TURN[step] ?? "done"
  const working = step < TURN.length - 1
  const { t: { site: c } } = useLang()
  useEffect(() => {
    if (!working) return
    const timer = setTimeout(() => setStep(step + 1), 1300)
    return () => clearTimeout(timer)
  }, [step, working])
  return (
    <form
      className="flex w-56 max-w-full flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        setStep(0)
      }}
    >
      <ChatRow lead={step > 1 || !working ? "ok" : "running"} doing="reading">
        <span className="truncate">Read src/billing/refund.ts</span>
      </ChatRow>
      <div className="flex items-center justify-between gap-3">
        <AgentStatus state={state} />
        <SendOrStop
          stops={working}
          ready
          busy={false}
          sendLabel={c.runAgain}
          stopLabel={c.stop}
          onStop={() => setStep(TURN.length - 1)}
        />
      </div>
    </form>
  )
}

export function Feedback() {
  const { t: { site: c } } = useLang()
  const tones: readonly [ToastTone, string, string][] = [
    ["success", c.saved, c.branchPushed],
    ["warning", c.warn, c.contextFull],
    ["error", c.fail, c.pushRejected],
  ]
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex flex-wrap justify-center gap-2">
        {tones.map(([tone, label, text]) => (
          <Button key={tone} onClick={() => showToast({ id: tone, tone, text })}>
            {label}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap justify-center gap-1.5">
        <Chip tone="success">{c.clean}</Chip>
        <Chip tone="warning">{c.behind}</Chip>
        <Chip tone="danger">{c.conflict}</Chip>
      </div>
    </div>
  )
}

function Phone() {
  const [linked, setLinked] = useState(false)
  const { t: { site: c } } = useLang()
  return (
    <div className="flex flex-col items-center gap-3">
      <PairDigits label={c.pairingCode} verify="482915" />
      <Button tone={linked ? "neutral" : "primary"} onClick={() => setLinked(!linked)}>
        {linked ? c.forgetPhone : c.codesMatch}
      </Button>
    </div>
  )
}

function Foundations() {
  const [scene, setScene] = useState<CelestialScene>("orbit")
  const { t: { site: c } } = useLang()
  const scenes: readonly { value: CelestialScene; label: string }[] = [
    { value: "orbit", label: c.orbit },
    { value: "rings", label: c.rings },
    { value: "comet", label: c.comet },
  ]
  return (
    <div className="flex items-center gap-4 max-sm:flex-col max-sm:gap-3">
      <CelestialPlate key={scene} scene={scene} className="w-32!" />
      <Segmented label={c.scene} value={scene} picks={scenes} onPick={setScene} />
    </div>
  )
}

const RUNS = [
  [128, 4, 72],
  [131, 2, 78],
  [140, 7, 91],
] as const

function Display() {
  const [run, setRun] = useState(0)
  const { t: { site: c } } = useLang()
  const [passing, delta, covered] = RUNS[run % RUNS.length] ?? RUNS[0]
  return (
    <div className="flex w-64 max-w-full flex-col gap-5">
      <div className="flex items-start justify-between gap-4">
        <Stat label={c.passing} value={passing} delta={delta} />
        <Button onClick={() => setRun(run + 1)}>{c.rerun}</Button>
      </div>
      <Progress label={c.coverage} caption value={covered} />
    </div>
  )
}

function Navigation() {
  const [at, setAt] = useState(1)
  const [page, setPage] = useState(3)
  const { t: { site: c } } = useLang()
  return (
    <div className="flex w-full max-w-80 flex-col items-center gap-4">
      <Stepper
        label={c.stepsLabel}
        layout="across"
        steps={c.steps.map((label) => ({ label }))}
        current={at}
        onStep={setAt}
      />
      <Pagination label={c.pagesLabel} page={page} pages={9} around={0} onPage={setPage} />
      <Button onClick={() => setAt((at + 1) % (c.steps.length + 1))}>{c.nextStep}</Button>
    </div>
  )
}

function Blocks() {
  const { lang, t: { site: c } } = useLang()
  const sessions = SESSIONS[lang].slice(0, 4)
  const [open, setOpen] = useState(0)
  const session = sessions[open]
  if (!session) return null
  const rows = settled(session.script)
  const asked = rows.find((row) => row.kind === "you")
  const did = rows.find((row) => row.kind === "tool")
  return (
    <div className="flex h-43 w-full max-w-88 gap-1 rounded-overlay bg-canvas p-1 text-meta">
      <div role="group" aria-label={c.sessions} className="flex w-32 flex-none flex-col gap-0.5 p-1">
        {sessions.map((each, i) => (
          <button
            key={each.id}
            type="button"
            aria-pressed={i === open}
            onClick={() => setOpen(i)}
            className="flex min-h-8 items-center gap-2 rounded-control px-2 text-left transition-colors duration-120 hover:bg-accent focus-visible:outline-1 focus-visible:outline-ring aria-pressed:bg-selected motion-reduce:transition-none"
          >
            <StatusDots look={lookOf(each.ends)} />
            <span className="truncate font-medium">{each.title}</span>
          </button>
        ))}
      </div>
      <div
        key={session.id}
        className="flex min-w-0 flex-1 flex-col gap-1.5 rounded-[calc(var(--radius-overlay)-4px)] bg-panel p-3 motion-safe:animate-fade-in"
      >
        {asked && (
          <p className="max-w-[90%] self-end rounded-item bg-control px-2.5 py-1.5 leading-normal">
            <span className="line-clamp-2">{asked.text}</span>
          </p>
        )}
        {did?.kind === "tool" && (
          <ChatRow lead={did.state} doing={did.doing}>
            <span className="truncate">{did.text}</span>
          </ChatRow>
        )}
        <AgentStatus state={session.ends} className="mt-auto" />
      </div>
    </div>
  )
}

const PREVIEWS: Record<string, () => ReactNode> = {
  display: Display,
  navigation: Navigation,
  controls: Controls,
  fields: Fields,
  overlays: OpenOverlays,
  blocks: Blocks,
  "lists-and-rows": Rows,
  "chat-and-agents": Agents,
  feedback: Feedback,
  phone: Phone,
  foundations: Foundations,
}

export function Categories({ groups, count }: { groups: readonly CatalogGroup[]; count: number }) {
  const { t: { site: c }, to, lang } = useLang()
  return (
    <section aria-labelledby="groups" className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="flex flex-col gap-2">
          <h2 id="groups" className="font-semibold text-3xl tracking-tight sm:text-4xl">
            {c.groupsTitle(count, groups.length)}
          </h2>
          <p className="max-w-xl text-pretty text-muted-foreground leading-relaxed">
            {c.groupsLead}
          </p>
        </div>
        <Link
          href={to("/components")}
          className="inline-flex items-center gap-1.5 rounded-control font-medium text-muted-foreground transition-colors duration-120 hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-ring motion-reduce:transition-none"
        >
          {c.seeAll} <Icon name="arrow-right" size="md" />
        </Link>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {groups.map((group) => {
          const Preview = PREVIEWS[group.id]
          return (
            <li key={group.id} className="reveal flex min-w-0 flex-col rounded-panel bg-panel text-body">
              <div className="flex min-h-48 items-center justify-center px-5 pt-5">
                {Preview ? <Preview /> : <Thumb name={group.items[0]?.name ?? ""} className="h-43 w-full overflow-hidden" />}
              </div>
              <div className="flex flex-col gap-1.5 px-5 pt-3 pb-5">
                <h3 className="flex items-baseline justify-between gap-2 font-semibold text-title">
                  <Link
                    href={to(`/components#${group.id}`)}
                    className="rounded-control hover:text-primary focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-ring"
                  >
                    {lang === "zh" ? (GROUPS[group.id] ?? group.title) : group.title}
                  </Link>
                  <span className="font-semibold text-xl text-foreground leading-none tracking-tight tabular-nums">
                    {group.items.length}
                  </span>
                </h3>
                <p className="line-clamp-2 text-meta text-muted-foreground leading-normal">
                  {group.items.map((item) => item.title).join(", ")}
                </p>
              </div>
            </li>
          )
        })}
        <li className="reveal flex min-w-0">
          <Link
            href={to("/components")}
            className="dark group flex min-h-48 w-full flex-col justify-between gap-6 rounded-panel bg-panel p-5 text-foreground transition-[scale] duration-120 ease-out focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-99 motion-reduce:transition-none motion-reduce:active:scale-none"
          >
            <span className="font-mono text-meta text-muted-foreground">@rove/*</span>
            <span className="flex items-end justify-between gap-4">
              <span className="flex min-w-0 flex-col gap-2">
                <span className="font-semibold text-6xl leading-none tracking-[-0.04em] tabular-nums">{count}</span>
                <span className="text-muted-foreground">{c.allPieces}</span>
              </span>
              <span className="grid size-10 flex-none place-items-center rounded-control bg-control transition-transform duration-120 ease-out group-hover:translate-x-0.5 motion-reduce:transition-none">
                <Icon name="arrow-right" size="md" />
              </span>
            </span>
          </Link>
        </li>
      </ul>
    </section>
  )
}
