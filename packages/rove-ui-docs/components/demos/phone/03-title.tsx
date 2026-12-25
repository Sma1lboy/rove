import { PhoneGroup, PhoneListRow, PhoneTitle } from "@sma1lboy/rove-ui/phone.tsx"

export default function PhoneTitleExample() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-4">
      <PhoneTitle>Routines</PhoneTitle>
      <PhoneGroup>
        <PhoneListRow title="Morning pull request check" subtitle="Every day at 9:00" onClick={() => {}} />
        <PhoneListRow title="Weekly release notes" subtitle="Fridays at 16:00" onClick={() => {}} />
      </PhoneGroup>
    </div>
  )
}
