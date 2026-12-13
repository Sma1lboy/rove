"use client"
import { AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { type ReactNode, useState } from "react"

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
