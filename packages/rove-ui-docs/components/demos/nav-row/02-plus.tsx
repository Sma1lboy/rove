import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"

export default function NavRowPlus() {
  return (
    <div className="flex w-56 flex-col gap-0.5 rounded-panel border border-border/60 bg-panel p-edge-2">
      <NavRow icon="edit-box" plus onSelect={() => {}}>
        New session
      </NavRow>
    </div>
  )
}
