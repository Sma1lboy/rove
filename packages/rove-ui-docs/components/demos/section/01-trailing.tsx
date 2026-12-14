import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { Section } from "@sma1lboy/rove-ui/section.tsx"

export default function SectionTrailing() {
  return (
    <div className="w-full max-w-sm">
      <Section title="Open sessions" trailing={<Chip>2</Chip>}>
        <span>Refunds round to the cent</span>
        <span>Search box in the session list</span>
      </Section>
    </div>
  )
}
