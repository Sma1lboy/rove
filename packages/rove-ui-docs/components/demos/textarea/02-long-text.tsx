import { TextArea } from "@sma1lboy/rove-ui/forms/textarea.tsx"
import { useState } from "react"

const NOTES = `退款金额在写入账本之前先四舍五入到分，半分的情况单独加一条测试。
Refunds are rounded to the cent before they reach the ledger.
https://github.com/acme/billing/pull/4821/files#diff-9f1c0a5b7e3d4c2a8b6f
The box stops growing at six lines and scrolls from there.
One more line.
And another.
This one is past the limit.`

export default function TextAreaLongText() {
  const [value, setValue] = useState(NOTES)
  return (
    <div className="w-full max-w-sm">
      <TextArea label="Notes for the reviewer" value={value} onChange={setValue} maxRows={6} />
    </div>
  )
}
