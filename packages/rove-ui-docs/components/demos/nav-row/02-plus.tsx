import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"
import { IconMessagePlus } from "@tabler/icons-react"

export default function NavRowPlus() {
  return (
    <div className="w-56 rounded-md border border-border bg-card p-1.5">
      <NavRow icon={IconMessagePlus} plus onSelect={() => {}}>
        New session
      </NavRow>
    </div>
  )
}
