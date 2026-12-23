import { logDaemonError, logDaemonInfo } from "../infra/crash-log.ts"

export class CheckpointQueue {
  private readonly tails = new Map<string, Promise<unknown>>()
  private readonly unsaved = new Map<string, ReadonlySet<string>>()

  run<T>(taskId: string, job: () => Promise<T>): Promise<T> {
    const result = (this.tails.get(taskId) ?? Promise.resolve()).then(job, job)
    const tail = result.catch(() => undefined)
    this.tails.set(taskId, tail)
    void tail.then(() => {
      if (this.tails.get(taskId) === tail) this.tails.delete(taskId)
    })
    return result
  }

  credited(ownerId: string, running: readonly string[] | undefined): readonly string[] | undefined {
    const before = this.unsaved.get(ownerId)
    return before && running && [...new Set([...before, ...running])]
  }

  crediting<T>(
    ownerId: string,
    running: readonly string[] | undefined,
    job: (by: readonly string[] | undefined) => Promise<T>,
  ): () => Promise<T> {
    return async () => {
      const by = this.credited(ownerId, running)
      if (by) this.unsaved.set(ownerId, new Set(by))
      else this.unsaved.delete(ownerId)
      const result = await job(by)
      this.unsaved.set(ownerId, new Set())
      return result
    }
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
