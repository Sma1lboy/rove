import { logDaemonError } from "./crash-log.ts"

export class CheckpointQueue {
  private readonly tails = new Map<string, Promise<unknown>>()

  run<T>(taskId: string, job: () => Promise<T>): Promise<T> {
    const result = (this.tails.get(taskId) ?? Promise.resolve()).then(job, job)
    const tail = result.catch(() => undefined)
    this.tails.set(taskId, tail)
    void tail.then(() => {
      if (this.tails.get(taskId) === tail) this.tails.delete(taskId)
    })
    return result
  }

  schedule(taskId: string, job: () => Promise<unknown>): void {
    this.run(taskId, job).catch((err) => logDaemonError("checkpoint", err))
  }

  async drain(): Promise<void> {
    await Promise.allSettled([...this.tails.values()])
  }
}
