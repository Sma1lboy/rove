import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"

export default function NavRowPlus() {
  return (
    <div className="w-56 rounded-md border border-border bg-card p-1.5">
      <NavRow icon="edit-box" plus onSelect={() => {}}>
        New session
      </NavRow>
    </div>
  )
}
