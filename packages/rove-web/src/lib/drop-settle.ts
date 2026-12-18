import { useEffect, useRef, useState } from "react"

const GIVE_UP_MS = 3000

export function useDropSettle<T>(source: T, release: () => void) {
  const latest = useRef(source)
  latest.current = source
  const done = useRef(release)
  done.current = release
  const [held, setHeld] = useState<{ readonly source: T; readonly saved: boolean } | null>(null)
  const current = useRef<typeof held>(null)
  useEffect(() => {
    if (!held) return
    const finish = () => {
      current.current = null
      setHeld(null)
      done.current()
    }
    if (held.saved && source !== held.source) return finish()
    const timer = window.setTimeout(finish, GIVE_UP_MS)
    return () => window.clearTimeout(timer)
  }, [source, held])
  return {
    settling: held !== null,
    settle: (saved: Promise<unknown>): void => {
      const hold = { source: latest.current, saved: false }
      current.current = hold
      setHeld(hold)
      const failed = () => {
        if (current.current !== hold) return
        current.current = null
        setHeld(null)
        done.current()
      }
      const kept = () => {
        if (current.current !== hold) return
        current.current = { ...hold, saved: true }
        setHeld(current.current)
      }
      void saved.then((ok) => (ok === false ? failed() : kept()), failed)
    },
  }
}
