import { DiffView } from "@sma1lboy/rove-ui/ai/diff-view.tsx"

const BEFORE = `export function formatMoney(cents: number) {
  const dollars = cents / 100
  return "$" + dollars.toFixed(2)
}
`

const AFTER = `export function formatMoney(cents: number, currency = "USD") {
  const amount = cents / 100
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount)
}
`

export default function DiffViewSplit() {
  return (
    <DiffView
      className="w-full max-w-3xl"
      filename="src/billing/format-money.ts"
      before={BEFORE}
      after={AFTER}
      defaultMode="split"
    />
  )
}
