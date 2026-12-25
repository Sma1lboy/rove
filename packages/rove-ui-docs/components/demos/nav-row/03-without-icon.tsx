import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"

export default function NavRowWithoutIcon() {
  return (
    <div className="flex w-56 flex-col gap-0.5 rounded-panel border border-border/60 bg-panel p-edge-2">
      <NavRow onSelect={() => {}}>Inbox</NavRow>
      <NavRow active onSelect={() => {}}>
        Archive
      </NavRow>
    </div>
  )
}
