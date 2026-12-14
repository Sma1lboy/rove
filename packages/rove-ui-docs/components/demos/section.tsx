import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { Section } from "@sma1lboy/rove-ui/section.tsx"

export default function SectionDemo() {
  return (
    <div className="w-full max-w-sm rounded-md border border-border bg-card pb-3">
      <Section title="Open sessions" trailing={<Chip>2</Chip>}>
        <span>Refunds round to the cent</span>
        <span>Search box in the session list</span>
      </Section>
      <Section title="Done today">
        <span className="text-muted-foreground">Move settings to their own page</span>
      </Section>
    </div>
  )
}
