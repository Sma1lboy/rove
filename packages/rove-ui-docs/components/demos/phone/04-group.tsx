import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { PhoneGroup, PhoneListRow } from "@sma1lboy/rove-ui/phone.tsx"

export default function PhoneGroupExample() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-6">
      <PhoneGroup label="Branches">
        <PhoneListRow title="main" trailing={<Chip tone="success">merged</Chip>} onClick={() => {}} />
        <PhoneListRow title="feat/refund-rounding" trailing={<Chip tone="warning">behind 3</Chip>} onClick={() => {}} />
      </PhoneGroup>
      <div className="rounded-panel border-hairline border-border/60 bg-panel px-1 pt-3 pb-1">
        <PhoneGroup label="On a card" inset>
          <PhoneListRow title="An inset group" subtitle="For a group that already sits on a card" onClick={() => {}} />
        </PhoneGroup>
      </div>
    </div>
  )
}
