import { Fact, Facts } from "@sma1lboy/rove-ui/facts.tsx"

export default function FactsDemo() {
  return (
    <div className="w-full max-w-sm rounded-panel border-hairline border-border/60 bg-panel p-4">
      <Facts>
        <Fact term="Engine">Claude</Fact>
        <Fact term="Version">2.4.1</Fact>
      </Facts>
    </div>
  )
}
