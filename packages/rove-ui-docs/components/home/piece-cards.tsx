"use client"
import { Card } from "@/components/home/card"
import { useLang } from "@/lib/use-lang"
import { AGENT_STATES, AgentGlyph, type AgentState, AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { TextDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { Fact, Facts } from "@sma1lboy/rove-ui/facts.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { MENU_CHECK, MENU_SEP, menuItemClass, menuKeyClass } from "@sma1lboy/rove-ui/menu.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { PairDigits } from "@sma1lboy/rove-ui/pair-digits.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { Select } from "@sma1lboy/rove-ui/select.tsx"
import { Choice, Group, IntRow, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { TextField } from "@sma1lboy/rove-ui/text-field.tsx"
import { showToast } from "@sma1lboy/rove-ui/toaster.tsx"
import { type CSSProperties, Fragment, useId, useRef, useState } from "react"

const ENGINES = [
  { value: "claude", label: "Claude" },
  { value: "codex", label: "Codex" },
  { value: "antigravity", label: "Antigravity" },
  { value: "opencode", label: "OpenCode" },
] as const

export function StatesCard({
  className = "xl:col-span-2",
  named,
  style,
}: { className?: string; named?: boolean; style?: CSSProperties }) {
  const [state, setState] = useState<AgentState>("thinking")
  const { t: { site: c } } = useLang()
  return (
    <Card title={c.agentStatus} className={className} style={style} aside={named && <AgentStatus state={state} />}>
      <div className="grid grid-cols-4 gap-1">
        {AGENT_STATES.map((each) => (
          <button
            key={each}
            type="button"
            title={each}
            aria-label={each}
            aria-pressed={each === state}
            onClick={() => setState(each)}
            className="grid h-11 place-items-center rounded-item transition-colors duration-120 hover:bg-accent focus-visible:outline-1 focus-visible:outline-ring aria-pressed:bg-control motion-reduce:transition-none"
          >
            <AgentGlyph state={each} className={`size-6 ${each === "error" ? "text-destructive" : "text-primary"}`} />
          </button>
        ))}
      </div>
    </Card>
  )
}

export function ControlsCard({ className = "xl:col-span-4", fill }: { className?: string; fill?: string }) {
  const [view, setView] = useState<string>("chat")
  const [engine, setEngine] = useState<string>("claude")
  const [auto, setAuto] = useState(true)
  const [busy, setBusy] = useState(false)
  const autoId = useId()
  const { t: { site: c } } = useLang()
  const run = () => {
    setBusy(true)
    setTimeout(() => {
      setBusy(false)
      showToast({ id: "run", tone: "success", text: c.testsPassed })
    }, 1400)
  }
  return (
    <Card
      title={c.controls}
      className={className}
      fill={fill}
      aside={<Chip tone={busy ? "primary" : "success"}>{busy ? c.running : c.clean}</Chip>}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button tone="primary" size="lg" disabled={busy} onClick={run}>
          {busy ? <Dots /> : <Icon name="play" />}
          {c.runTests}
        </Button>
        <Button size="lg" onClick={() => showToast({ id: "review", tone: "info", text: c.reviewAsked })}>
          {c.review}
        </Button>
        <Button
          tone="dangerQuiet"
          size="lg"
          onClick={() =>
            showToast({
              id: "discard",
              tone: "warning",
              text: c.discarded,
              action: { label: c.undo, run: () => showToast({ id: "discard", tone: "success", text: c.changesBack }) },
            })
          }
        >
          {c.discard}
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented
          label={c.view}
          value={view}
          picks={[
            { value: "chat", label: c.chat },
            { value: "diff", label: c.diff },
            { value: "terminal", label: c.terminal },
          ]}
          onPick={setView}
        />
        <Select label={c.engine} value={engine} picks={ENGINES} onPick={setEngine} />
      </div>
      <label className="flex min-h-8 cursor-pointer items-center justify-between gap-3 pl-1">
        <span id={autoId} className="font-medium">
          {c.autoApprove}
        </span>
        <Switch on={auto} aria-labelledby={autoId} onClick={() => setAuto(!auto)} />
      </label>
    </Card>
  )
}

export function MenuCard({ className = "xl:col-span-2" }: { className?: string }) {
  const [at, setAt] = useState(0)
  const [pinned, setPinned] = useState(false)
  const rows = useRef<(HTMLButtonElement | null)[]>([])
  const { t: { site: c } } = useLang()
  const actions: readonly { label: string; key?: string; pins?: boolean; danger?: boolean }[] = [
    { label: c.rename, key: "r" },
    { label: c.openTerminal, key: "t" },
    { label: c.pinTop, key: "p", pins: true },
    { label: c.deleteSession, danger: true },
  ]
  const move = (to: number) => rows.current[(to + actions.length) % actions.length]?.focus()
  return (
    <Card title={c.menu} className={className}>
      <div
        role="menu"
        aria-label={c.session}
        className="-mx-1.5 flex flex-col gap-0.5"
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") move(at + 1)
          else if (e.key === "ArrowUp") move(at - 1)
          else if (e.key === "Home") move(0)
          else if (e.key === "End") move(-1)
          else return
          e.preventDefault()
        }}
      >
        {actions.map((item, i) => {
          const pins = Boolean(item.pins)
          const danger = Boolean(item.danger)
          return (
            <Fragment key={item.label}>
              {danger && <hr className={MENU_SEP} />}
              <button
                ref={(el) => {
                  rows.current[i] = el
                }}
                type="button"
                role={pins ? "menuitemcheckbox" : "menuitem"}
                aria-checked={pins ? pinned : undefined}
                tabIndex={i === at ? 0 : -1}
                className={`${menuItemClass({ selected: i === at, danger })} focus-visible:outline-1! focus-visible:-outline-offset-1 focus-visible:outline-ring`}
                onMouseEnter={() => setAt(i)}
                onFocus={() => setAt(i)}
                onClick={() =>
                  pins
                    ? setPinned(!pinned)
                    : showToast({ id: "menu", tone: danger ? "warning" : "info", text: c.youPicked(item.label) })
                }
              >
                <span className="min-w-0 truncate">{item.label}</span>
                {pins && pinned ? (
                  <span className={MENU_CHECK} aria-hidden="true">
                    <Mark is="check" />
                  </span>
                ) : (
                  item.key && <span className={menuKeyClass({ selected: i === at })}>{item.key}</span>
                )}
              </button>
            </Fragment>
          )
        })}
      </div>
    </Card>
  )
}

export function SettingsCard({
  className = "lg:col-span-2 xl:col-span-4",
  short,
}: { className?: string; short?: boolean }) {
  const [notify, setNotify] = useState(true)
  const [engine, setEngine] = useState<string>("claude")
  const [rows, setRows] = useState<string>("roomy")
  const [size, setSize] = useState(13)
  const { t: { site: c } } = useLang()
  const density = [
    { value: "roomy", label: c.roomy },
    { value: "tight", label: c.tight },
  ]
  return (
    <Card title={c.settings} className={className}>
      <Group>
        <Toggle label={c.notifyDone} checked={notify} onChange={setNotify} />
        <Choice label={c.defaultEngine} value={engine} picks={ENGINES} onPick={setEngine} />
        <Choice label={c.rows} value={rows} picks={density} onPick={setRows} />
        {!short && (
          <IntRow settingId="home-font-size" label={c.fontSize} value={size} min={10} max={24} onCommit={setSize} />
        )}
      </Group>
    </Card>
  )
}

export function WorktreeCard({ className = "xl:col-span-4" }: { className?: string }) {
  const [branch, setBranch] = useState("feat/session-search")
  const [draft, setDraft] = useState(branch)
  const [naming, setNaming] = useState(false)
  const { t: { site: c } } = useLang()
  const save = () => {
    if (draft.trim()) setBranch(draft.trim())
    else setDraft(branch)
  }
  return (
    <Card title={c.worktree} className={className} aside={<Chip tone="success">{c.clean}</Chip>}>
      <div className="[&>*]:w-full">
        <TextField
          label={c.branch}
          value={draft}
          clearLabel={c.clear}
          onChange={setDraft}
          onBlur={save}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          onClear={() => setDraft("")}
        />
      </div>
      <div className="px-1 py-2">
        <Facts>
          <Fact term={c.folder}>~/worktrees/{branch}</Fact>
          <Fact term={c.basedOn}>main</Fact>
          <Fact term={c.ahead}>{c.aheadValue}</Fact>
          <Fact term={c.changed}>{c.changedValue}</Fact>
        </Facts>
      </div>
      <div className="mt-auto flex flex-wrap gap-2">
        <Button onClick={() => setNaming(true)}>{c.renameAsk}</Button>
        <Button
          onClick={() =>
            showToast({
              id: "push",
              tone: "success",
              text: c.pushed(branch),
              action: {
                label: c.undo,
                run: () => showToast({ id: "undo", tone: "info", text: c.nothingPushed }),
              },
            })
          }
        >
          {c.push}
        </Button>
      </div>
      {naming && (
        <TextDialog
          title={c.renameBranch}
          initial={branch}
          submitLabel={c.renameSubmit}
          cancelLabel={c.cancel}
          onSubmit={async (next) => {
            setBranch(next)
            setDraft(next)
          }}
          onClose={() => setNaming(false)}
        />
      )}
    </Card>
  )
}

export function PairCard({ className = "lg:col-span-2 xl:col-span-3" }: { className?: string }) {
  const [linked, setLinked] = useState(false)
  const { t: { site: c } } = useLang()
  return (
    <Card title={c.phone} className={className} aside={linked && <Chip tone="success">{c.paired}</Chip>}>
      <CardHead
        mark={<Icon name="device-mobile" size="lg" className="flex-none text-muted-foreground" />}
        name={c.pairPhone}
        note={c.pairNote}
      />
      <div className="grid flex-1 place-items-center py-6 [zoom:0.9]">
        <PairDigits label={c.pairingCode} verify="482915" />
      </div>
      <Button size="lg" tone={linked ? "neutral" : "primary"} onClick={() => setLinked(!linked)}>
        {linked ? c.forgetPhone : c.codesMatch}
      </Button>
    </Card>
  )
}
