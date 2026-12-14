import { StatusDots } from "@sma1lboy/rove-ui/status-dots.tsx"

export default function StatusDotsSettled() {
  return (
    <>
      <StatusDots look="paused" />
      <StatusDots look="error" />
      <StatusDots look="done" />
      <StatusDots look="idle" />
    </>
  )
}
