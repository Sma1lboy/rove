import { Stale } from "@sma1lboy/rove-ui/stale.tsx"

export default function StaleDemo() {
  return (
    <div className="w-full max-w-xs rounded-panel border-hairline border-border/60 bg-panel px-4 py-3">
      <Stale stale>
        <p className="m-0 py-1 font-medium">Nightly dependency audit</p>
        <p className="m-0 py-1 font-medium">Docs link check</p>
      </Stale>
    </div>
  )
}
