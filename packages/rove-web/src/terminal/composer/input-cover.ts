import { engineInputRows, hasEngineInput } from "@sma1lboy/rove-core/engine/screen/screen-input.ts"
import { screenRows } from "@sma1lboy/rove-core/engine/screen/screen-rows.ts"
import type { ScreenRow } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { type RefObject, useEffect, useState } from "react"
import { createStore } from "../../store.ts"
import type { TermHandle } from "../term-contract.ts"

const KEY = "rove.coverEngineInput"
const READ_MS = 120

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "1"
  } catch {
    return false
  }
}

export const coverEngineInput = createStore<boolean>(read())

export function setCoverEngineInput(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, "1")
    else localStorage.removeItem(KEY)
  } catch {}
  coverEngineInput.set(on)
}

export interface InputCover {
  readonly extend: number
  readonly lift: number
}

const NONE: InputCover = { extend: 0, lift: 0 }

export function useInputCover(
  handle: TermHandle | null,
  host: RefObject<HTMLElement | null>,
  protocol: string | undefined,
  on: boolean,
): InputCover {
  const [cover, setCover] = useState(NONE)
  useEffect(() => {
    if (!on || !handle || !hasEngineInput(protocol)) {
      setCover(NONE)
      return
    }
    let gone = false
    let timer: number | null = null
    let extra = 0
    const show = (screen: ScreenRow[]) => {
      const el = host.current
      const grid = el?.querySelector<HTMLElement>(".gespenst__text, .xterm-screen")
      const total = handle.term.rows
      if (gone || !el || !grid || total < 1) return
      let blank = 0
      while (blank < extra && blank < screen.length && (screen.at(-1 - blank) ?? []).every((run) => !run.text.trim()))
        blank++
      const rows = engineInputRows(protocol, blank ? screen.slice(0, -blank) : screen)
      extra = Math.max(extra, rows)
      const cell = grid.clientHeight / total
      const extend = Math.round(extra * cell)
      const foot = grid.getBoundingClientRect().top - el.getBoundingClientRect().top + (total - rows - blank) * cell
      const over = Math.round(foot - (el.clientHeight - extend))
      const next = { extend, lift: rows > 0 ? over : Math.max(0, over) }
      setCover((was) => (was.extend === next.extend && was.lift === next.lift ? was : next))
    }
    const look = () => {
      timer = null
      if (!handle.screen) return show(screenRows(handle.term))
      void handle.screen.read().then(show, () => {})
    }
    const later = () => {
      timer ??= window.setTimeout(look, READ_MS)
    }
    const written = handle.screen ? handle.screen.onWrite(later) : handle.term.onWriteParsed(later)
    const sized = new ResizeObserver(later)
    if (host.current) sized.observe(host.current)
    look()
    return () => {
      gone = true
      sized.disconnect()
      written.dispose()
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [handle, host, protocol, on])
  return cover
}
