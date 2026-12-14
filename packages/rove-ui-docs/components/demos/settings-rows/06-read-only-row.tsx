import { Group, ReadOnlyRow } from "@sma1lboy/rove-ui/settings-rows.tsx"

export default function SettingsRowsReadOnlyRow() {
  return (
    <div className="w-full max-w-md">
      <Group>
        <ReadOnlyRow label="Version" value="1.42.0" />
        <ReadOnlyRow label="Data folder" value="~/.rove" note="Sessions and worktree metadata live here." />
      </Group>
    </div>
  )
}
