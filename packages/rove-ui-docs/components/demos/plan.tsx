import { Plan } from "@sma1lboy/rove-ui/ai/plan.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"

const STEPS = [
  { id: "1", text: "Reproduce the rounding bug with a failing test", state: "done", duration: "0.6s" },
  { id: "2", text: "Round once, at the end, in src/billing/refund.ts", state: "done", duration: "1.1s" },
  { id: "3", text: "Run bun test billing", state: "doing", note: "14 of 22 tests so far" },
  { id: "4", text: "Update the changelog", state: "todo" },
  { id: "5", text: "Migrate old refunds", state: "skipped", note: "Not needed, stored values were right." },
] as const

export default function PlanDemo() {
  return (
    <div className="w-full max-w-md">
      <Plan
        title="Fix refund rounding"
        description="About two minutes left."
        items={STEPS}
        footer={
          <>
            <Button size="sm">Pause</Button>
            <Button size="sm">Show the log</Button>
          </>
        }
      />
    </div>
  )
}
