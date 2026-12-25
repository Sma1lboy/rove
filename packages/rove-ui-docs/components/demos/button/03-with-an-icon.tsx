import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

export default function ButtonWithAnIcon() {
  return (
    <>
      <Button size="lg">
        <Icon name="git-branch" />
        New branch
      </Button>
      <Button size="lg" tone="primary">
        <Icon name="add" />
        New session
      </Button>
      <Button size="lg" tone="ink">
        Open the diff
        <Icon name="arrow-right" />
      </Button>
    </>
  )
}
