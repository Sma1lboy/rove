import { logDaemonError, logDaemonInfo } from "../infra/crash-log.ts"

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
    this.run(taskId, job).catch((err: unknown) => {
      if ((err as { code?: unknown }).code !== "CHECKPOINT_REFUSED") return logDaemonError("checkpoint", err)
      logDaemonInfo("checkpoint", `skipped for task ${taskId}: ${(err as Error).message}`)
    })
  }

  async drain(): Promise<void> {
    await Promise.allSettled([...this.tails.values()])
  }
}
