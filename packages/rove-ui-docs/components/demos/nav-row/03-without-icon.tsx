import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"

export default function NavRowWithoutIcon() {
  return (
    <div className="flex w-56 flex-col gap-0.5 rounded-md border border-border bg-card p-1.5">
      <NavRow onSelect={() => {}}>Inbox</NavRow>
      <NavRow active onSelect={() => {}}>
        Archive
      </NavRow>
    </div>
  )
}
