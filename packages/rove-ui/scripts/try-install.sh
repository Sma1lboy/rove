#!/usr/bin/env bash
# Builds the registry, serves it on localhost and installs every item into a new Vite + React + Tailwind v4
# project with the shadcn CLI, then type-checks and builds that project. Needs the network; not part of pre-pr.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
work="${1:-$(mktemp -d)}"
port=5392
cd "$here" && bunx shadcn@latest build --output "$work/public/r"
SERVE_DIR="$work/public" SERVE_PORT="$port" bun -e 'Bun.serve({ port: Number(process.env.SERVE_PORT), fetch: (req) => new Response(Bun.file(process.env.SERVE_DIR + new URL(req.url).pathname)) })' >/dev/null 2>&1 &
server=$!
trap 'kill "$server"' EXIT
cd "$work" && bun create vite app --template react-ts >/dev/null
cd app && bun add -d tailwindcss @tailwindcss/vite >/dev/null
printf '@import "tailwindcss";\n' > src/index.css
cat > vite.config.ts <<'VITE'
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } },
})
VITE
for f in tsconfig.json tsconfig.app.json; do
  bun -e 'const f=process.argv[1],fs=require("fs");const j=JSON.parse(fs.readFileSync(f,"utf8").replace(/\/\*.*?\*\//g,""));(j.compilerOptions??={}).paths={"@/*":["./src/*"]};fs.writeFileSync(f,JSON.stringify(j,null,2))' "$f"
done
cat > components.json <<JSON
{
  "\$schema": "https://ui.shadcn.com/schema.json",
  "style": "new-york",
  "rsc": false,
  "tsx": true,
  "tailwind": { "config": "", "css": "src/index.css", "baseColor": "neutral", "cssVariables": true },
  "aliases": { "components": "@/components", "utils": "@/lib/utils", "ui": "@/components/ui", "lib": "@/lib", "hooks": "@/hooks" },
  "registries": { "@rove": "http://localhost:$port/r/{name}.json" }
}
JSON
bunx shadcn@latest add @rove/theme-rove @rove/button @rove/agent-status @rove/menu @rove/segmented @rove/tabs @rove/switch @rove/keycap @rove/dots @rove/error-line @rove/confirm-inline @rove/text-field @rove/number-field @rove/toolbar-search @rove/stale @rove/sheet @rove/swipe-row @rove/select @rove/menu-sheet @rove/settings-rows @rove/dialog @rove/toaster @rove/tooltip @rove/chip @rove/popover @rove/option-list @rove/chat-row @rove/chat-composer @rove/check-row @rove/nav-row @rove/resize-grip @rove/task-box @rove/pair-digits @rove/count-badge @rove/legend @rove/facts @rove/card-head @rove/section @rove/phone @rove/attach @rove/status-dots @rove/celestial -y
cat > src/App.tsx <<'APP'
import { useState } from "react"
import { AGENT_STATES, AgentStatus } from "@/components/ui/rove/agent-status"
import { Button } from "@/components/ui/rove/button"
import { ConfirmInline } from "@/components/ui/rove/confirm-inline"
import { Dots } from "@/components/ui/rove/dots"
import { ErrorLine } from "@/components/ui/rove/error-line"
import { Keycap } from "@/components/ui/rove/keycap"
import { Menu, type MenuState } from "@/components/ui/rove/menu"
import { Fold } from "@/components/ui/rove/motion"
import { NumberField } from "@/components/ui/rove/number-field"
import { Segmented } from "@/components/ui/rove/segmented"
import { MenuSheet } from "@/components/ui/rove/menu-sheet"
import { ChoiceDialog, ConfirmDialog, TextDialog } from "@/components/ui/rove/dialog"
import { CardHead } from "@/components/ui/rove/card-head"
import { CheckRow } from "@/components/ui/rove/check-row"
import { Fact, Facts } from "@/components/ui/rove/facts"
import { Legend } from "@/components/ui/rove/legend"
import { Section } from "@/components/ui/rove/section"
import { Chip } from "@/components/ui/rove/chip"
import { CountBadge } from "@/components/ui/rove/count-badge"
import { NavRow } from "@/components/ui/rove/nav-row"
import { PairDigits } from "@/components/ui/rove/pair-digits"
import { ResizeGrip } from "@/components/ui/rove/resize-grip"
import { TaskBox } from "@/components/ui/rove/task-box"
import { ChatBar, SendOrStop } from "@/components/ui/rove/chat-composer"
import { ChatFoldRow, ChatRow } from "@/components/ui/rove/chat-row"
import { OptionList, SearchList } from "@/components/ui/rove/option-list"
import { Popover } from "@/components/ui/rove/popover"
import { Select } from "@/components/ui/rove/select"
import { Toaster, showToast } from "@/components/ui/rove/toaster"
import { installTooltips } from "@/components/ui/rove/tooltip"
import { Choice, Group, IntRow, ReadOnlyRow, TextRow, Toggle } from "@/components/ui/rove/settings-rows"
import { AttachThumbs } from "@/components/ui/rove/attach"
import { NavButton, PhoneActions, PhoneGroup, PhoneListRow } from "@/components/ui/rove/phone"
import { CelestialPlate } from "@/components/ui/rove/celestial"
import { StatusDots } from "@/components/ui/rove/status-dots"
import { PickSheet } from "@/components/ui/rove/sheet"
import { Pending, SectionPending, Stale } from "@/components/ui/rove/stale"
import { SwipeRow } from "@/components/ui/rove/swipe-row"
import { Switch } from "@/components/ui/rove/switch"
import { Tabs } from "@/components/ui/rove/tabs"
import { TextField } from "@/components/ui/rove/text-field"
import { ToolbarSearch } from "@/components/ui/rove/toolbar-search"

