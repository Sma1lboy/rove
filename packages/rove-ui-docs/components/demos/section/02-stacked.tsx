import { Section } from "@sma1lboy/rove-ui/section.tsx"

export default function SectionStacked() {
  return (
    <div className="w-full max-w-sm rounded-panel border-hairline border-border/60 bg-panel pb-3">
      <Section title="Open sessions">
        <span className="py-1 font-medium">Refunds round to the cent</span>
      </Section>
      <Section title="Done today">
        <span className="py-1 text-muted-foreground">Move settings to their own page</span>
      </Section>
    </div>
  )
}
