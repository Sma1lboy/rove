import { PhoneFact, PhoneGroup } from "@sma1lboy/rove-ui/phone.tsx"

export default function PhoneFacts() {
  return (
    <div className="w-full max-w-sm">
      <PhoneGroup label="Worktree">
        <PhoneFact label="Branch">feat/refund-rounding</PhoneFact>
        <PhoneFact label="Engine">claude</PhoneFact>
        <PhoneFact label="Changes">4 files, 62 lines added and 9 removed</PhoneFact>
      </PhoneGroup>
    </div>
  )
}
