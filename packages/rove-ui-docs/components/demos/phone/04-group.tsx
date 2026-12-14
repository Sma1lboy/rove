import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { PhoneGroup, PhoneListRow } from "@sma1lboy/rove-ui/phone.tsx"

export default function PhoneGroupExample() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-4">
      <PhoneGroup label="Branches">
        <PhoneListRow title="main" trailing={<Chip tone="success">merged</Chip>} onClick={() => {}} />
        <PhoneListRow title="feat/refund-rounding" trailing={<Chip tone="warning">behind 3</Chip>} onClick={() => {}} />
      </PhoneGroup>
      <PhoneGroup label="Inset" inset>
        <PhoneListRow title="A group on a card" subtitle="Uses the secondary colour" onClick={() => {}} />
      </PhoneGroup>
    </div>
  )
}
