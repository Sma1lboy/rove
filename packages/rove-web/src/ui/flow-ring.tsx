import { FLOW_BAND, FLOW_RING } from "./shell.ts"

export function FlowRing() {
  return (
    <span className={FLOW_RING} aria-hidden="true">
      <span className={FLOW_BAND} />
    </span>
  )
}
