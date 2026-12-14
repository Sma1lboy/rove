import { Switch } from "@sma1lboy/rove-ui/switch.tsx"

export default function SwitchDisabled() {
  return (
    <>
      <Switch on={false} disabled aria-label="Sync worktrees" />
      <Switch on disabled aria-label="Keep sessions" />
    </>
  )
}
