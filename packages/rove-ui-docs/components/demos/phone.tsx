import { PhoneGroup, PhoneListRow } from "@sma1lboy/rove-ui/phone.tsx"

export default function PhoneDemo() {
  return (
    <div className="w-full max-w-sm">
      <PhoneGroup label="Sessions">
        <PhoneListRow title="Fix the login redirect" subtitle="fix/login-redirect" onClick={() => {}} />
        <PhoneListRow title="Rounding in refunds" subtitle="feat/refund-rounding" onClick={() => {}} />
      </PhoneGroup>
    </div>
  )
}
