export type TreeGuide = "pipe" | "blank" | "tee" | "elbow"

export function treeGuides(count: number, depthAt: (index: number) => number, i: number): TreeGuide[] {
  const depth = depthAt(i)
  const guides: TreeGuide[] = []
  for (let d = 2; d <= depth; d++) {
    let j = i + 1
    while (j < count && depthAt(j) > d) j++
    const more = j < count && depthAt(j) === d
    guides.push(d === depth ? (more ? "tee" : "elbow") : more ? "pipe" : "blank")
  }
  return guides
}
