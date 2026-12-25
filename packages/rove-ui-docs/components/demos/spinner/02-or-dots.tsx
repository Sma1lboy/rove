import { Spinner } from "@sma1lboy/rove-ui/display/spinner.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"

export default function SpinnerOrDotsDemo() {
  return (
    <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-5 gap-y-3 text-meta">
      <dt className="text-subtle-foreground">Spinner</dt>
      <dd className="m-0 flex items-center gap-2 text-muted-foreground">
        <Spinner size="sm" />
        the app is working: a save, a fetch, a push
      </dd>
      <dt className="text-subtle-foreground">Dots</dt>
      <dd className="m-0 flex items-center gap-2 text-muted-foreground">
        <Dots />
        an agent is thinking, in a line of text
      </dd>
    </dl>
  )
}
