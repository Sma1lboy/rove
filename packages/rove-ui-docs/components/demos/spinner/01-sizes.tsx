import { Spinner } from "@sma1lboy/rove-ui/display/spinner.tsx"

const SIZES = ["xs", "sm", "md", "lg", "xl"] as const

export default function SpinnerSizesDemo() {
  return (
    <div className="flex items-center gap-5 text-primary">
      {SIZES.map((size) => (
        <Spinner key={size} size={size} />
      ))}
    </div>
  )
}
