import { PhoneFact, PhoneGroup } from "@sma1lboy/rove-ui/phone.tsx"

export default function PhoneFacts() {
  return (
    <div className="w-full max-w-sm">
      <PhoneGroup label="Worktree">
        <PhoneFact label="Branch">feat/refund-rounding</PhoneFact>
        <PhoneFact label="Engine">Claude</PhoneFact>
        <PhoneFact label="Changes" onClick={() => {}}>
          4 files
        </PhoneFact>
      </PhoneGroup>
    </div>
  )
}
