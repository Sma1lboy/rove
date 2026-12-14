import { Fact, Facts } from "@sma1lboy/rove-ui/facts.tsx"

export default function FactsDemo() {
  return (
    <Facts>
      <Fact term="Engine">Claude</Fact>
      <Fact term="Version">2.4.1</Fact>
      <Fact term="Path">
        <span className="font-mono">/opt/homebrew/bin/claude</span>
      </Fact>
      <Fact term="Sign-in" warn>
        Expires in 2 days
      </Fact>
    </Facts>
  )
}
