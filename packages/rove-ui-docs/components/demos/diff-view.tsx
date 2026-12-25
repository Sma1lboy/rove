import { DiffView } from "@sma1lboy/rove-ui/ai/diff-view.tsx"

const BEFORE = `import { db } from "../db"
import { stripe } from "../stripe"
import type { Order } from "./types"

const REFUND_WINDOW_DAYS = 30

export async function refund(order: Order, amount: number) {
  if (order.status !== "paid") throw new Error("Only a paid order can be refunded")
  const age = Date.now() - order.paidAt.getTime()
  if (age > REFUND_WINDOW_DAYS * 86_400_000) throw new Error("The refund window has closed")

  const charge = await stripe.charges.retrieve(order.chargeId)
  const refunded = await stripe.refunds.create({
    charge: charge.id,
    amount: amount * 100,
  })

  await db.orders.update(order.id, { status: "refunded" })
  await db.audit.insert({ order: order.id, action: "refund", amount })
  return refunded
}
`

const AFTER = `import { db } from "../db"
import { stripe } from "../stripe"
import type { Order } from "./types"

const REFUND_WINDOW_DAYS = 30

export async function refund(order: Order, amount: number) {
  if (order.status !== "paid") throw new Error("Only a paid order can be refunded")
  const age = Date.now() - order.paidAt.getTime()
  if (age > REFUND_WINDOW_DAYS * 86_400_000) throw new Error("The refund window has closed")

  const charge = await stripe.charges.retrieve(order.chargeId)
  const left = charge.amount - charge.amount_refunded
  const cents = Math.round(amount * 100)
  if (cents > left) throw new Error("The refund is larger than what is left on the charge")
  const refunded = await stripe.refunds.create({
    charge: charge.id,
    amount: cents,
  })

  await db.orders.update(order.id, { status: cents === left ? "refunded" : "partly_refunded" })
  await db.audit.insert({ order: order.id, action: "refund", amount })
  return refunded
}
`

export default function DiffViewDemo() {
  return <DiffView className="w-full max-w-xl" filename="src/billing/refund.ts" before={BEFORE} after={AFTER} />
}
