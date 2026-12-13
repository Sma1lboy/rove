import { AGENT_STATES, AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"
import { type ReactNode, useLayoutEffect, useRef, useState } from "react"
import type { RowStatus } from "rove-bridge/protocol"
import { Overlays } from "../overlays.tsx"
import { Button } from "../ui/button.tsx"
import { Chevron } from "../ui/chevron.tsx"
import { Chip } from "../ui/chip.tsx"
import { Dots } from "../ui/dots.tsx"
import { EngineIcon } from "../ui/engine-icon.tsx"
import { Fact } from "../ui/fact.tsx"
import { Mark, type MarkName } from "../ui/glyph.tsx"
import { Keycap } from "../ui/keycap.tsx"
import { Legend } from "../ui/legend.tsx"
import { Fold, Swap } from "../ui/motion.tsx"
import { NumberField } from "../ui/number-field.tsx"
import { Segmented } from "../ui/segmented.tsx"
import { Select } from "../ui/select.tsx"
import { ENG_FACTS } from "../ui/settings.ts"
import { Pending, SectionPending, Stale } from "../ui/stale.tsx"
import { BusyDots, StatusDots } from "../ui/status-dots.tsx"
import { StatusGlyph, StatusOrb } from "../ui/status-orb.tsx"
import { Switch } from "../ui/switch.tsx"
import { Tabs } from "../ui/tabs.tsx"
import { TextField } from "../ui/text-field.tsx"
import { TONE, type Tone } from "../ui/tone.ts"
import { ToolbarSearch } from "../ui/toolbar-search.tsx"
import { ChatFoldRow, ChatRow } from "../ui/transcript-row.tsx"
import { CLAUDE_ICON, CODEX_ICON } from "../wall/icons.ts"
import { BotTiles } from "./bots.tsx"
import { ChatTiles } from "./chat.tsx"
import { IndexList } from "./index-list.tsx"
import { Lists } from "./lists.tsx"
import { LiveTiles } from "./live.tsx"
import { OverlayTiles } from "./overlays.tsx"
import { ComposerTiles, PhoneTiles } from "./phone.tsx"
import { Named, Tile } from "./tile.tsx"

const PICKS = ["Dark", "Light", "Auto"].map((label) => ({ value: label, label }))
const VIEWS = ["Terminal", "Chat", "Files", "Diff"].map((label) => ({ id: label, label }))
const TONES = ["primary", "neutral", "danger", "dangerQuiet"] as const
const SIZES = ["sm", "md", "lg"] as const
const LABEL = { primary: "Primary", neutral: "Neutral", danger: "Danger", dangerQuiet: "Danger quiet" } as const
const MARKS: readonly MarkName[] = [
  "check",
  "x",
  "fold",
  "down",
  "back",
  "left",
  "up",
  "more",
  "pin",
  "dot",
  "star",
  "minus",
  "plus",
  "question",
  "alert",
  "clock",
  "dead",
  "retry",
  "jump",
  "file",
]
const status = (kind: RowStatus["kind"], reason?: RowStatus["reason"]): RowStatus => ({
  kind,
  since: 0,
  ...(reason ? { reason } : {}),
})
const STATUSES: readonly (readonly [string, RowStatus])[] = [
  ["working", status("running")],
  ["waiting", status("needs-input")],
  ["done", status("unseen")],
  ["failed", status("attention", "error")],
  ["idle", status("idle")],
]
const LOADS = ["no value", "remembered", "loaded", "failed"].map((label) => ({ value: label, label }))

function Sized({ children }: { children: ReactNode }) {
  const box = useRef<HTMLSpanElement>(null)
  const [height, setHeight] = useState(0)
  useLayoutEffect(() => setHeight(Math.round(box.current?.firstElementChild?.getBoundingClientRect().height ?? 0)), [])
  return (
    <span ref={box} className="flex flex-col items-center gap-1">
      {children}
      <span className="font-mono text-meta text-subtle">{height}</span>
    </span>
  )
}

function Controls() {
  const [theme, setTheme] = useState("Dark")
  const [view, setView] = useState("Files")
  const [on, setOn] = useState(true)
  const [text, setText] = useState("payments-api")
  const [find, setFind] = useState("")
  const [count, setCount] = useState(4)
  const [pressed, setPressed] = useState("")
  return (
    <>
      <Tile name="Button: tone × size" from="ui/button.tsx" wide>
        <div className="flex w-full flex-col gap-4">
          {SIZES.map((size) => (
            <div key={size} className="flex flex-wrap items-start gap-2.5">
              <span className="w-8 pt-1 font-mono text-meta text-subtle">{size}</span>
              {TONES.map((tone) => (
                <Sized key={tone}>
                  <Button tone={tone} size={size} onClick={() => setPressed(`${tone} ${size}`)}>
                    {LABEL[tone]}
                  </Button>
                </Sized>
              ))}
              <Sized>
                <Button size={size} disabled>
                  Disabled
                </Button>
              </Sized>
              {size === "md" && (
                <Sized>
                  <Button variant="icon" aria-label="more" onClick={() => setPressed("icon")}>
                    <Mark is="more" />
                  </Button>
                </Sized>
              )}
              {size === "lg" && (
                <>
                  <Sized>
                    <Select label="Theme" value={theme} picks={PICKS} onPick={setTheme} />
                  </Sized>
                  <Sized>
                    <ToolbarSearch label="Search" value={find} onChange={setFind} />
                  </Sized>
                </>
              )}
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="w-8 font-mono text-meta text-subtle">text</span>
            <Button variant="link">link</Button>
            <Button variant="linkDanger">linkDanger</Button>
            <span className="font-mono text-meta text-subtle">{pressed && `pressed: ${pressed}`}</span>
          </div>
        </div>
      </Tile>
      <Tile name="Segmented" from="ui/segmented.tsx">
        <Segmented label="Theme" value={theme} picks={PICKS} onPick={setTheme} />
      </Tile>
      <Tile name="Select" from="ui/select.tsx">
        <Select label="Theme" value={theme} picks={PICKS} onPick={setTheme} />
      </Tile>
      <Tile name="Tabs" from="ui/tabs.tsx" wide>
        <Tabs tabs={VIEWS} value={view} onChange={setView} />
        <Tabs tabs={VIEWS} value={view} onChange={setView} boxed />
      </Tile>
      <Tile name="Switch" from="ui/switch.tsx">
        <Switch on={on} aria-label="Shimmer on running tasks" onClick={() => setOn(!on)} />
        <span className="text-meta text-muted-foreground">{on ? "on" : "off"}</span>
      </Tile>
      <Tile name="NumberField" from="ui/number-field.tsx">
        <NumberField label="Parallel attempts" value={count} min={1} max={10} onCommit={setCount} />
      </Tile>
      <Tile name="TextField" from="ui/text-field.tsx">
        <TextField
          label="Workspace"
          value={text}
          placeholder="workspace"
          clearLabel="Clear"
          onChange={setText}
          onBlur={() => {}}
          onKeyDown={() => {}}
          onClear={() => setText("")}
        />
      </Tile>
      <Tile name="ToolbarSearch" from="ui/toolbar-search.tsx">
        <ToolbarSearch label="Search bots" value={find} onChange={setFind} />
      </Tile>
      <Tile name="Keycap" from="ui/keycap.tsx" wide>
        {(["idle", "changed", "empty", "active"] as const).map((tone) => (
          <Keycap key={tone} tone={tone} label={tone} onPress={() => setPressed(`keycap ${tone}`)}>
            {tone === "empty" ? "unset" : "⌘K"}
          </Keycap>
        ))}
      </Tile>
    </>
  )
}

function Marks() {
  return (
    <>
      <Tile name="Chip" from="ui/chip.tsx" wide>
        {(Object.keys(TONE) as Tone[]).map((tone) => (
          <Chip key={tone} tone={tone}>
            {tone}
          </Chip>
        ))}
        <Chip>plain</Chip>
      </Tile>
      <Tile name="Mark" from="ui/glyph.tsx" wide>
        {MARKS.map((is) => (
          <Named key={is} name={is}>
            <Mark is={is} />
          </Named>
        ))}
        <Named name="Chevron">
          <Chevron />
        </Named>
        <Named name="Chevron right">
          <Chevron right />
        </Named>
      </Tile>
      <Tile name="StatusDots · StatusOrb · StatusGlyph" from="ui/status-dots.tsx, ui/status-orb.tsx" wide>
        {STATUSES.map(([name, row]) => (
          <Named key={name} name={name}>
            <span className="inline-flex items-center gap-2">
              <StatusDots status={row} />
              <StatusOrb status={row} />
              <StatusGlyph status={row} />
            </span>
          </Named>
        ))}
        <Named name="BusyDots">
          <BusyDots />
        </Named>
        <Named name="Dots">
          <Dots />
        </Named>
      </Tile>
      <Tile name="AgentStatus · AgentGlyph" from="packages/rove-ui/src/agent-status.tsx" wide>
        <div className="flex flex-wrap gap-x-6 gap-y-2.5">
          {AGENT_STATES.map((state) => (
            <AgentStatus key={state} state={state} className="w-36" />
          ))}
        </div>
      </Tile>
      <Tile name="EngineIcon" from="ui/engine-icon.tsx">
        <EngineIcon icon={CLAUDE_ICON} name="Claude" />
        <EngineIcon icon={CODEX_ICON} name="Codex" />
        <EngineIcon icon={undefined} name="My Local Agent" seed="local" />
        <EngineIcon icon={CLAUDE_ICON} name="Claude" large />
      </Tile>
      <Tile name="Legend · Fact" from="ui/legend.tsx, ui/fact.tsx">
        <span className="text-meta text-subtle">
          <Legend text="↑↓ engine · enter set · esc cancel" />
        </span>
        <dl className={ENG_FACTS}>
          <Fact term="Version">0.9.334</Fact>
          <Fact term="Path">/opt/homebrew/bin/claude</Fact>
        </dl>
      </Tile>
    </>
  )
}

function States() {
  const [load, setLoad] = useState("loaded")
  const [open, setOpen] = useState(true)
  const [word, setWord] = useState(0)
  const rows = (
    <ul className="m-0 flex list-none flex-col p-0">
      {["nightly dependency audit", "docs link check", "weekly changelog digest"].map((row) => (
        <li key={row} className="flex h-7 items-center text-body">
          {row}
        </li>
      ))}
    </ul>
  )
  return (
    <>
      <Tile name="Pending · Stale · SectionPending" from="ui/stale.tsx" wide>
        <Segmented label="Load state" value={load} picks={LOADS} onPick={setLoad} />
        <div className="w-full">
          {load === "no value" || load === "failed" ? (
            <SectionPending
              failed={load === "failed"}
              error="the bridge refused this read"
              rows={3}
              row="h-7"
              onRetry={() => setLoad("loaded")}
            />
          ) : (
            <Stale key={load === "loaded" ? "fresh" : "kept"} stale={load === "remembered"}>
              {rows}
            </Stale>
          )}
          {load === "no value" && <Pending rows={1} row="h-5" className="w-48" />}
        </div>
      </Tile>
      <Tile name="Fold · Swap" from="ui/motion.tsx">
        <Button onClick={() => setOpen(!open)}>{open ? "Close" : "Open"}</Button>
        <Button onClick={() => setWord((n) => n + 1)}>Swap</Button>
        <Swap on={word}>
          <span className="font-mono text-meta">{["working", "waiting", "done"][word % 3]}</span>
        </Swap>
        <Fold open={open} className="w-full">
          <p className="m-0 text-meta text-muted-foreground">
            The body opens its own height, so what is under it slides.
          </p>
        </Fold>
      </Tile>
      <Tile name="ChatRow · ChatFoldRow" from="ui/transcript-row.tsx">
        <div className="flex w-full flex-col font-mono text-meta">
          <ChatRow lead="running">Thinking</ChatRow>
          <ChatRow lead="running" doing="reading">
            Read src/webhooks/refund.ts
          </ChatRow>
          <ChatRow lead="running" doing="searching">
            Grep "idempotency"
          </ChatRow>
          <ChatRow lead="running" doing="streaming">
            Edit src/webhooks/refund.ts
          </ChatRow>
          <ChatRow lead="running" doing="executing">
            Bash bun test test/refunds
          </ChatRow>
          <ChatRow lead="running" doing="indexing">
            Compacting the conversation
          </ChatRow>
          <ChatRow lead="ok">Read src/webhooks/refund.ts</ChatRow>
          <ChatRow lead="failed">Edit src/webhooks/refund.ts</ChatRow>
          <ChatFoldRow summary="3 tool calls">
            <ChatRow lead="ok">Grep "idempotency"</ChatRow>
          </ChatFoldRow>
        </div>
      </Tile>
    </>
  )
}

export function Gallery() {
  return (
    <div className="h-dvh overflow-y-auto bg-paper">
      <main className="mx-auto flex max-w-300 flex-col gap-4 p-4 font-sans text-body text-ink">
        <header className="flex flex-col gap-1">
          <h1 className="m-0 text-display font-bold">rove web components</h1>
          <p className="m-0 text-muted-foreground">
            The list below is every component in the source, read at build time. The tiles under it are the real pieces
            with made-up data: click, type and toggle them.
          </p>
        </header>
        <IndexList />
        {(
          [
            ["Controls", <Controls key="controls" />],
            ["Lists and rows", <Lists key="lists" />],
            ["Dialogs, menus and sheets", <OverlayTiles key="overlays" />],
            ["Composer", <ComposerTiles key="composer" />],
            ["Phone pieces", <PhoneTiles key="phone" />],
            ["Chat, transcript and cards", <ChatTiles key="chat" />],
            ["Bots", <BotTiles key="bots" />],
            ["Pages, panels and settings on demo data", <LiveTiles key="live" />],
            ["Marks and status", <Marks key="marks" />],
            ["States and motion", <States key="states" />],
          ] as const
        ).map(([title, tiles]) => (
          <section key={title} className="flex flex-col gap-2.5">
            <h2 className="m-0 font-mono text-meta text-subtle">{title}</h2>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">{tiles}</div>
          </section>
        ))}
      </main>
      <Overlays />
    </div>
  )
}
