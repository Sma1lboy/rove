import { Dots } from "@sma1lboy/rove-ui/dots.tsx"

export default function DotsColour() {
  return (
    <>
      <span className="inline-flex items-center gap-2.5 text-meta font-medium text-foreground">
        Pushing <Dots />
      </span>
      <span className="inline-flex items-center gap-2.5 text-meta font-medium text-muted-foreground">
        Waiting for checks <Dots />
      </span>
      <span className="inline-flex items-center gap-2.5 text-meta font-medium text-primary">
        Merging <Dots />
      </span>
    </>
  )
}
