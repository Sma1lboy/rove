import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"

export default function IconsPullRequestMarks() {
  return (
    <span className="flex flex-col gap-2 text-body">
      <span className="inline-flex items-center gap-1.5">
        <Mark is="pr-open" className="text-success" /> Open
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Mark is="pr-merged" className="text-primary" /> Merged
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Mark is="pr-closed" className="text-destructive" /> Closed
      </span>
      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
        <Mark is="at" /> <Mark is="link" /> Mention and link
      </span>
    </span>
  )
}
