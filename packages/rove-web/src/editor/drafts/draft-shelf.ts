const NAME = "rove.web.longDrafts"
const HEADS = "heads"
const PARTS = "parts"
const MARKS = "marks"
const PART_CHARS = 1024 * 1024

export interface ShelfDraft {
  readonly head: string
  readonly text: string
  readonly sent?: string
}

export interface ShelfMark {
  readonly seen: number
  readonly done?: number
}

export interface ShelfList {
  readonly drafts: readonly (readonly [slot: string, at: number])[]
  readonly marks: ReadonlyMap<string, ShelfMark>
}

export interface Putting {
  readonly stored: Promise<void>
  abort(): void
}

export interface DraftShelf {
  list(): Promise<ShelfList>
  get(slot: string, at: number): Promise<ShelfDraft | undefined>
  put(slot: string, at: number, draft: ShelfDraft, keepFrom: number, atOnce: boolean): Putting
  drop(slot: string, at?: number): Promise<void>
  mark(slot: string, mark: ShelfMark): Promise<void>
  onLost(run: () => void): void
}

interface Head {
  readonly head: string
  readonly chars: number
  readonly sent?: { readonly id: number; readonly chars: number }
}

const sentSlot = (slot: string) => `sent ${slot}`
const under = (...key: (string | number)[]) => IDBKeyRange.bound(key, [...key, []])
const before = (slot: string, at: number) => IDBKeyRange.bound([slot], [slot, at], false, true)

const answer = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((done, fail) => {
    request.onsuccess = () => done(request.result)
    request.onerror = () => fail(request.error)
  })

const finished = (tx: IDBTransaction): Promise<void> =>
  new Promise((done, fail) => {
    tx.oncomplete = () => done()
    tx.onabort = () => fail(tx.error ?? new Error("the write was stopped"))
  })

export function draftShelf(factory: IDBFactory): DraftShelf {
  let open: IDBDatabase | null = null
  let opening: Promise<IDBDatabase> | null = null
  let lost = () => {}
  const lastSent = new Map<string, { readonly id: number; readonly text: string }>()

  const database = (): Promise<IDBDatabase> => {
    opening ??= new Promise<IDBDatabase>((done, fail) => {
      const request = factory.open(NAME, 1)
      request.onupgradeneeded = () => {
        for (const store of [HEADS, PARTS, MARKS]) request.result.createObjectStore(store)
      }
      request.onerror = () => fail(request.error)
      request.onsuccess = () => {
        const db = request.result
        const closed = () => {
          open = null
          opening = null
        }
        db.onclose = () => {
          closed()
          lastSent.clear()
          lost()
        }
        db.onversionchange = () => {
          db.close()
          closed()
        }
        open = db
        done(db)
      }
    }).catch((err) => {
      opening = null
      throw err
    })
    return opening
  }

  const change = async (run: (tx: IDBTransaction) => void): Promise<void> => {
    const tx = (await database()).transaction([HEADS, PARTS, MARKS], "readwrite")
    run(tx)
    await finished(tx)
  }

  const joined = async (tx: IDBTransaction, slot: string, id: number, chars: number): Promise<string | undefined> => {
    const parts = await answer<unknown[]>(tx.objectStore(PARTS).getAll(under(slot, id)))
    const text = parts.join("")
    return parts.every((part) => typeof part === "string") && text.length === chars ? text : undefined
  }

  const write = (
    db: IDBDatabase,
    [slot, at]: readonly [string, number],
    { head, text, sent }: ShelfDraft,
    keepFrom: number,
    atOnce: boolean,
  ): IDBTransaction => {
    const tx = db.transaction([HEADS, PARTS, MARKS], "readwrite")
    const parts = tx.objectStore(PARTS)
    const store = (key: readonly [string, number], whole: string, then: () => void) => {
      let from = 0
      const next = () => {
        do {
          const request = parts.put(whole.slice(from, from + PART_CHARS), [...key, from])
          from += PART_CHARS
          if (from < whole.length && !atOnce) request.onsuccess = next
        } while (atOnce && from < whole.length)
        if (from >= whole.length) then()
      }
      next()
    }
    const known = lastSent.get(slot)
    const id = sent === undefined ? undefined : known?.text === sent ? known.id : at
    const finish = () => {
      const kept: Head = {
        head,
        chars: text.length,
        ...(id === undefined || sent === undefined ? {} : { sent: { id, chars: sent.length } }),
      }
      tx.objectStore(HEADS).put(kept, [slot, at])
      tx.objectStore(HEADS).delete(before(slot, keepFrom))
      parts.delete(before(slot, keepFrom))
      if (id !== undefined) parts.delete(before(sentSlot(slot), Math.min(id, known?.id ?? id)))
      tx.objectStore(MARKS).put({ seen: Date.now() } satisfies ShelfMark, slot)
      tx.commit?.()
    }
    const body = () => store([slot, at], text, finish)
    if (sent !== undefined && id === at) store([sentSlot(slot), id], sent, body)
    else body()
    tx.addEventListener("complete", () => {
      if (id !== undefined && sent !== undefined) lastSent.set(slot, { id, text: sent })
    })
    return tx
  }

  return {
    async list() {
      const tx = (await database()).transaction([HEADS, MARKS])
      const marks = tx.objectStore(MARKS)
      const [drafts, slots, kept] = await Promise.all([
        answer(tx.objectStore(HEADS).getAllKeys()),
        answer(marks.getAllKeys()),
        answer<ShelfMark[]>(marks.getAll()),
      ])
      return {
        drafts: drafts as unknown as readonly [string, number][],
        marks: new Map(slots.map((slot, i) => [slot as string, kept[i] as ShelfMark])),
      }
    },
    async get(slot, at) {
      const tx = (await database()).transaction([HEADS, PARTS])
      const head = await answer<Head | undefined>(tx.objectStore(HEADS).get([slot, at]))
      if (typeof head?.head !== "string") return undefined
      const [text, sent] = await Promise.all([
        joined(tx, slot, at, head.chars),
        head.sent && joined(tx, sentSlot(slot), head.sent.id, head.sent.chars),
      ])
      return text === undefined ? undefined : { head: head.head, text, ...(sent === undefined ? {} : { sent }) }
    },
    put(slot, at, draft, keepFrom, atOnce) {
      let stopped = false
      let tx: IDBTransaction | undefined
      const start = (db: IDBDatabase) => {
        if (stopped) throw new Error("the write was stopped")
        tx = write(db, [slot, at], draft, keepFrom, atOnce)
        return finished(tx)
      }
      const now = async () => start(open ?? (await database()))
      return {
        stored: now(),
        abort() {
          stopped = true
          try {
            tx?.abort()
          } catch {}
        },
      }
    },
    drop: (slot, at) =>
      change((tx) => {
        const range = at === undefined ? under(slot) : under(slot, at)
        tx.objectStore(PARTS).delete(range)
        if (at !== undefined) return void tx.objectStore(HEADS).delete([slot, at])
        lastSent.delete(slot)
        tx.objectStore(HEADS).delete(range)
        tx.objectStore(PARTS).delete(under(sentSlot(slot)))
        tx.objectStore(MARKS).delete(slot)
      }),
    mark: (slot, mark) => change((tx) => void tx.objectStore(MARKS).put(mark, slot)),
    onLost(run) {
      lost = run
    },
  }
}
