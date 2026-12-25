import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

export default function ButtonIconOnly() {
  return (
    <>
      <Button size="lg" aria-label="Search">
        <Icon name="search" />
      </Button>
      <Button size="lg" tone="primary" aria-label="New session">
        <Icon name="add" />
      </Button>
      <Button size="lg" tone="dangerQuiet" aria-label="Delete worktree">
        <Icon name="delete" />
      </Button>
      <Button variant="icon" aria-label="Settings">
        <Icon name="settings" />
      </Button>
      <Button variant="iconOn" aria-label="Side panel" aria-pressed="true">
        <Icon name="layout-sidebar" />
      </Button>
    </>
  )
}
