import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { GlassButton, NavButton } from "@sma1lboy/rove-ui/phone.tsx"

export default function PhoneGlassButtons() {
  return (
    <>
      <NavButton kind="back" label="Back" onClick={() => {}} />
      <NavButton kind="close" label="Close" onClick={() => {}} />
      <GlassButton label="Routines" onClick={() => {}}>
        <Icon name="clock" size="lg" />
      </GlassButton>
    </>
  )
}
