import type { SplitNode } from "./split-core.ts"
import type { PersistedSplit } from "./terminal-tab-split.ts"

export type WireSplitNode =
  | {
      readonly kind: "leaf"
      readonly id: string
      readonly title: string | null
      readonly own: boolean
      readonly liveVendor?: string | null
    }
  | { readonly kind: "group"; readonly orientation: "row" | "column"; readonly children: readonly WireSplitNode[] }

export interface WireSplit {
  readonly root: WireSplitNode
  readonly activeLeafId: string
}

type LeafVendor = (leafId: string) => string | null | undefined

function wireNode(node: SplitNode<readonly string[] | null>, vendorOf?: LeafVendor): WireSplitNode {
  if (node.kind === "leaf") {
    const own = node.content === null
    const liveVendor = own ? undefined : vendorOf?.(node.id)
    return {
      kind: "leaf",
      id: node.id,
      title: node.title ?? null,
      own,
      ...(liveVendor !== undefined ? { liveVendor } : {}),
    }
  }
  return { kind: "group", orientation: node.orientation, children: node.children.map((c) => wireNode(c, vendorOf)) }
}

export function wireSplit(tree: PersistedSplit | null | undefined, vendorOf?: LeafVendor): WireSplit | null {
  return tree ? { root: wireNode(tree.root, vendorOf), activeLeafId: tree.activeLeafId } : null
}
