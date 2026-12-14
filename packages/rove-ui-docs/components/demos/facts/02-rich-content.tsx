import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { Fact, Facts } from "@sma1lboy/rove-ui/facts.tsx"

export default function FactsRichContent() {
  return (
    <Facts>
      <Fact term="Path">
        <span className="font-mono">/opt/homebrew/bin/claude</span>
      </Fact>
      <Fact term="Branch">
        <span className="font-mono">fix/refund-rounding</span>
        <Chip tone="warning">behind 3</Chip>
      </Fact>
      <Fact term="Status">
        <Chip tone="success">merged</Chip>
      </Fact>
    </Facts>
  )
}
