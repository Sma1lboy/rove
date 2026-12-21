import { profileTick, renderProfileOn } from "@sma1lboy/rove-core/lib/node/process/render-profile.ts"
import { Profiler, type ReactNode } from "react"

function countCommit(id: string): void {
  profileTick(`commit.${id}`)
}

export function RenderProfiler(props: { id: string; children: ReactNode }): ReactNode {
  if (!renderProfileOn) return props.children
  return (
    <Profiler id={props.id} onRender={countCommit}>
      {props.children}
    </Profiler>
  )
}
