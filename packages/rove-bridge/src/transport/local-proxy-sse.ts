const KEEPALIVE = new TextEncoder().encode(": keepalive\n")
const NEWLINE = 10

export function sseStream(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  keepaliveMs: number,
): ReadableStream<Uint8Array> {
  const reader = body.getReader()
  let timer: ReturnType<typeof setInterval> | null = null
  let done = false
  let lineOver = true
  const stop = () => {
    if (done) return
    done = true
    if (timer) {
      clearInterval(timer)
      timer = null
    }
  }
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const onAbort = () => {
        stop()
        void reader.cancel().catch(() => undefined)
        try {
          controller.close()
        } catch {}
      }
      signal.addEventListener("abort", onAbort, { once: true })
      timer = setInterval(() => {
        if (done || !lineOver) return
        try {
          controller.enqueue(KEEPALIVE)
        } catch {
          stop()
        }
      }, keepaliveMs)
      void (async () => {
        try {
          while (!done) {
            const chunk = await reader.read()
            if (chunk.done) break
            if (done) break
            lineOver = (chunk.value.at(-1) ?? NEWLINE) === NEWLINE
            controller.enqueue(chunk.value)
          }
        } catch {
        } finally {
          signal.removeEventListener("abort", onAbort)
          stop()
          try {
            controller.close()
          } catch {}
        }
      })()
    },
    cancel() {
      stop()
      return reader.cancel()
    },
  })
}
