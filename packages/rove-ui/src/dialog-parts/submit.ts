import { useRef, useState } from "react"

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export function useSubmit(onClose: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)
  const submit = async (action: () => Promise<void>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await action()
      onClose()
    } catch (err) {
      setError(errorText(err))
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return { busy, error, setError, submit }
}
