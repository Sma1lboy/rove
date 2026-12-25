import { DiffView } from "@sma1lboy/rove-ui/ai/diff-view.tsx"

const TEST = `import { expect, test } from "bun:test"
import { refund } from "./refund"
import { paidOrder } from "./fixtures"

test("a refund larger than the charge is refused", async () => {
  const order = await paidOrder({ total: 40 })
  expect(refund(order, 55)).rejects.toThrow("larger than what is left")
})

test("a part refund keeps the order open", async () => {
  const order = await paidOrder({ total: 40 })
  await refund(order, 15)
  expect(order.status).toBe("partly_refunded")
})
`

export default function DiffViewNewFile() {
  return <DiffView className="w-full max-w-xl" filename="src/billing/refund.test.ts" before="" after={TEST} />
}
