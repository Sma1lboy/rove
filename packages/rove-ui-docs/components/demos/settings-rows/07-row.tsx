import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Group, Row } from "@sma1lboy/rove-ui/settings-rows.tsx"

export default function SettingsRowsRow() {
  return (
    <div className="w-full max-w-md">
      <Group>
        <Row label="Clean up worktrees" hint="Removes worktrees whose branch is merged.">
          <Button>Run now</Button>
        </Row>
        <Row label="Inline row" inline>
          <Button size="sm">Edit</Button>
        </Row>
        <Row label="Stacked row" hint="The control sits under the label." stack>
          <Button>Choose folder</Button>
        </Row>
        <Row label="Branch name" sample="feat/refund-rounding" />
      </Group>
    </div>
  )
}
