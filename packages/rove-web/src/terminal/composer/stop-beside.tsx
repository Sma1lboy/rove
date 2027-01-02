import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { chatTool } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { focusBoxAfterPress, keepBoxFocus } from "@sma1lboy/rove-ui/lib/focus-after-press.ts"
import { useEffect, useState } from "react"

export function StopBeside(props: { on: boolean; busy: boolean; label: string; animate: boolean; onStop: () => void }) {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (props.on) setHeld(false)
  }, [props.on])
  if (!props.on)
    return held ? <span aria-hidden className="size-8 flex-none" onPointerLeave={() => setHeld(false)} /> : null
  return (
    <Button
      variant="row"
      className={`${chatTool()} text-foreground! ${props.animate ? "motion-safe:animate-step-aside" : ""}`}
      title={props.label}
      aria-label={props.label}
      disabled={props.busy}
      onMouseDown={keepBoxFocus}
      onClick={(event) => {
        if ((event.nativeEvent as PointerEvent).pointerType === "mouse") setHeld(true)
        focusBoxAfterPress(event.currentTarget)
        props.onStop()
      }}
    >
      <Icon name="stop" size="md" />
    </Button>
  )
}
