"use client"
import type * as PageTree from "fumadocs-core/page-tree"
import { useTreeContext } from "fumadocs-ui/contexts/tree"
import Link from "next/link"
import { usePathname } from "next/navigation"
import type { ReactNode } from "react"

interface Group {
  readonly title: ReactNode
  readonly pages: PageTree.Item[]
}

function groupsOf(nodes: readonly PageTree.Node[]): Group[] {
  const groups: Group[] = []
  for (const node of nodes) {
    if (node.type === "separator") groups.push({ title: node.name, pages: [] })
    if (node.type === "page") groups.at(-1)?.pages.push(node)
  }
  return groups
}

export function DocsNav({ onNavigate, roomy = false }: { onNavigate?: () => void; roomy?: boolean }) {
  const groups = groupsOf(useTreeContext().full.children)
  const path = usePathname()
  return groups.map((group, i) => (
    <section key={`${i}-${group.pages[0]?.url}`} className="flex flex-col gap-0.5">
      <h2 className="px-3 pb-1 font-medium text-meta text-subtle-foreground">{group.title}</h2>
      {group.pages.map((page) => (
        <Link
          key={page.url}
          href={page.url}
          aria-current={path === page.url ? "page" : undefined}
          onClick={onNavigate}
          className={`flex items-center rounded-item px-3 font-medium text-muted-foreground transition-colors duration-120 hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring focus-visible:-outline-offset-1 motion-reduce:transition-none ${roomy ? "min-h-11 text-title aria-[current=page]:bg-secondary" : "min-h-8 text-body aria-[current=page]:bg-panel"} aria-[current=page]:text-foreground`}
        >
          {page.name}
        </Link>
      ))}
    </section>
  ))
}
