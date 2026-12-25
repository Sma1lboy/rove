import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { GlassButton, PhoneBar } from "@sma1lboy/rove-ui/phone.tsx"

export default function PhoneBarExample() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-4">
      <PhoneBar back={{ label: "Back", onClick: () => {} }} title="fix/login-redirect" />
      <PhoneBar back={{ label: "Close", kind: "close", onClick: () => {} }} title="Settings" />
      <PhoneBar back={{ label: "Back", onClick: () => {} }} title="Rounding in refunds">
        <GlassButton label="More" onClick={() => {}}>
          <Icon name="more" size="lg" />
        </GlassButton>
      </PhoneBar>
    </div>
  )
}
