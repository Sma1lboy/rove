"use client"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Keycap } from "@sma1lboy/rove-ui/keycap.tsx"
import { NumberField } from "@sma1lboy/rove-ui/number-field.tsx"
import { PairDigits } from "@sma1lboy/rove-ui/pair-digits.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { Select } from "@sma1lboy/rove-ui/select.tsx"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { TextField } from "@sma1lboy/rove-ui/text-field.tsx"
import { ToolbarSearch } from "@sma1lboy/rove-ui/toolbar-search.tsx"
import type { ReactNode } from "react"

const none = () => {}

export const CONTROL_THUMBS: Record<string, ReactNode> = {
  button: (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <Button tone="primary">Create session</Button>
      <Button>Cancel</Button>
      <Button tone="dangerQuiet">Delete</Button>
    </div>
  ),
  segmented: (
    <Segmented
      label="Diff layout"
      value="split"
      picks={[
        { value: "split", label: "Split" },
        { value: "unified", label: "Unified" },
        { value: "raw", label: "Raw" },
      ]}
      onPick={none}
    />
  ),
  tabs: (
    <Tabs
      tabs={[
        { id: "chat", label: "Chat" },
        { id: "diff", label: "Diff" },
        { id: "terminal", label: "Terminal" },
      ]}
      value="diff"
      onChange={none}
    />
  ),
  switch: (
    <div className="flex items-center gap-4">
      <Switch on aria-label="On" />
      <Switch on={false} aria-label="Off" />
    </div>
  ),
  select: <Select label="Engine" value="claude" picks={[{ value: "claude", label: "Claude" }]} onPick={none} />,
  keycap: (
    <div className="flex items-center gap-2">
      <Keycap label="New session" onPress={none}>
        ⌘ N
      </Keycap>
      <Keycap label="Find" tone="changed" onPress={none}>
        ⌘ K
      </Keycap>
    </div>
  ),
  "resize-grip": (
    <div className="flex h-20 w-44 gap-1.5">
      <div className="w-14 rounded-item bg-control" />
      <div className="w-0.5 rounded-full bg-primary" />
      <div className="flex-1 rounded-item bg-control" />
    </div>
  ),
  "text-field": (
    <TextField
      label="Branch"
      value="fix/refund-rounding"
      clearLabel="Clear"
      onChange={none}
      onBlur={none}
      onKeyDown={none}
      onClear={none}
    />
  ),
  "number-field": <NumberField label="Font size" value={13} min={10} max={24} onCommit={none} />,
  "toolbar-search": <ToolbarSearch label="Search sessions" value="" onChange={none} className="w-full max-w-52" />,
  "pair-digits": (
    <div className="[zoom:0.85]">
      <PairDigits label="Pairing code" verify="482915" />
    </div>
  ),
}
