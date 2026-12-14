import { GlassButton, NavButton } from "@sma1lboy/rove-ui/phone.tsx"
import { IconClock } from "@tabler/icons-react"

export default function PhoneGlassButtons() {
  return (
    <>
      <NavButton kind="back" label="Back" onClick={() => {}} />
      <NavButton kind="close" label="Close" onClick={() => {}} />
      <GlassButton label="Routines" onClick={() => {}}>
        <IconClock className="size-5.5" aria-hidden="true" />
      </GlassButton>
    </>
  )
}
