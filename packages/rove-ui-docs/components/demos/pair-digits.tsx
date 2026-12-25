import { PairDigits } from "@sma1lboy/rove-ui/pair-digits.tsx"

export default function PairDigitsDemo() {
  return (
    <div className="flex flex-col items-center gap-4 rounded-panel border-hairline border-border/60 bg-panel px-8 py-6">
      <PairDigits verify="482917" label="Pairing code" />
      <span className="text-meta text-muted-foreground">Check that your phone shows the same code</span>
    </div>
  )
}
