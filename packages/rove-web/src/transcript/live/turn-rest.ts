import { useEffect, useState } from "react"

const LAST_WORDS_MS = 2_000

export function useTurnRests(live: boolean): boolean {
  const [rests, setRests] = useState(!live)
  useEffect(() => {
    if (live) return setRests(false)
    const timer = setTimeout(setRests, LAST_WORDS_MS, true)
    return () => clearTimeout(timer)
  }, [live])
  return rests && !live
}
