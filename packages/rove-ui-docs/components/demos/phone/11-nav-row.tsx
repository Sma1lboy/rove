import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { PhoneGroup, PhoneNavRow } from "@sma1lboy/rove-ui/phone.tsx"

export default function PhoneNavRowExample() {
  return (
    <div className="w-full max-w-sm">
      <PhoneGroup>
        <PhoneNavRow icon={<Icon name="inbox" size="md" />} label="Inbox" note="3" onClick={() => {}} />
        <PhoneNavRow icon={<Icon name="clock" size="md" />} label="Routines" onClick={() => {}} />
        <PhoneNavRow icon={<Icon name="settings" size="md" />} label="Settings" onClick={() => {}} />
      </PhoneGroup>
    </div>
  )
}
