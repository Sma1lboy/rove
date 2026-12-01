/** @jsxImportSource @opentui/react */

import { type ReactNode, createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react"
import { type KvCore, type KvReloadResult, type KvWriteErrorListener, createKvCore } from "./kv-core"

export type KVContext = {
  readonly ready: boolean
  readonly store: Record<string, unknown>
  signal<T>(name: string, defaultValue: T): readonly [() => T, (next: T) => void]
  get(key: string, defaultValue?: unknown): unknown
  set(key: string, value: unknown): void
  setQuiet(key: string, value: unknown): void
  update(key: string, mutate: (current: unknown) => unknown, opts?: { readonly quiet?: boolean }): boolean
  flush(): boolean
  clear(): boolean
  reload(): KvReloadResult
  follow(shared: Readonly<Record<string, unknown>>): void
  onWriteError(listener: KvWriteErrorListener): () => void
}

const Ctx = createContext<KVContext | null>(null)

export function KVProvider(props: { children?: ReactNode }) {
  const [core] = useState<KvCore>(createKvCore)
  const snapshot = useSyncExternalStore(core.subscribe, core.snapshot, core.snapshot)

  useEffect(() => {
    const flush = (): void => {
      core.flush()
    }
    process.on("exit", flush)
    return () => {
      process.off("exit", flush)
    }
  }, [core])

  const value = useMemo<KVContext>(
    () => ({
      ready: true,
      store: snapshot,
      signal<T>(name: string, defaultValue: T) {
        core.seed(name, defaultValue)
        return [() => (core.get(name) ?? defaultValue) as T, (next: T) => core.set(name, next)] as const
      },
      get: core.get,
      set: core.set,
      setQuiet: core.setQuiet,
      update: core.update,
      flush: core.flush,
      clear: core.clear,
      reload: core.reload,
      follow: core.follow,
      onWriteError: core.onWriteError,
    }),
    [core, snapshot],
  )

  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>
}

export function useKV(): KVContext {
  const value = useContext(Ctx)
  if (!value) throw new Error("KV context must be used within a context provider")
  return value
}

export function useOptionalKV(): KVContext | null {
  return useContext(Ctx) ?? null
}
