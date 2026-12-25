import { Reasoning } from "@sma1lboy/rove-ui/ai/reasoning.tsx"

export default function ReasoningDemo() {
  return (
    <div className="w-full max-w-xl">
      <Reasoning seconds={12} defaultOpen>
        <p>The refund is split by share and every part is rounded down, so the parts can come up short.</p>
        <p>Rounding to nearest would overpay in other cases. Giving the remainder to the last line is exact.</p>
      </Reasoning>
    </div>
  )
}
