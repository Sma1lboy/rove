export interface ParentedNode {
  readonly id: string
  readonly parentTaskId?: string
}

export function loopsBack<T extends ParentedNode>(node: T, byId: ReadonlyMap<string, T>): boolean {
  const seen = new Set<string>([node.id])
  for (let at = node.parentTaskId; at !== undefined; at = byId.get(at)?.parentTaskId) {
    if (seen.has(at)) return at === node.id
    seen.add(at)
  }
  return false
}

export function descendantIds<T extends { readonly id: string }>(
  children: ReadonlyMap<string, readonly T[]>,
  id: string,
  out: string[] = [],
): string[] {
  for (const child of children.get(id) ?? []) {
    out.push(child.id)
    descendantIds(children, child.id, out)
  }
  return out
}
