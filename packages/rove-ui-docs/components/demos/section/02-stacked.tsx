import { Section } from "@sma1lboy/rove-ui/section.tsx"

export default function SectionStacked() {
  return (
    <div className="w-full max-w-sm rounded-md border border-border bg-card pb-3">
      <Section title="Open sessions">
        <span>Refunds round to the cent</span>
      </Section>
      <Section title="Done today">
        <span className="text-muted-foreground">Move settings to their own page</span>
      </Section>
    </div>
  )
}
