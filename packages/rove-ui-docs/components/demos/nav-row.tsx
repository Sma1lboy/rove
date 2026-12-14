import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"
import { IconColumns3 } from "@tabler/icons-react"

export default function NavRowDemo() {
  return (
    <div className="w-56">
      <NavRow icon={IconColumns3} onSelect={() => {}}>
        Kanban
      </NavRow>
    </div>
  )
}
