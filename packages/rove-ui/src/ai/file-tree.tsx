import { Tree, TreeGroup, TreeItem, type TreeItemData, TreeItemIndicator, TreeItemLabel } from "@ui-sdk/react/tree"
import { type ReactNode, useMemo } from "react"
import { Chevron } from "../chevron"
import { cn } from "../cn"
import { Icon } from "../icon"
import { AI_TINT } from "./copy-button"

export type FileStatus = "added" | "modified" | "deleted" | "renamed"
export interface FileNode {
  readonly name: string
  readonly path?: string
  readonly children?: readonly FileNode[]
  readonly status?: FileStatus
  readonly note?: ReactNode
}

const STATUS: Readonly<Record<FileStatus, { letter: string; tone: string }>> = {
  added: { letter: "A", tone: AI_TINT.success },
  modified: { letter: "M", tone: AI_TINT.warning },
  deleted: { letter: "D", tone: AI_TINT.danger },
  renamed: { letter: "R", tone: AI_TINT.info },
}
export const FILE_TREE = "flex min-w-0 flex-col font-sans text-body text-muted-foreground outline-none"
const ITEM =
  "outline-none focus-visible:[&>[data-row]]:outline-1 focus-visible:[&>[data-row]]:-outline-offset-1 focus-visible:[&>[data-row]]:outline-ring"
export const FILE_ROW =
  "flex min-h-7 min-w-0 cursor-pointer items-center gap-1.5 rounded-item pr-2 pl-[calc((var(--tree-level,1)-1)*16px+6px)] transition-colors duration-120 ease-out select-none hover:bg-accent hover:text-foreground data-selected:bg-selected data-selected:text-foreground data-selected:hover:bg-selected data-disabled:cursor-default data-disabled:opacity-50 motion-reduce:transition-none touch:min-h-11"
const GROUP =
  "relative h-(--tree-group-height) overflow-hidden transition-[height] duration-180 ease-snap data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none before:absolute before:inset-y-0 before:left-[calc((var(--tree-level,1)-1)*16px+13px)] before:z-1 before:w-(--hairline) before:bg-border/60 before:content-['']"
const LEAD = "grid size-3.5 flex-none place-items-center"

interface Placed {
  readonly node: FileNode
  readonly value: string
  readonly changed: boolean
  readonly children: readonly Placed[] | undefined
}

function place(nodes: readonly FileNode[], under = ""): Placed[] {
  return nodes.map((node) => {
    const value = node.path ?? (under ? `${under}/${node.name}` : node.name)
    const children = node.children && place(node.children, value)
    return { node, value, children, changed: !!node.status || !!children?.some((child) => child.changed) }
  })
}

const branches = (items: readonly Placed[]): string[] =>
  items.flatMap((item) => (item.children ? [item.value, ...branches(item.children)] : []))

const dataOf = (items: readonly Placed[]): TreeItemData[] =>
  items.map((item) => ({
    value: item.value,
    label: item.node.name,
    ...(item.children ? { children: dataOf(item.children) } : {}),
  }))

