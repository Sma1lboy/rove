import { useEffect, useRef, useState } from "react"
import type { DataAsk } from "./work.ts"
import { dataWorker } from "./work.ts"

export interface DataWork {
  ask<T>(ask: DataAsk): Promise<T>
  close(): void
}

interface Waiting {
  readonly ask: DataAsk
  readonly done: (reply: never) => void
  readonly fail: (err: Error) => void
}

type Reply = { readonly id: number; readonly reply?: unknown; readonly failed?: string }

export function openWork(): DataWork {
  const waiting = new Map<number, Waiting>()
  let lastId = 0
  let here: ((ask: DataAsk) => unknown) | null = null
  let worker: Worker | null = null
  const settle = ({ id, reply, failed }: Reply) => {
    const asked = waiting.get(id)
    waiting.delete(id)
    if (failed !== undefined) asked?.fail(new Error(failed))
    else asked?.done(reply as never)
  }
  const runHere = (id: number, ask: DataAsk) => {
    here ??= dataWorker()
    try {
      settle({ id, reply: here(ask) })
    } catch (err) {
      settle({ id, failed: err instanceof Error ? err.message : String(err) })
    }
  }
  const stayHere = () => {
    worker?.terminate()
    worker = null
    for (const [id, { ask }] of [...waiting]) runHere(id, ask)
  }
  try {
    worker = new Worker(new URL("./data.worker.ts", import.meta.url), { type: "module" })
    worker.onmessage = (event: MessageEvent<Reply>) => settle(event.data)
    worker.onerror = stayHere
  } catch {
    worker = null
  }
  return {
    ask<T>(ask: DataAsk) {
      const id = ++lastId
      return new Promise<T>((done, fail) => {
        waiting.set(id, { ask, done, fail })
        if (worker) worker.postMessage({ id, ask })
        else runHere(id, ask)
      })
    },
    close() {
      worker?.terminate()
      waiting.clear()
    },
  }
}

export function useDataWork(): DataWork | null {
  const [work, setWork] = useState<DataWork | null>(null)
  useEffect(() => {
    const opened = openWork()
    setWork(opened)
    return () => opened.close()
  }, [])
  return work
}

export interface Worked<T> {
  readonly value: T | undefined
  readonly key: string | null
  readonly pending: boolean
  readonly error: string | null
}

export function useWorked<T>(work: DataWork | null, key: string | null, ask: () => DataAsk): Worked<T> {
  const [done, setDone] = useState<Omit<Worked<T>, "pending">>({ value: undefined, key: null, error: null })
  const wanted = useRef({ key, ask })
  wanted.current = { key, ask }
  const running = useRef<DataWork | null>(null)
  useEffect(() => {
    if (!work || key === null || running.current === work) return
    running.current = work
    const run = async () => {
      for (;;) {
        const { key: mine, ask: make } = wanted.current
        if (mine === null) break
        try {
          const value = await work.ask<T>(make())
          if (running.current !== work) return
          setDone({ value, key: mine, error: null })
        } catch (err) {
          if (running.current !== work) return
          const error = err instanceof Error ? err.message : String(err)
          setDone((was) => ({ ...was, key: mine, error }))
        }
        if (wanted.current.key === mine) break
      }
      running.current = null
    }
    void run()
  }, [work, key])
  return { ...done, pending: key !== null && done.key !== key }
}
