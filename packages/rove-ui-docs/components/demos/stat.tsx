import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Card } from "@sma1lboy/rove-ui/display/card.tsx"
import { Sparkline, Stat } from "@sma1lboy/rove-ui/display/stat.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useState } from "react"

const WEEKS = [
  { merged: 128, delta: 12, points: [4, 6, 5, 9, 8, 12, 14] },
  { merged: 1047, delta: -3, points: [14, 12, 13, 9, 10, 8, 9] },
  { merged: 96, delta: 0, points: [9, 9, 10, 9, 9, 10, 9] },
] as const

export default function StatDemo() {
  const [at, setAt] = useState(0)
  const week = WEEKS[at % WEEKS.length] ?? WEEKS[0]
  return (
    <div className="flex w-full max-w-64 flex-col gap-3 rounded-overlay bg-canvas p-4">
      <Card>
        <Stat
          label="Pull requests merged"
          icon={<Icon name="git-merge" />}
          value={week.merged.toLocaleString("en-US")}
          delta={week.delta}
          hint="vs last week"
        >
          <Sparkline label="Merged per day this week" points={week.points} />
        </Stat>
      </Card>
      <Button className="self-start" tone="raised" onClick={() => setAt(at + 1)}>
        Next week
      </Button>
    </div>
  )
}