function Rows({ items, statusLabel }: { items: readonly Placed[]; statusLabel: (status: FileStatus) => string }) {
  return items.map(({ node, value, children, changed }) => {
    const status = node.status && STATUS[node.status]
    return (
      <TreeItem key={value} value={value} label={node.name} className={ITEM}>
        <TreeItemLabel className={FILE_ROW} data-row="" title={value}>
          {children ? (
            <TreeItemIndicator className={`group/turn ${LEAD}`}>
              <Chevron className="-rotate-90 text-subtle-foreground group-data-expanded/turn:rotate-0" />
            </TreeItemIndicator>
          ) : (
            <span className={LEAD} aria-hidden="true" />
          )}
          <Icon
            name={children ? "folder" : node.status ? "file-diff" : "file"}
            className={status && !children ? status.tone : "text-subtle-foreground"}
          />
          <span
            className={cn("min-w-0 truncate", node.status === "deleted" && "line-through decoration-current/50")}
            data-tip={node.name}
            data-tip-cut=""
          >
            {node.name}
          </span>
          <span className="ml-auto flex flex-none items-center gap-2 pl-2">
            {node.note && <span className="font-mono text-meta text-subtle-foreground tabular-nums">{node.note}</span>}
            {status && node.status ? (
              <abbr
                title={statusLabel(node.status)}
                className={cn("w-3 text-center font-mono text-meta font-semibold no-underline", status.tone)}
              >
                {status.letter}
              </abbr>
            ) : (
              children &&
              changed && <span className="mx-[3px] size-1.5 rounded-full bg-border-strong" aria-hidden="true" />
            )}
          </span>
        </TreeItemLabel>
        {children && (
          <TreeGroup className={GROUP}>
            <Rows items={children} statusLabel={statusLabel} />
          </TreeGroup>
        )}
      </TreeItem>
    )
  })
}

export function FileTree({
  nodes,
  selected,
  defaultSelected,
  onSelect,
  expanded,
  defaultExpanded,
  onExpandedChange,
  label = "Files",
  emptyLabel = "No files",
  statusLabel = (status) => status,
  className,
}: {
  nodes: readonly FileNode[]
  selected?: string | null
  defaultSelected?: string
  onSelect?: (path: string) => void
  expanded?: readonly string[]
  defaultExpanded?: readonly string[]
  onExpandedChange?: (expanded: string[]) => void
  label?: string
  emptyLabel?: string
  statusLabel?: (status: FileStatus) => string
  className?: string
}) {
  const items = useMemo(() => place(nodes), [nodes])
  const data = useMemo(() => dataOf(items), [items])
  if (!items.length) return <p className="m-0 px-1.5 font-sans text-meta text-subtle-foreground">{emptyLabel}</p>
  return (
    <Tree
      aria-label={label}
      items={data}
      className={cn(FILE_TREE, className)}
      defaultExpanded={[...(defaultExpanded ?? branches(items))]}
      onValueChange={(value) => {
        if (typeof value === "string") onSelect?.(value)
      }}
      {...(selected !== undefined
        ? { value: selected }
        : defaultSelected !== undefined
          ? { defaultValue: defaultSelected }
          : {})}
      {...(expanded !== undefined ? { expanded: [...expanded] } : {})}
      {...(onExpandedChange ? { onExpandedChange: (next: string[]) => onExpandedChange(next) } : {})}
    >
      <Rows items={items} statusLabel={statusLabel} />
    </Tree>
  )
}

interface Folder {
  readonly folders: Map<string, Folder>
  readonly files: FileNode[]
}

export function treeFromPaths(
  paths: readonly { readonly path: string; readonly status?: FileStatus; readonly note?: ReactNode }[],
): FileNode[] {
  const root: Folder = { folders: new Map(), files: [] }
  for (const { path, status, note } of paths) {
    const parts = path.split("/").filter(Boolean)
    const name = parts.pop()
    if (!name) continue
    let at = root
    for (const part of parts) {
      const next = at.folders.get(part) ?? { folders: new Map(), files: [] }
      at.folders.set(part, next)
      at = next
    }
    at.files.push({ name, path, ...(status ? { status } : {}), ...(note ? { note } : {}) })
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
  const build = (folder: Folder, under: string): FileNode[] => [
    ...[...folder.folders]
      .map(([part, inner]): FileNode => {
        let name = part
        let path = under ? `${under}/${part}` : part
        let at = inner
        while (at.folders.size === 1 && !at.files.length) {
          const next = [...at.folders][0]
          if (!next) break
          const [only, deeper] = next
          name = `${name}/${only}`
          path = `${path}/${only}`
          at = deeper
        }
        return { name, path, children: build(at, path) }
      })
      .sort(byName),
    ...[...folder.files].sort(byName),
  ]
  return build(root, "")
}
