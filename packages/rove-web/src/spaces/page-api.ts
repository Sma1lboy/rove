import type {
  SpaceApi,
  SpaceChange,
  SpaceJobView,
  SpaceMe,
  SpacePageEvent,
  SpaceReply,
  SpaceRow,
  SpaceRun,
  SpaceSession,
  SpaceTheme,
} from "@sma1lboy/rove-mod-sdk/contract"
import { spacePageForms } from "./page-forms.ts"
import { spacePageKeys } from "./page-keys.ts"

export function spacePageApi(port: MessagePort): void {
  type Said = Record<string, unknown>
  type Waiting = { resolve: (value: never) => void; reject: (err: Error) => void }
  const TYPING_EVERY_MS = 500
  const MOST_TRIES = 20
  const rows = new Map<string, SpaceRow>()
  const waiting = new Map<number, Waiting>()
  const onData = new Set<{ prefix: string; hear: (rows: readonly SpaceRow[]) => void }>()
  const onSessions = new Set<(sessions: readonly SpaceSession[]) => void>()
  const onRuns = new Set<(runs: readonly SpaceRun[]) => void>()
  const onTheme = new Set<(theme: SpaceTheme) => void>()
  let me: SpaceMe = { id: "", name: "", role: "view" }
  let sessions: readonly SpaceSession[] = []
  let runs: readonly SpaceRun[] = []
  let jobs: readonly SpaceJobView[] = []
  let look: SpaceTheme = { mode: "light", colors: {} }
  let session: SpaceApi["session"] = null
  let started = false
  let asked = 0
  let typedAt = 0
  let begin = () => {}
  const ready = new Promise<void>((resolve) => {
    begin = resolve
  })

  const ask = <T>(message: Said): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const id = ++asked
      waiting.set(id, { resolve, reject })
      port.postMessage({ ...message, id })
    })
  const list = (prefix = ""): SpaceRow[] =>
    [...rows.values()].filter((row) => row.key.startsWith(prefix)).sort((a, b) => (a.key < b.key ? -1 : 1))
  const call = (hear: () => void) => {
    try {
      hear()
    } catch (err) {
      reportError(err)
    }
  }
  const each = <T>(listeners: Set<(value: T) => void>, value: T) => {
    for (const hear of listeners) call(() => hear(value))
  }
  const heard = <T>(listeners: Set<(value: T) => void>, now: () => T) => {
    return (hear: (value: T) => void) => {
      const mine = (value: T) => hear(value)
      listeners.add(mine)
      if (started) call(() => hear(now()))
      return () => void listeners.delete(mine)
    }
  }
  const tellRows = (moved?: readonly { key: string }[]) => {
    for (const { prefix, hear } of [...onData])
      if (!moved || moved.some(({ key }) => key.startsWith(prefix))) call(() => hear(list(prefix)))
  }
  const wear = (theme: SpaceTheme) => {
    look = theme
    const { style } = document.documentElement
    style.setProperty("--rove-mode", theme.mode)
    if (theme.colors.paper) style.setProperty("--rove-paper", theme.colors.paper)
  }
  const newestRuns = () => [...runs].sort((a, b) => b.at - a.at)

  const plain = (value: unknown) => JSON.parse(JSON.stringify(value) ?? "") as unknown
  const write = async (writes: readonly Said[], keep = false): Promise<readonly SpaceChange[]> => {
    const said = await ask<{ changes: readonly SpaceChange[] }>({ type: "write", writes, ...(keep ? { keep } : {}) })
    return said.changes
  }
  const one = (said: Said, options: { ifRev?: number; keep?: boolean } = {}) =>
    write([options.ifRev === undefined ? said : { ...said, ifRev: options.ifRev }], options.keep)
  const set: SpaceApi["data"]["set"] = async (key, value, options) => {
    const changes = await one({ key, value: plain(value) }, options)
    return (changes.find((change) => change.key === key) ?? rows.get(key)) as SpaceRow
  }
  const update: SpaceApi["data"]["update"] = async (key, change) => {
    let row = rows.get(key)
    for (let tries = 1; ; tries++) {
      try {
        return await set(key, await change(row?.value), { ifRev: row?.rev ?? 0 })
      } catch (err) {
        const { code, data } = err as { code?: string; data?: { rows?: readonly SpaceRow[] } }
        if (code !== "SPACE_CONFLICT" || tries === MOST_TRIES) throw err
        row = data?.rows?.find((one) => one.key === key)
      }
    }
  }

  const api: SpaceApi = {
    ready,
    get me() {
      return me
    },
    get session() {
      return session
    },
    data: {
      get: (key) => rows.get(key),
      list,
      set,
      remove: async (key, options) => void (await one({ key, remove: true }, options)),
      write: (writes, options) =>
        write(
          writes.map((said) => ("remove" in said ? { ...said } : { ...said, value: plain(said.value) })),
          options?.keep,
        ),
      update,
      on(prefix, hear) {
        const mine = { prefix, hear }
        onData.add(mine)
        if (started) call(() => hear(list(prefix)))
        return () => void onData.delete(mine)
      },
    },
    sessions: { list: () => sessions, on: heard(onSessions, () => sessions) },
    get jobs() {
      return jobs
    },
    run: (job, params = {}) => ask({ type: "run", job, params }),
    runs: { on: heard(onRuns, newestRuns) },
    open: (target) => ask({ type: "open", target }),
    theme: {
      get mode() {
        return look.mode
      },
      get colors() {
        return look.colors
      },
      on: heard(onTheme, () => look),
    },
  }
  Object.defineProperty(window, "rove", { value: api })

  port.onmessage = ({ data: said }: MessageEvent<SpacePageEvent | SpaceReply>) => {
    switch (said.type) {
      case "start":
        me = said.me
        session = said.session === null ? null : { id: said.session }
        for (const row of said.rows) rows.set(row.key, row)
        sessions = said.sessions
        runs = said.runs
        jobs = said.jobs
        wear(said.theme)
        started = true
        begin()
        tellRows()
        each(onSessions, sessions)
        each(onRuns, newestRuns())
        each(onTheme, look)
        return
      case "changes":
        for (const change of said.changes)
          if ("removed" in change) rows.delete(change.key)
          else rows.set(change.key, change)
        return tellRows(said.changes)
      case "rows":
        rows.clear()
        for (const row of said.rows) rows.set(row.key, row)
        return tellRows()
      case "sessions":
        sessions = said.sessions
        return each(onSessions, sessions)
      case "run":
        runs = [...runs.filter((run) => run.id !== said.run.id), said.run]
        return each(onRuns, newestRuns())
      case "theme":
        wear(said.theme)
        return each(onTheme, look)
      case "reply": {
        const asker = waiting.get(said.id)
        waiting.delete(said.id)
        if (said.ok) asker?.resolve(said.result as never)
        else asker?.reject(Object.assign(new Error(said.message), { code: said.code, data: said.data }))
      }
    }
  }

  const failed = (message: unknown) => port.postMessage({ type: "error", message: `${message}`.slice(0, 500) })
  window.addEventListener(
    "error",
    (event) => {
      const { target, message } = event
      if (target instanceof HTMLScriptElement) failed(`a script could not be loaded: ${target.src.slice(0, 200)}`)
      else if (message) failed(message)
    },
    true,
  )
  window.addEventListener("unhandledrejection", ({ reason }) => failed(reason?.message ?? reason))
  window.addEventListener("load", () => port.postMessage({ type: "loaded" }))
  const typing = () => {
    const now = Date.now()
    if (now - typedAt < TYPING_EVERY_MS) return
    typedAt = now
    port.postMessage({ type: "typing" })
  }
  for (const name of ["input", "keydown", "dragover"]) window.addEventListener(name, typing, true)
  window.addEventListener("pointermove", (event) => event.buttons > 0 && typing(), true)
}

export const SPACE_PAGE_API = `(${spacePageForms})();(${spacePageKeys})(port);(${spacePageApi})(port)`
