import { DiffView } from "@sma1lboy/rove-ui/ai/diff-view.tsx"

const PATCH = `diff --git a/src/billing/types.ts b/src/billing/types.ts
index 4c1e9a2..b83f0d7 100644
--- a/src/billing/types.ts
+++ b/src/billing/types.ts
@@ -8,7 +8,7 @@ export interface Order {
   id: string
   chargeId: string
   paidAt: Date
-  status: "pending" | "paid" | "refunded"
+  status: "pending" | "paid" | "partly_refunded" | "refunded"
   total: number
 }
 
@@ -31,3 +31,8 @@ export interface AuditEntry {
   action: "charge" | "refund"
   amount: number
 }
+
+export interface RefundResult {
+  id: string
+  left: number
+}
`

export default function DiffViewFromAPatch() {
  return <DiffView className="w-full max-w-xl" patch={PATCH} />
}
