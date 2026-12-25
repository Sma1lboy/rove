import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"
import { StatusDots } from "@sma1lboy/rove-ui/status-dots.tsx"
import { useState } from "react"

export default function NavRowMark() {
  const [at, setAt] = useState("login")
  return (
    <nav className="flex w-56 flex-col gap-0.5 rounded-panel border border-border/60 bg-panel p-2.5">
      <NavRow
        mark={<StatusDots look="working" since={Date.now()} />}
        active={at === "login"}
        onSelect={() => setAt("login")}
      >
        Fix the login redirect
      </NavRow>
      <NavRow mark={<StatusDots look="done" />} active={at === "refunds"} onSelect={() => setAt("refunds")}>
        Rounding in refunds
      </NavRow>
    </nav>
  )
}
