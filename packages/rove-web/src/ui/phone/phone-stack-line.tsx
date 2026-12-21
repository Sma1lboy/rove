import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import type { ReactNode, RefObject } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../../i18n/index.ts"
import { type Stack, isMerged } from "../../split/stack-data.ts"

const LINK = "min-h-11 flex-none cursor-pointer whitespace-nowrap font-sans text-meta"

export function PhoneStackLine(props: {
  stack: Stack
  taskId: string
  onSelect: (id: string) => void
  onLand?: () => void
  scroller: RefObject<HTMLDivElement | null>
}) {
  const anchor = (node: TaskRow) => (
    <button
      key={node.id}
      type="button"
      className={`${LINK} max-w-[20ch] truncate ${node.id === props.taskId ? "text-foreground" : "text-muted-foreground"}`}
      aria-current={node.id === props.taskId}
      title={node.title}
      onClick={() => props.onSelect(node.id)}
    >
      {node.label || node.title}
      {isMerged(node) && <Mark is="check" className="ml-[0.5ch] text-primary" />}
    </button>
  )
  const group = (nodes: readonly TaskRow[], link: (n: TaskRow) => ReactNode) =>
    nodes.length === 1 ? (
      link(nodes[0] as TaskRow)
    ) : (
      <span className="flex flex-none items-center gap-2">
        <span className="text-subtle-foreground">{"{"}</span>
        {nodes.map((n, i) => (
          <span key={n.id} className="flex flex-none items-center gap-2">
            {i > 0 && <span className="text-subtle-foreground">|</span>}
            {link(n)}
          </span>
        ))}
        <span className="text-subtle-foreground">{"}"}</span>
      </span>
    )
  const link = (node: TaskRow) =>
    node.id === props.taskId && props.stack.kids.length > 0 ? (
      <span key={node.id} className="flex flex-none items-center gap-2">
        {anchor(node)}
        <Mark is="left" className="text-subtle-foreground" />
        {group(props.stack.kids, anchor)}
      </span>
    ) : (
      anchor(node)
    )
  return (
    <nav
      className="flex min-w-0 flex-none items-center gap-3 px-2 font-sans text-meta text-muted-foreground"
      aria-label={t("compare.stackLabel")}
    >
      <div
        ref={props.scroller}
        className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto scrollbar-none mask-r-from-[calc(100%-1.5rem)]"
      >
        {props.stack.base && (
          <span className="flex-none text-subtle-foreground">
            {props.stack.base} <Mark is="left" />
          </span>
        )}
        {props.stack.path.map((node) => (
          <span key={node.id} className="flex flex-none items-center gap-2">
            {anchor(node)}
            <Mark is="left" className="text-subtle-foreground" />
          </span>
        ))}
        {group(props.stack.level, link)}
        <span className="w-4 flex-none" aria-hidden="true" />
      </div>
      {props.onLand && (
        <button type="button" className={`${LINK} text-primary`} onClick={props.onLand}>
          {t("compare.landBottomPhone")}
        </button>
      )}
    </nav>
  )
}
