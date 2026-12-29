import { useCallback, useEffect, useRef, useState } from "react"

export type Send<T> = (next: T) => unknown
const CATCH_UP_MS = 2000

export function useHeld<T>(value: T, send?: Send<T>): [shown: T, set: (next: T) => void] {
  const [want, setWant] = useState<{ readonly v: T }>()
  const wanted = useRef<{ readonly v: T }>(undefined)
  const flying = useRef(false)
  const late = useRef<ReturnType<typeof setTimeout>>(undefined)
  const latest = useRef(send)
  latest.current = send
  const real = useRef(value)
  real.current = value
  const release = useCallback(() => {
    clearTimeout(late.current)
    wanted.current = undefined
    setWant(undefined)
  }, [])
  useEffect(() => {
    if (!flying.current && wanted.current && Object.is(wanted.current.v, value)) release()
  }, [value, release])
  useEffect(() => () => clearTimeout(late.current), [])
  const follow = async (first: T, reply: unknown) => {
    flying.current = true
    let sent = first
    try {
      await reply
      while (wanted.current && !Object.is(wanted.current.v, sent)) {
        sent = wanted.current.v
        await latest.current?.(sent)
      }
      flying.current = false
      if (Object.is(real.current, sent)) release()
      else late.current = setTimeout(release, CATCH_UP_MS)
    } catch {
      flying.current = false
      release()
    }
  }
  const set = (next: T) => {
    clearTimeout(late.current)
    if (!flying.current) {
      const reply = latest.current?.(next)
      if (!(reply instanceof Promise)) return
      void follow(next, reply)
    }
    wanted.current = { v: next }
    setWant(wanted.current)
  }
  return [want ? want.v : value, set]
}
