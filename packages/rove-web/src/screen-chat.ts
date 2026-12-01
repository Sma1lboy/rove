import { screenChatParser } from "@sma1lboy/rove-core/engine/screen-chat.ts"
import type { ScreenBlock, ScreenChat, ScreenRow, ScreenRun } from "@sma1lboy/rove-core/types/screen-chat.ts"
import type { Terminal } from "@xterm/xterm"
import { useEffect, useState } from "react"
import type { AppModel } from "./model.ts"
import { useStore } from "./store.ts"
import { streamKey } from "./term-contract.ts"
import { liveHandle } from "./term-pool.ts"
import type { Entry } from "./transcript-data.ts"

const READ_MS = 80
const FIND_MS = 500
const KEY_CHARS = 40
const KEY_MIN = 8
const LOOK_BACK = 40
const SHORT_BACK = 8

export function screenRows(term: Terminal): ScreenRow[] {
  const buffer = term.buffer.active
  const cell = buffer.getNullCell()
  const rows: ScreenRun[][] = []
  for (let y = 0; y < term.rows; y++) {
    const line = buffer.getLine(buffer.baseY + y)
    const runs: ScreenRun[] = []
    let key = ""
    for (let x = 0; line && x < term.cols; x++) {
      line.getCell(x, cell)
      if (cell.getWidth() === 0) continue
      const fg = cell.isFgDefault() ? undefined : cell.isFgRGB() ? hex(cell.getFgColor()) : `p${cell.getFgColor()}`
      const bg = cell.isBgDefault() ? undefined : cell.isBgRGB() ? hex(cell.getBgColor()) : `p${cell.getBgColor()}`
      const style = `${cell.isBold()}|${cell.isDim()}|${fg}|${bg}`
      const last = runs.at(-1)
      const text = cell.getChars() || " "
      if (last && style === key) runs[runs.length - 1] = { ...last, text: last.text + text }
      else
        runs.push({
          text,
          ...(cell.isBold() ? { bold: true as const } : {}),
          ...(cell.isDim() ? { dim: true as const } : {}),
          ...(fg ? { fg } : {}),
          ...(bg ? { bg } : {}),
        })
      key = style
    }
    rows.push(runs)
  }
  return rows
}

const hex = (color: number): string => `#${color.toString(16).padStart(6, "0")}`

const letters = (text: string): string => text.replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase()

function blockKey(block: ScreenBlock): string {
  if (block.kind !== "user" && block.kind !== "text") return ""
  const first = block.parts.find((part) => part.kind === "para" || part.kind === "item")
  return first && "inline" in first ? letters(first.inline.map((piece) => piece.text).join("")).slice(0, KEY_CHARS) : ""
}

function entryOf(entries: readonly Entry[], block: ScreenBlock): Entry | undefined {
  const key = blockKey(block)
  if (key === "") return undefined
  const role = block.kind === "user" ? "user" : "assistant"
  const long = key.length >= KEY_MIN
  return entries
    .slice(long ? -LOOK_BACK : -SHORT_BACK)
    .reverse()
    .find((entry) => entry.role === role && (long ? letters(entry.text).includes(key) : letters(entry.text) === key))
}

export function liveTail(
  entries: readonly Entry[],
  blocks: readonly ScreenBlock[],
): { from: number | null; blocks: readonly ScreenBlock[] } {
  const whole = (block: ScreenBlock) => block.kind === "user" || (block.kind === "text" && !block.partial)
  for (const [i, block] of blocks.entries()) {
    const same = whole(block) ? entryOf(entries, block) : undefined
    if (same) return { from: same.index, blocks: blocks.slice(i) }
  }
  const start = blocks.findIndex(whole)
  if (start !== -1) return { from: null, blocks: blocks.slice(start) }
  const last = blocks.at(-1)
  return { from: null, blocks: last?.kind === "tool" && last.state === "running" ? [last] : [] }
}

export function useEngineTab(model: AppModel, taskId: string): string | undefined {
  const tabs = useStore(model.tabs)[taskId]
  const picked = useStore(model.selection).tabId
  return (tabs?.find((tab) => tab.id === picked && tab.kind === "engine") ?? tabs?.find((tab) => tab.kind === "engine"))
    ?.id
}

export function useScreenChat(
  model: AppModel,
  taskId: string,
  tabId: string | undefined,
  protocol: string | undefined,
  on: boolean,
): ScreenChat | null {
  const [chat, setChat] = useState<ScreenChat | null>(null)
  useEffect(() => {
    const parse = screenChatParser(protocol)
    if (!on || !parse || !tabId) {
      setChat(null)
      return
    }
    let term: Terminal | null = null
    let written: { dispose(): void } | null = null
    let timer: number | null = null
    let shown = ""
    const read = () => {
      timer = null
      if (!term) return
      const next = parse(screenRows(term))
      const json = JSON.stringify(next)
      if (json === shown) return
      shown = json
      setChat(next)
    }
    const find = () => {
      const found = liveHandle(model.client, streamKey(taskId, tabId))?.term ?? null
      if (found === term) return
      written?.dispose()
      term = found
      written =
        term?.onWriteParsed(() => {
          timer ??= window.setTimeout(read, READ_MS)
        }) ?? null
      read()
    }
    find()
    const finder = window.setInterval(find, FIND_MS)
    return () => {
      window.clearInterval(finder)
      if (timer !== null) window.clearTimeout(timer)
      written?.dispose()
    }
  }, [model, taskId, tabId, protocol, on])
  return chat
}
