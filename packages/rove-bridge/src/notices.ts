export const STALE_NOTICE_MS = 10_000

export interface Notice {
  readonly title: string
  readonly body?: string
  readonly kind: string
  readonly taskId?: string
  readonly source?: string
  readonly at: number
  readonly push?: true
}

export class NoticeFeed {
  private readonly listeners = new Set<(notice: Notice) => void>()
  private lastAt = 0

  constructor(private readonly now: () => number = Date.now) {}

  push(notice: Notice | null | undefined): void {
    if (!notice || typeof notice.title !== "string" || typeof notice.at !== "number") return
    if (notice.at <= this.lastAt) return
    this.lastAt = notice.at
    if (this.now() - notice.at > STALE_NOTICE_MS) return
    const { title, body, kind, taskId, source, at, push } = notice
    const clean: Notice = {
      title,
      kind: typeof kind === "string" ? kind : "done",
      at,
      ...(body ? { body } : {}),
      ...(taskId ? { taskId } : {}),
      ...(source ? { source } : {}),
      ...(push === true ? { push } : {}),
    }
    for (const listener of this.listeners) listener(clean)
  }

  subscribe(listener: (notice: Notice) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
