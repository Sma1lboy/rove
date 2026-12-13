"use client"
import { AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { ConfirmInline } from "@sma1lboy/rove-ui/confirm-inline.tsx"
import { ConfirmDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Keycap } from "@sma1lboy/rove-ui/keycap.tsx"
import type { MenuItem, MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
import { MenuSheet } from "@sma1lboy/rove-ui/menu-sheet.tsx"
import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { Fold, Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { NumberField } from "@sma1lboy/rove-ui/number-field.tsx"
import { OptionList } from "@sma1lboy/rove-ui/option-list.tsx"
import { Popover } from "@sma1lboy/rove-ui/popover.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { Select } from "@sma1lboy/rove-ui/select.tsx"
import { Choice, Group, IntRow, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { PickSheet } from "@sma1lboy/rove-ui/sheet.tsx"
import { Pending, Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { SwipeRow } from "@sma1lboy/rove-ui/swipe-row.tsx"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { TextField } from "@sma1lboy/rove-ui/text-field.tsx"
import { Toaster, showToast } from "@sma1lboy/rove-ui/toaster.tsx"
import { ToolbarSearch } from "@sma1lboy/rove-ui/toolbar-search.tsx"
import { installTooltips } from "@sma1lboy/rove-ui/tooltip.ts"
import { type ReactNode, useEffect, useState } from "react"

const ENGINES = [
  { value: "claude", label: "Claude" },
  { value: "codex", label: "Codex" },
  { value: "gemini", label: "Gemini" },
] as const

const SESSION_MENU: readonly MenuItem[] = [
  { label: "Rename", key: "r" },
  { label: "Open in terminal", key: "t" },
  { label: "Move to", children: [{ label: "rove" }, { label: "landing" }] },
  { label: "Delete worktree", danger: true, section: "Danger" },
]

function useMenu() {
  const [menu, setMenu] = useState<MenuState | null>(null)
  const open = (el: HTMLElement) => {
    const box = el.getBoundingClientRect()
    setMenu({ x: box.left, y: box.bottom + 4, items: SESSION_MENU, target: el })
  }
  return { menu, open, close: () => setMenu(null) }
}

function MenuDemo() {
  const { menu, open, close } = useMenu()
  return (
    <>
      <Button onClick={(e) => open(e.currentTarget)}>Session actions</Button>
      <Menu state={menu} onClose={close} />
    </>
  )
}

function MenuSheetDemo() {
  const { menu, open, close } = useMenu()
  return (
    <>
      <Button onClick={(e) => open(e.currentTarget)}>Open as a sheet</Button>
      {menu && <MenuSheet state={menu} onClose={close} />}
    </>
  )
}

function TabsDemo() {
  const [tab, setTab] = useState("chat")
  return (
    <Tabs
      boxed
      tabs={[
        { id: "chat", label: "Chat" },
        { id: "diff", label: "Diff" },
        { id: "terminal", label: "Terminal" },
      ]}
      value={tab}
      onChange={setTab}
    />
  )
}

function MotionDemo() {
  const [open, setOpen] = useState(true)
  const [count, setCount] = useState(3)
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <div className="flex items-center gap-3">
        <Button onClick={() => setOpen(!open)}>{open ? "Close" : "Open"}</Button>
        <Button onClick={() => setCount(count + 1)}>Add one</Button>
        <Swap on={count} className="font-mono">
          {count} sessions
        </Swap>
      </div>
      <Fold open={open}>
        <p className="m-0 text-muted-foreground text-meta">
          The body opens its own height, so what is under it slides.
        </p>
      </Fold>
    </div>
  )
}

function ConfirmInlineDemo() {
  const [answer, setAnswer] = useState("")
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <ConfirmInline
        title="Delete this worktree?"
        body="The branch stays. Uncommitted changes are lost."
        action="Delete"
        tone="danger"
        onCancel={() => setAnswer("Kept")}
        onConfirm={() => setAnswer("Deleted")}
      />
      <span className="text-meta text-muted-foreground">{answer}</span>
    </div>
  )
}

function TextFieldDemo() {
  const [value, setValue] = useState("feat/refund-rounding")
  return (
    <TextField
      label="Branch"
      value={value}
      placeholder="Branch name"
      clearLabel="Clear"
      onChange={setValue}
      onBlur={() => {}}
      onKeyDown={() => {}}
      onClear={() => setValue("")}
    />
  )
}

function NumberFieldDemo() {
  const [value, setValue] = useState(13)
  return <NumberField label="Font size" value={value} min={10} max={24} onCommit={setValue} />
}

function ToolbarSearchDemo() {
  const [value, setValue] = useState("")
  return <ToolbarSearch label="Search sessions" placeholder="Search sessions" value={value} onChange={setValue} />
}

function StaleDemo() {
  const [stale, setStale] = useState(false)
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <Button onClick={() => setStale(!stale)}>{stale ? "Fresh again" : "Make it stale"}</Button>
      <Stale stale={stale}>
        <p className="m-0">nightly dependency audit</p>
        <p className="m-0">docs link check</p>
      </Stale>
      <Pending rows={2} />
    </div>
  )
}

function SelectDemo() {
  const [value, setValue] = useState<string>("claude")
  return <Select label="Engine" value={value} picks={ENGINES} onPick={setValue} />
}

function SettingsRowsDemo() {
  const [notify, setNotify] = useState(true)
  const [engine, setEngine] = useState<string>("claude")
  const [size, setSize] = useState(13)
  return (
    <div className="w-full max-w-md">
      <Group title="Sessions">
        <Toggle label="Notify when a session finishes" checked={notify} onChange={setNotify} />
        <Choice label="Default engine" value={engine} picks={ENGINES} onPick={setEngine} />
        <IntRow settingId="font-size" label="Font size" value={size} min={10} max={24} onCommit={setSize} />
      </Group>
    </div>
  )
}

function DialogDemo() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Delete worktree…</Button>
      {open && (
        <ConfirmDialog
          title="Delete this worktree?"
          body="The branch stays. Uncommitted changes are lost."
          confirmLabel="Delete"
          onConfirm={async () => {}}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

function ToasterDemo() {
  return (
    <>
      <Button onClick={() => showToast({ id: Date.now(), tone: "success", text: "Pull request merged" })}>
        Show a toast
      </Button>
      <Button
        onClick={() =>
          showToast({ id: Date.now(), tone: "error", text: "Push rejected", action: { label: "Retry", run: () => {} } })
        }
      >
        With an action
      </Button>
      <Toaster />
    </>
  )
}

function TooltipDemo() {
  useEffect(installTooltips, [])
  return <Button title="Starts a session in a new worktree">Hover or focus me</Button>
}

function PopoverDemo() {
  const [engine, setEngine] = useState("claude")
  return (
    <Popover label={`Engine: ${engine}`} title="Pick an engine">
      {(close) => (
        <OptionList
          heading="Engine"
          options={ENGINES.map((pick) => ({ id: pick.value, label: pick.label }))}
          value={engine}
          onPick={(id) => {
            setEngine(id)
            close()
          }}
        />
      )}
    </Popover>
  )
}

function OptionListDemo() {
  const [picked, setPicked] = useState<readonly string[]>(["claude"])
  return (
    <Popover label={`${picked.length} engines`} title="Pick engines">
      {() => (
        <OptionList
          heading="Engines"
          digits
          options={ENGINES.map((pick) => ({ id: pick.value, label: pick.label, detail: `${pick.value} CLI` }))}
          value=""
          values={picked}
          onPick={(id) => setPicked(picked.includes(id) ? picked.filter((each) => each !== id) : [...picked, id])}
        />
      )}
    </Popover>
  )
}

function SheetDemo() {
  const [open, setOpen] = useState(false)
  const [engine, setEngine] = useState<string>("claude")
  return (
    <>
      <Button onClick={() => setOpen(true)}>Engine: {engine}</Button>
      {open && (
        <PickSheet title="Engine" value={engine} picks={ENGINES} onPick={setEngine} onClose={() => setOpen(false)} />
      )}
    </>
  )
}

function SwipeRowDemo() {
  const [last, setLast] = useState("Drag the row sideways on a touch screen")
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <SwipeRow
        left={{ label: "Pin", tone: "accent", run: () => setLast("Pinned") }}
        right={{ label: "Delete", tone: "danger", run: () => setLast("Deleted") }}
      >
        <div className="px-3 py-2.5">Fix the flaky login test</div>
      </SwipeRow>
      <span className="text-meta text-muted-foreground">{last}</span>
    </div>
  )
}

function SwitchDemo() {
  const [on, setOn] = useState(true)
  return <Switch on={on} aria-label="Notifications" onClick={() => setOn(!on)} />
}

function SegmentedDemo() {
  const [value, setValue] = useState("split")
  return (
    <Segmented
      label="Diff layout"
      value={value}
      picks={[
        { value: "split", label: "Split" },
        { value: "unified", label: "Unified" },
        { value: "off", label: "Off" },
      ]}
      onPick={setValue}
    />
  )
}

const PREVIEWS: Record<string, () => ReactNode> = {
  button: () => (
    <>
      <Button>Cancel</Button>
      <Button tone="primary">Create session</Button>
      <Button tone="dangerQuiet">Discard</Button>
      <Button tone="danger">Delete worktree</Button>
    </>
  ),
  chip: () => (
    <>
      <Chip>main</Chip>
      <Chip tone="primary">claude</Chip>
      <Chip tone="success">merged</Chip>
      <Chip tone="warning">behind 3</Chip>
      <Chip tone="danger">conflict</Chip>
    </>
  ),
  "agent-status": () => (
    <>
      <AgentStatus state="thinking" />
      <AgentStatus state="executing" />
      <AgentStatus state="done" />
      <AgentStatus state="error" />
    </>
  ),
  switch: SwitchDemo,
  segmented: SegmentedDemo,
  icons: () => (
    <span className="inline-flex items-center gap-3 text-title">
      <Chevron />
      <Chevron right />
      <Mark is="check" />
      <Mark is="close" />
      <Mark is="more" />
      <Mark is="plus" />
      <Mark is="pin" />
      <Mark is="star" />
      <Mark is="clock" />
      <Mark is="retry" />
      <Mark is="file" />
    </span>
  ),
  menu: MenuDemo,
  "menu-sheet": MenuSheetDemo,
  tabs: TabsDemo,
  keycap: () => (
    <>
      <Keycap label="Rebind new session" onPress={() => {}}>
        ⌘ N
      </Keycap>
      <Keycap tone="changed" label="Rebind search" onPress={() => {}} onRemove={() => {}} removeLabel="Reset">
        ⌘ K
      </Keycap>
      <Keycap tone="active" label="Press a key" onPress={() => {}}>
        Press a key
      </Keycap>
      <Keycap tone="empty" label="Add a key" onPress={() => {}}>
        Add
      </Keycap>
    </>
  ),
  dots: () => (
    <span className="inline-flex items-center gap-2 text-muted-foreground">
      Waiting for the other device <Dots />
    </span>
  ),
  "error-line": () => <ErrorLine>Could not reach the daemon. Is it running?</ErrorLine>,
  motion: MotionDemo,
  "confirm-inline": ConfirmInlineDemo,
  "text-field": TextFieldDemo,
  "number-field": NumberFieldDemo,
  "toolbar-search": ToolbarSearchDemo,
  stale: StaleDemo,
  select: SelectDemo,
  "settings-rows": SettingsRowsDemo,
  dialog: DialogDemo,
  toaster: ToasterDemo,
  tooltip: TooltipDemo,
  popover: PopoverDemo,
  "option-list": OptionListDemo,
  sheet: SheetDemo,
  "swipe-row": SwipeRowDemo,
}

export function Preview({ name }: { name: string }) {
  const Demo = PREVIEWS[name]
  if (!Demo) return null
  return (
    <div className="not-prose flex min-h-32 flex-wrap items-center justify-center gap-4 rounded-md border border-border bg-background p-6 text-body text-foreground">
      <Demo />
    </div>
  )
}
