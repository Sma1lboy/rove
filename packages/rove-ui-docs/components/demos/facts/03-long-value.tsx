import { Fact, Facts } from "@sma1lboy/rove-ui/facts.tsx"

export default function FactsLongValue() {
  return (
    <div className="w-full max-w-sm rounded-panel border-hairline border-border/60 bg-panel p-4">
      <Facts>
        <Fact term="Worktree">
          <span className="font-mono">
            /Users/sam/code/rove/.worktrees/refunds-round-half-up-and-keep-the-customer-currency
          </span>
        </Fact>
        <Fact term="Last message">
          The tests pass now. I rounded half up and kept the customer's currency, then added a case for partial refunds.
        </Fact>
      </Facts>
    </div>
  )
}
