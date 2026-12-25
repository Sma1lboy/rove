import { Button } from "@sma1lboy/rove-ui/button.tsx"

export default function ButtonDisabled() {
  return (
    <>
      <Button disabled>Cancel</Button>
      <Button disabled tone="primary">
        Create session
      </Button>
      <Button disabled tone="dangerQuiet">
        Discard
      </Button>
    </>
  )
}
