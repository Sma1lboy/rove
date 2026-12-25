import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Progress, ProgressRing } from "@sma1lboy/rove-ui/display/progress.tsx"
import { useState } from "react"

export default function ProgressMovingDemo() {
  const [value, setValue] = useState(30)
  const done = value >= 100
  return (
    <div className="flex w-full max-w-xs flex-col gap-4">
      <div className="flex items-center gap-4">
        <Progress
          label={done ? "Tests passed" : "Running tests"}
          value={value}
          caption
          hint={`${Math.round(value * 2.4)} of 240`}
          tone={done ? "success" : "primary"}
        />
        <ProgressRing label="Tests run" value={value} tone={done ? "success" : "primary"}>
          {value}
        </ProgressRing>
      </div>
      <Button className="self-start" onClick={() => setValue(done ? 0 : Math.min(100, value + 35))}>
        {done ? "Start over" : "Run more"}
      </Button>
    </div>
  )
}
