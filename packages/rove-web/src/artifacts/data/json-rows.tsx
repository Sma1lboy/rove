import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { type KeyboardEvent, useEffect, useRef } from "react"
import { t } from "../../i18n/index.ts"
import { useKeptScroll } from "../../lib/kept/scroll-hold.ts"
import { readArtifactScroll, writeArtifactScroll } from "../artifact-scroll.ts"
import { ARRAY, BROKEN, type JsonTree, NUMBER, STRING, isBranch, isKeyed, kindOf } from "./json-parse.ts"
import { type Rows, keyText, parentsOf, valueText } from "./json-tree.ts"
import { Marked } from "./marked.tsx"
import { useRowWindow } from "./row-window.ts"

const INDENT_PX = 14
const MOST_INDENT = 24
const BRIEF_CHARS = 160

const TREE = { role: "tree", tabIndex: 0 } as const

const tone = (kind: number): string =>
  kind === STRING
    ? "text-syntax-string"
    : kind === NUMBER
      ? "text-syntax-number"
      : kind === BROKEN
        ? "text-destructive"
        : "text-syntax-keyword"

export function JsonRows(props: {
  tree: JsonTree
  rows: Rows
  open: Uint8Array
  query: string
  rowHeight: number
  viewKey: string
  cursor: number | null
  onCursor: (node: number | null) => void
  onToggle: (node: number, open?: boolean) => void
}) {
  const { tree, rows, open, query, rowHeight, cursor, onCursor, onToggle } = props
  const { nodes, depths } = rows
  const scroller = useRef<HTMLDivElement>(null)
  const win = useRowWindow(scroller, nodes.length, rowHeight)
  const keep = useKeptScroll(scroller, props.viewKey, true, readArtifactScroll, writeArtifactScroll)
  const { reveal } = win
  const at = cursor === null ? -1 : nodes.indexOf(cursor)
  const latest = useRef(at)
  latest.current = at
  // biome-ignore lint/correctness/useExhaustiveDependencies: folding rows above the cursor must not scroll to it
  useEffect(() => {
    if (latest.current >= 0) reveal(latest.current)
  }, [cursor])

  const onKey = (e: KeyboardEvent) => {
    const to = (row: number) => onCursor(nodes[Math.max(0, Math.min(nodes.length - 1, row))] as number)
    const node = cursor
    if (e.key === "ArrowDown") to(at + 1)
    else if (e.key === "ArrowUp") to(at < 0 ? win.from : at - 1)
    else if (e.key === "PageDown") to(at + 20)
    else if (e.key === "PageUp") to(at - 20)
    else if (e.key === "Home") to(0)
    else if (e.key === "End") to(nodes.length - 1)
    else if (node === null) return
    else if (e.key === "Escape") onCursor(null)
    else if ((e.key === "Enter" || e.key === " ") && isBranch(tree, node)) onToggle(node)
    else if (e.key === "ArrowRight" && isBranch(tree, node) && !open[node]) onToggle(node, true)
    else if (e.key === "ArrowLeft" && open[node]) onToggle(node, false)
    else if (e.key === "ArrowLeft") onCursor(parentsOf(tree, node).at(-1) ?? node)
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <div
      ref={scroller}
      {...TREE}
      aria-label={t("dataView.tree")}
      data-align-skip="rows of a data tree, indented by depth"
      className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto border-t-hairline border-border font-mono text-meta outline-none focus-visible:border-ring"
      onKeyDown={onKey}
      onScroll={(e) => {
        win.scrolled()
        keep(e)
      }}
    >
      <div className="relative" style={{ height: win.height }}>
        <div className="absolute inset-x-0" style={{ top: win.top }}>
          {Array.from({ length: Math.max(0, Math.min(win.to, nodes.length) - win.from) }, (_, i) => {
            const node = nodes[win.from + i] as number
            const depth = depths[win.from + i] as number
            const branch = isBranch(tree, node)
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the tree moves with the arrow keys
              <div
                key={node}
                role="treeitem"
                aria-level={depth + 1}
                aria-expanded={branch ? open[node] === 1 : undefined}
                aria-selected={node === cursor}
                tabIndex={-1}
                className={`flex cursor-pointer items-center gap-1.5 pr-3 ${node === cursor ? "bg-primary-soft" : "hover:bg-accent"}`}
                style={{ height: rowHeight, paddingLeft: 12 + Math.min(depth, MOST_INDENT) * INDENT_PX }}
                onClick={() => {
                  scroller.current?.focus({ preventScroll: true })
                  onCursor(node)
                  if (branch) onToggle(node)
                }}
              >
                <span className="grid w-3 flex-none place-items-center text-subtle-foreground">
                  {branch && (tree.counts[node] as number) > 0 && <Chevron right={!open[node]} />}
                </span>
                <JsonLine tree={tree} node={node} depth={depth} open={open[node] === 1} query={query} />
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function JsonLine(props: { tree: JsonTree; node: number; depth: number; open: boolean; query: string }) {
  const { tree, node, depth, open, query } = props
  const kind = kindOf(tree, node)
  const branch = isBranch(tree, node)
  const count = tree.counts[node] as number
  const name = isKeyed(tree, node) ? (
    <span className="max-w-3/5 flex-none truncate text-foreground">
      <Marked text={keyText(tree, node)} query={query} />
      <span className="text-subtle-foreground">:</span>
    </span>
  ) : depth > 0 ? (
    <span className="flex-none text-subtle-foreground tabular-nums select-none">
      {(tree.names[node] as number) + (tree.lines && depth === 1 ? 1 : 0)}
    </span>
  ) : null
  if (!branch) {
    const text = valueText(tree, node).replace(/[\r\n]+/g, " ↵ ")
    return (
      <>
        {name}
        <span className={`min-w-0 truncate whitespace-pre ${tone(kind)}`}>
          {kind === STRING && '"'}
          <Marked text={text} query={query} />
          {kind === STRING && '"'}
        </span>
      </>
    )
  }
  const start = tree.starts[node] as number
  const brief = tree.text
    .slice(start, Math.min(tree.ends[node] as number, start + BRIEF_CHARS))
    .replace(/\s*\n\s*/g, " ")
  return (
    <>
      {name}
      <span className="flex-none text-subtle-foreground tabular-nums">
        {kind === ARRAY ? `[${count.toLocaleString()}]` : `{${count.toLocaleString()}}`}
      </span>
      {!open && count > 0 && <span className="min-w-0 truncate text-subtle-foreground">{brief}</span>}
    </>
  )
}
