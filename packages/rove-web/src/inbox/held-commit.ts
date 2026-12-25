interface Clock {
  readonly set: (run: () => void, ms: number) => unknown
  readonly clear: (id: unknown) => void
}

const WALL: Clock = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
}

export interface HeldCommit<T> {
  readonly hold: (items: readonly T[]) => void
  readonly drop: () => readonly T[]
  readonly settle: () => void
  readonly holding: () => readonly T[]
}

export function heldCommit<T>(ms: number, commit: (items: readonly T[]) => void, clock: Clock = WALL): HeldCommit<T> {
  let batch: { readonly items: readonly T[]; readonly timer: unknown } | null = null
  const drop = (): readonly T[] => {
    const items = batch?.items ?? []
    if (batch) clock.clear(batch.timer)
    batch = null
    return items
  }
  const settle = (): void => {
    const due = drop()
    if (due.length > 0) commit(due)
  }
  return {
    hold: (items) => {
      settle()
      if (items.length > 0) batch = { items, timer: clock.set(settle, ms) }
    },
    drop,
    settle,
    holding: () => batch?.items ?? [],
  }
}
