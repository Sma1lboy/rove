import { useLayoutEffect, useRef } from "react"

export function useSessionAction(source: string | null) {
  const pending = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    const sessionLeft = source
    return () => {
      if (sessionLeft !== null) pending.current?.abort(sessionLeft)
    }
  }, [source])
  return () => {
    pending.current?.abort()
    pending.current = new AbortController()
    return pending.current.signal
  }
}
