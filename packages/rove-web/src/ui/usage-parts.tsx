import type { ReactNode } from "react"
import { USG_LEADER, USG_LINE, USG_NAME, USG_RULE } from "./usage.ts"

export const UsageRule = () => <div className={USG_RULE} />

export function UsageLine({ name, title, value }: { name: ReactNode; title?: string; value: ReactNode }) {
  return (
    <span className={USG_LINE}>
      <span className={USG_NAME} title={title}>
        {name}
      </span>
      <span className={USG_LEADER} />
      <span>{value}</span>
    </span>
  )
}
