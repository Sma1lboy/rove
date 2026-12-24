export type Later = (job: () => void) => void

export function inOwnTask(): Later {
  const waiting: (() => void)[] = []
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = () => {
    for (const job of waiting.splice(0)) {
      try {
        job()
      } catch (error) {
        reportError(error)
      }
    }
  }
  return (job) => {
    if (waiting.push(job) === 1) port2.postMessage(0)
  }
}