installTooltips()

export default function App() {
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [picked, setPicked] = useState("nothing")
  const [size, setSize] = useState("m")
  const [tab, setTab] = useState("one")
  const [on, setOn] = useState(false)
  const [asking, setAsking] = useState(false)
  const [sheet, setSheet] = useState(false)
  const [engines, setEngines] = useState<string[]>(["claude"])
  const [repoQuery, setRepoQuery] = useState("")
  const [dialog, setDialog] = useState<"text" | "confirm" | "choice" | null>(null)
  const closeDialog = () => setDialog(null)
  const [text, setText] = useState("")
  const [count, setCount] = useState(3)
  const [query, setQuery] = useState("")
  const items = [
    { label: "Rename", key: "R", run: () => setPicked("Rename") },
    { label: "Move to", children: [{ label: "Done", run: () => setPicked("Done") }] },
    { label: "Delete", danger: true, section: "danger", run: () => setPicked("Delete") },
  ]
  return (
    <main className="flex min-h-screen flex-wrap items-center gap-2 bg-background p-6">
      <Button size="sm">Small</Button>
      <AttachThumbs items={[{ id: "a", name: "trace.log", size: 2048 }]} onRemove={() => {}} />
      <CelestialPlate scene="rings" />
      <StatusDots look="working" since={Date.now()} />
      <NavButton kind="back" label="Back" onClick={() => {}} />
      <PhoneGroup label="Sessions">
        <PhoneListRow title="Fix login" subtitle="main" onClick={() => {}} />
      </PhoneGroup>
      <PhoneActions actions={[{ label: "Merge", tone: "accent" }]} />
      <Section title="Engine" trailing={<Legend text="a · b" />}>
        <CardHead name="Claude" note="Installed" />
        <Facts><Fact term="Version">2.4.1</Fact></Facts>
      </Section>
      <CheckRow icon={null} name="rove" checked={on} onToggle={() => setOn(!on)} />
      <NavRow active onSelect={() => {}} plus>Kanban</NavRow>
      <span className="relative"><ResizeGrip edge="right" /><TaskBox done /><CountBadge count={count} /></span>
      <PairDigits verify="482917" label="Pairing code" />
      <ChatRow lead="running" doing="executing">Run bun test</ChatRow>
      <ChatFoldRow summary="Edit refund.ts">changed one line</ChatFoldRow>
      <ChatBar start={null} end={<SendOrStop stops={false} ready busy={false} sendLabel="Send" stopLabel="Stop" onStop={() => {}} />} />
      <Button>Neutral</Button>
      <Button tone="primary">Primary</Button>
      <Button tone="danger">Danger</Button>
      <Button tone="dangerQuiet" size="lg">Danger quiet</Button>
      <Button
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          setMenu({ x: box.left, y: box.bottom + 4, items, target: e.currentTarget })
        }}
      >
        Open menu
      </Button>
      <span>picked: {picked}</span>
      {menu && matchMedia("(max-width: 559px)").matches ? <MenuSheet state={menu} onClose={() => setMenu(null)} /> : <Menu state={menu} onClose={() => setMenu(null)} />}
      <Segmented label="Size" value={size} onPick={setSize} picks={[{ value: "s", label: "Small" }, { value: "m", label: "Medium" }, { value: "l", label: "Large" }]} />
      <Tabs boxed value={tab} onChange={setTab} tabs={[{ id: "one", label: "One" }, { id: "two", label: "Two" }]} />
      <Switch on={on} aria-label="Demo switch" onClick={() => setOn(!on)} />
      <Keycap label="Rebind" onPress={() => {}} onRemove={() => {}} removeLabel="Remove" removeShown>⌘K</Keycap>
      <Dots />
      <ErrorLine>Could not reach the server.</ErrorLine>
      <TextField label="Name" clearLabel="Clear" value={text} onChange={setText} onBlur={() => {}} onKeyDown={() => {}} onClear={() => setText("")} />
      <NumberField label="Count" value={count} min={0} max={5} onCommit={setCount} />
      <ToolbarSearch label="Search" value={query} onChange={setQuery} />
      <span>count: {count}</span>
      <Pending rows={2} className="w-40" />
      <Select label="Size" value={size} onPick={setSize} picks={[{ value: "s", label: "Small" }, { value: "m", label: "Medium" }, { value: "l", label: "Large" }]} />
      <Button onClick={() => setSheet(true)}>Open sheet</Button>
      <Toaster />
      <Popover label={`Engine: ${size}`} title="Engine">
        {(close) => (
          <OptionList heading="Size" digits value={size} options={[{ id: "s", label: "Small" }, { id: "m", label: "Medium", detail: "The default" }, { id: "l", label: "Large", note: "slow" }]} onPick={(id) => { setSize(id); close() }} />
        )}
      </Popover>
      <Popover label={`${engines.length} engines`} title="Engines">
        {() => (
          <OptionList heading="Run on several" value={engines[0] ?? ""} values={engines} options={[{ id: "claude", label: "Claude" }, { id: "codex", label: "Codex" }, { id: "kimi", label: "Kimi", disabled: true }]} onPick={(id) => setEngines(engines.includes(id) ? engines.filter((one) => one !== id) : [...engines, id])} />
        )}
      </Popover>
      <Popover label={`Repo: ${picked}`} title="Repo">
        {(close) => (
          <SearchList placeholder="Find a repo" empty="No repo matches" query={repoQuery} onQuery={setRepoQuery} rows={["rove", "magpie", "quill"].filter((name) => name.includes(repoQuery)).map((name) => ({ key: name, text: name, checked: name === picked }))} onPick={(key) => { setPicked(key); close() }} />
        )}
      </Popover>
      <span className="flex gap-2">
        <Chip tone="primary">primary</Chip>
        <Chip tone="muted">muted</Chip>
        <Chip tone="danger">danger</Chip>
        <Chip tone="warning">warning</Chip>
        <Chip tone="info">info</Chip>
        <Chip tone="success">success</Chip>
        <Chip>plain</Chip>
      </span>
      <Button title="Shows a toast with an action" onClick={() => showToast({ id: Date.now(), text: "Session archived", tone: "success", action: { label: "Undo", run: () => setPicked("undone") } }, { duration: 60000 })}>Toast</Button>
      <Button onClick={() => showToast({ id: "err", text: "Could not reach the server", tone: "error" }, { duration: 60000 })}>Error toast</Button>
      <Button onClick={() => setDialog("text")}>Rename dialog</Button>
      <Button onClick={() => setDialog("confirm")}>Delete dialog</Button>
      <Button onClick={() => setDialog("choice")}>Size dialog</Button>
      {dialog === "text" && <TextDialog title="Rename" initial={picked} submitLabel="rename" onClose={closeDialog} onSubmit={async (next) => setPicked(next)} />}
      {dialog === "confirm" && (
        <ConfirmDialog title="Delete it?" body="This cannot be undone." confirmLabel="delete" onClose={closeDialog} onConfirm={async () => { throw new Error("The server said no") }} />
      )}
      {dialog === "choice" && (
        <ChoiceDialog title="Size" current={size} onClose={closeDialog} onPick={async (next) => setSize(next)} choices={[{ value: "s", label: "Small" }, { value: "m", label: "Medium" }, { value: "l", label: "Large" }]} />
      )}
      <div className="w-full max-w-xl">
        <Group title="Editor" hint="Saved to `settings.json`.">
          <Toggle label="Word wrap" hint="Long lines fold." checked={asking} onChange={setAsking} />
          <Choice label="Size" value={size} onPick={setSize} picks={[{ value: "s", label: "Small" }, { value: "m", label: "Medium" }, { value: "l", label: "Large" }]} />
          <Choice label="Density" value={size} onPick={setSize} picks={[{ value: "s", label: "Compact rows" }, { value: "m", label: "Comfortable rows" }, { value: "l", label: "Spacious rows" }, { value: "x", label: "Follow the window" }, { value: "y", label: "Custom" }]} />
          <TextRow settingId="font" label="Font" clearLabel="Clear" value={picked} suggest={["Menlo", "Monaco"]} onCommit={setPicked} />
          <IntRow settingId="tab" label="Tab width" value={count} min={1} max={8} onCommit={setCount} />
          <ReadOnlyRow label="Version" value="2027.01" />
        </Group>
      </div>
      {sheet && <PickSheet title="Size" value={size} onPick={setSize} onClose={() => setSheet(false)} picks={[{ value: "s", label: "Small" }, { value: "m", label: "Medium" }, { value: "l", label: "Large" }]} />}
      <div className="w-60">
        <SwipeRow left={{ label: "Delete", tone: "danger", run: () => setPicked("swiped") }}>
          <div className="p-3">Swipe me left</div>
        </SwipeRow>
      </div>
      <Stale stale={on}>Dims while the switch is on.</Stale>
      <SectionPending failed error="timed out" onRetry={() => {}} />
      <div className="flex w-80 flex-col gap-2">
        <Button onClick={() => setAsking(true)}>Disconnect…</Button>
        {asking && <ConfirmInline body="Sessions stop seeing your account." action="Disconnect" onCancel={() => setAsking(false)} onConfirm={() => setAsking(false)} />}
        <Fold open={on}>Shown while the switch is on.</Fold>
      </div>
      {AGENT_STATES.map((state) => (
        <AgentStatus key={state} state={state} />
      ))}
    </main>
  )
}
APP
bunx tsc -b
bunx vite build --logLevel error
echo "installed and built in $work/app"
