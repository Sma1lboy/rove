import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"

export default function ErrorLineInline() {
  return (
    <div className="flex w-full max-w-sm items-baseline justify-between gap-3 rounded-panel border-hairline border-border/60 bg-panel px-4 py-3">
      <span className="font-medium">fix/refund-rounding</span>
      <ErrorLine as="span">Push rejected</ErrorLine>
    </div>
  )
}
