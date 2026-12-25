"use client"
import { Card } from "@/components/home/card"
import { AGENT_STATES, AgentGlyph, type AgentState, AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { TextDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { Fact, Facts } from "@sma1lboy/rove-ui/facts.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"
import { PairDigits } from "@sma1lboy/rove-ui/pair-digits.tsx"
import { Choice, Group, IntRow, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { TextField } from "@sma1lboy/rove-ui/text-field.tsx"
import { showToast } from "@sma1lboy/rove-ui/toaster.tsx"
import { useState } from "react"

const ENGINES = [
  { value: "claude", label: "Claude" },
  { value: "codex", label: "Codex" },
  { value: "antigravity", label: "Antigravity" },
  { value: "opencode", label: "OpenCode" },
] as const
const DENSITY = [
  { value: "roomy", label: "Roomy" },
  { value: "tight", label: "Tight" },
] as const
const PAGES = [
  ["Sessions", "message"],
  ["Kanban", "layout-kanban"],
  ["Routines", "clock"],
  ["Machines", "device-laptop"],
] as const

export function StatesCard() {
  const [state, setState] = useState<AgentState>("thinking")
  return (
    <Card title="Agent status" className="xl:col-span-3" aside={<AgentStatus state={state} />}>
      <div className="grid grid-cols-4 gap-1">
        {AGENT_STATES.map((each) => (
          <button
            key={each}
            type="button"
            title={each}
            aria-label={each}
            aria-pressed={each === state}
            onClick={() => setState(each)}
            className="grid h-15 place-items-center rounded-item transition-colors duration-120 hover:bg-accent focus-visible:outline-1 focus-visible:outline-ring aria-pressed:bg-control motion-reduce:transition-none"
          >
            <AgentGlyph state={each} className={`size-6 ${each === "error" ? "text-destructive" : "text-primary"}`} />
          </button>
        ))}
      </div>
    </Card>
  )
}

export function NavCard() {
  const [page, setPage] = useState<string>("Sessions")
  return (
    <Card title="Navigation" className="xl:col-span-3">
      <nav aria-label="Example" className="flex flex-col gap-0.5">
        {PAGES.map(([name, icon]) => (
          <NavRow key={name} icon={icon} active={page === name} onSelect={() => setPage(name)}>
            {name}
          </NavRow>
        ))}
      </nav>
    </Card>
  )
}

export function SettingsCard() {
  const [notify, setNotify] = useState(true)
  const [engine, setEngine] = useState<string>("claude")
  const [density, setDensity] = useState<string>("roomy")
  const [size, setSize] = useState(13)
  return (
    <Card title="Settings" className="xl:col-span-5">
      <Group>
        <Toggle label="Notify when a session finishes" checked={notify} onChange={setNotify} />
        <Choice label="Default engine" value={engine} picks={ENGINES} onPick={setEngine} />
        <Choice label="Rows" value={density} picks={DENSITY} onPick={setDensity} />
        <IntRow settingId="home-font-size" label="Font size" value={size} min={10} max={24} onCommit={setSize} />
      </Group>
    </Card>
  )
}

export function WorktreeCard() {
  const [branch, setBranch] = useState("feat/session-search")
  const [draft, setDraft] = useState(branch)
  const [naming, setNaming] = useState(false)
  const save = () => {
    if (draft.trim()) setBranch(draft.trim())
    else setDraft(branch)
  }
  return (
    <Card title="Worktree" className="xl:col-span-4" aside={<Chip tone="success">clean</Chip>}>
      <div className="[&>*]:w-full">
        <TextField
          label="Branch"
          value={draft}
          clearLabel="Clear"
          onChange={setDraft}
          onBlur={save}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          onClear={() => setDraft("")}
        />
      </div>
      <div className="px-1 py-2">
        <Facts>
          <Fact term="Folder">~/worktrees/{branch}</Fact>
          <Fact term="Based on">main</Fact>
          <Fact term="Ahead">2 commits</Fact>
          <Fact term="Changed">3 files</Fact>
        </Facts>
      </div>
      <div className="mt-auto flex flex-wrap gap-2">
        <Button onClick={() => setNaming(true)}>Rename…</Button>
        <Button
          onClick={() =>
            showToast({
              id: "push",
              tone: "success",
              text: `Pushed ${branch}`,
              action: {
                label: "Undo",
                run: () => showToast({ id: "undo", tone: "info", text: "Nothing was pushed. This is a demo." }),
              },
            })
          }
        >
          Push
        </Button>
      </div>
      {naming && (
        <TextDialog
          title="Rename branch"
          initial={branch}
          submitLabel="rename"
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

export function PairCard() {
  const [linked, setLinked] = useState(false)
  return (
    <Card title="Phone" className="lg:col-span-2 xl:col-span-3" aside={linked && <Chip tone="success">paired</Chip>}>
      <CardHead
        mark={<Icon name="device-mobile" size="lg" className="flex-none text-muted-foreground" />}
        name="Pair your phone"
        note="Type this code on it."
      />
      <div className="grid flex-1 place-items-center py-6 [zoom:0.9]">
        <PairDigits label="Pairing code" verify="482915" />
      </div>
      <Button size="lg" tone={linked ? "neutral" : "primary"} onClick={() => setLinked(!linked)}>
        {linked ? "Forget this phone" : "The codes match"}
      </Button>
    </Card>
  )
}
