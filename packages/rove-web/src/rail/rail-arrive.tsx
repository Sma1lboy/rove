import type { ReactNode } from "react"
import { botGone, freshBots } from "../bots/bots.ts"
import type { AppModel } from "../model.ts"
import { useSelector } from "../store.ts"
import { Arrive } from "../ui/motion.tsx"

export function BotArrival({ model, taskId, children }: { model: AppModel; taskId: string; children: ReactNode }) {
  const fresh = useSelector(freshBots, (ids) => ids.has(taskId))
  return (
    <Arrive fresh={fresh} leave={() => botGone(model, taskId)}>
      {children}
    </Arrive>
  )
}
