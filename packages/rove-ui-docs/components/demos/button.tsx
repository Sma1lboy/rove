import { Button } from "@sma1lboy/rove-ui/button.tsx"

export default function ButtonDemo() {
  return (
    <div className="flex items-center gap-2">
      <Button>Cancel</Button>
      <Button tone="primary">Create session</Button>
    </div>
  )
}
