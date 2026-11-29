import type React from "react"
import ZoneHeader from "./ZoneHeader.tsx"

/** The zone header as the phone's list draws it: the same, with touch-sized controls. */
export default function PhoneZone(props: React.ComponentProps<typeof ZoneHeader>) {
  return <ZoneHeader {...props} phone />
}
