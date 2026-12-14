import { Fact, Facts } from "@sma1lboy/rove-ui/facts.tsx"

export default function FactsWarn() {
  return (
    <Facts>
      <Fact term="Engine">Claude</Fact>
      <Fact term="Sign-in" warn>
        Expires in 2 days
      </Fact>
    </Facts>
  )
}
