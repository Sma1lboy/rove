import { Button } from "@sma1lboy/rove-ui/button.tsx"

export default function ButtonTone() {
  return (
    <>
      <Button>Cancel</Button>
      <Button tone="primary">Create session</Button>
      <Button tone="dangerQuiet">Discard</Button>
      <Button tone="danger">Delete worktree</Button>
    </>
  )
}
