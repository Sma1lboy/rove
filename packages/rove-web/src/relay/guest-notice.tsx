import type { ReactNode } from "react"
import { RoveWordmark } from "../ui/brand/rove-mark.tsx"
import { KICKER } from "../ui/controls/text.ts"
import { CONNECT, CONNECT_CARD } from "../ui/shell/shell.ts"

export const GUEST_NAME_KEY = "rove.guest.name"

export function GuestNotice({ title, body, children }: { title: string; body?: string; children?: ReactNode }) {
  return (
    <div className={CONNECT}>
      <div className={CONNECT_CARD}>
        <RoveWordmark size={32} data-wordmark />
        <h1 className={`${KICKER} text-muted-foreground`}>{title}</h1>
        {body && <p className="text-muted-foreground">{body}</p>}
        {children}
      </div>
    </div>
  )
}
