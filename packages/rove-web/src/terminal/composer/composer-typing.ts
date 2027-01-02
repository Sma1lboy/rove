import { GROW_MS } from "@sma1lboy/rove-ui/grow.ts"
import { useEffect, useRef, useState } from "react"

export function useComposerTyping() {
  const [typing, setTyping] = useState(false)
  const [sends, setSends] = useState(0)
  const atKeys = useRef(false)
  useEffect(() => {
    if (sends === 0) return
    const timer = window.setTimeout(() => !atKeys.current && setTyping(false), GROW_MS)
    return () => window.clearTimeout(timer)
  }, [sends])
  return {
    typing,
    setTyping,
    typingEndsAfterSend: () => setSends((count) => count + 1),
    takesKeys: () => {
      atKeys.current = true
      setTyping(true)
    },
    leavesKeys: () => {
      atKeys.current = false
    },
  }
}
