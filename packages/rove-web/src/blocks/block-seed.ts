import type { TaskPanel } from "../panels/panel-model.ts"
import {
  type Blocks,
  LIST_SHARE,
  WIDE_SHARE,
  activate,
  focusLeaf,
  mainLeaf,
  newBlocks,
  place,
  placeBeside,
  setWeights,
} from "./block-model.ts"

export interface SeedItem {
  readonly id: string
  readonly optional?: true
}

const MAIN_SHARE = 2
const BOT_PX = 380
const isChat = (id: string): boolean => id.startsWith("chat:")
const isSession = (id: string): boolean => isChat(id) || id.startsWith("term:") || id === "none"

export function seedBlocks(
  items: readonly SeedItem[],
  panel: TaskPanel,
  o: {
    readonly terminalFirst: boolean
    readonly picked?: string
    readonly width?: number
    readonly packWidth?: number
  },
): Blocks {
  const sideChat =
    panel.columns.some((col) => col.kind === "chat") && items.some((item) => isSession(item.id) && !isChat(item.id))
  const has = (id: string): boolean => items.some((item) => item.id === id)
  let blocks = newBlocks()
  for (const item of items) {
    if (!isSession(item.id) || (sideChat && isChat(item.id))) continue
    if (item.optional && !o.terminalFirst && !sideChat) continue
    blocks = place(blocks, item.id, "main", false)
  }
  const main = mainLeaf(blocks)
  const lead = o.terminalFirst || sideChat ? ["term:", "chat:"] : ["chat:", "term:"]
  const first =
    lead.map((kind) => `${kind}${o.picked}`).find((id) => main.tabs.includes(id)) ??
    main.tabs.find((id) => id.startsWith(lead[0] as string))
  if (first) blocks = activate(blocks, first)
  const columns = panel.columns
    .map((col) => {
      const tabs =
        col.kind === "browser"
          ? col.tabs.map((tab) => `page:${tab.id}`)
          : col.kind === "chat"
            ? items.map((item) => item.id).filter(isChat)
            : [col.kind]
      return {
        tabs: tabs.filter(has),
        weight: panel.weights[col.kind] ?? 1,
        active: col.kind === "browser" ? `page:${col.active}` : undefined,
      }
    })
    .filter((column) => column.tabs.length > 0)
  if (has("pack")) columns.push({ tabs: ["pack"], weight: 1, active: undefined })
  for (const column of columns) {
    const [head, ...rest] = column.tabs as [string, ...string[]]
    blocks = placeBeside(blocks, head, "right")
    const leaf = blocks.side as string
    for (const tab of rest) blocks = place(blocks, tab, { leaf }, false)
    if (column.active && column.tabs.includes(column.active)) blocks = activate(blocks, column.active)
  }
  if (columns.length > 0) {
    const sum = columns.reduce((total, column) => total + column.weight, 0) || 1
    const wide =
      panel.width ??
      (has("pack") ? o.packWidth : undefined) ??
      (panel.columns.every((col) => col.kind === "bot") ? BOT_PX : undefined)
    const share =
      wide && o.width ? Math.min(0.7, Math.max(0.2, wide / o.width)) : columns.length / (columns.length + MAIN_SHARE)
    const pages = columns.map((column) => column.active !== undefined)
    const untouched = !wide && Object.keys(panel.weights).length === 0
    const besidePage = untouched && columns.length === 2 && pages.filter(Boolean).length === 1
    const weights = besidePage
      ? [WIDE_SHARE, ...pages.map((page) => (page ? WIDE_SHARE : LIST_SHARE))]
      : [1 - share, ...columns.map((column) => (share * column.weight) / sum)]
    blocks = setWeights(blocks, [], weights)
  }
  return focusLeaf(blocks, main.id)
}
