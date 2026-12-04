import { useEffect, useRef, useState } from "react"

const GIVE_UP_MS = 3000

export function useDropSettle<T>(source: T, release: () => void) {
  const latest = useRef(source)
  latest.current = source
  const done = useRef(release)
  done.current = release
  const [held, setHeld] = useState<{ readonly source: T } | null>(null)
  useEffect(() => {
    if (!held) return
    const finish = () => {
      setHeld(null)
      done.current()
    }
    if (source !== held.source) return finish()
    const timer = window.setTimeout(finish, GIVE_UP_MS)
    return () => window.clearTimeout(timer)
  }, [source, held])
  return {
    settling: held !== null,
    settle: (saved: Promise<unknown>): void => {
      const dropped = latest.current
      void saved.then(
        () => (latest.current === dropped ? setHeld({ source: dropped }) : done.current()),
        () => done.current(),
      )
    },
  }
}
