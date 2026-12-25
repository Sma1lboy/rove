import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { Section } from "@sma1lboy/rove-ui/section.tsx"

export default function SectionTrailing() {
  return (
    <div className="w-full max-w-sm rounded-panel border-hairline border-border/60 bg-panel pb-3">
      <Section title="Open sessions" trailing={<Chip>2</Chip>}>
        <span className="py-1 font-medium">Refunds round to the cent</span>
        <span className="py-1 font-medium">Search box in the session list</span>
      </Section>
    </div>
  )
}
