import { type Box, S, byId } from "./state.ts"

export const sids = new Map<string, number>()

export const sid = (o: any): number => {
  const k = JSON.stringify(o)
  let i = sids.get(k)
  if (i === undefined) {
    sids.set(k, (i = sids.size + 1))
    S.ops.push(["S", i, o])
  }
  return i
}

export function fresh(el: any, was: Box | undefined, kind: string): Box {
  if (was?.kind === kind) return was
  if (was) drop(was)
  const b: Box = { id: ++S.seq, kind, el },
    n: any[] = ["n", b.id, kind]
  byId.set(b.id, b)
  S.ops.push(n)
  S.born = [b, n, S.ops]
  return b
}

export const drop = (b: Box) => {
  byId.delete(b.id)
  S.ops.push(["x", b.id])
}

export const setKids = (b: Box, ids: number[]) => {
  const k = ids.join()
  if (k !== b.kids) {
    b.kids = k
    S.ops.push(["k", b.id, ids])
  }
}

export const setStyle = (b: Box, o: any) => {
  const s = sid(o)
  if (s !== b.sid) {
    b.sid = s
    if (S.born?.[0] === b && S.born[2] === S.ops && S.born[1].length === 3) S.born[1].push(s)
    else S.ops.push(["s", b.id, s])
  }
}

export const setData = (b: Box, op: string, v: any) => {
  const k = JSON.stringify(v)
  if (k !== b.data) {
    b.data = k
    if (op === "t" && b.kind.startsWith("text") && S.born?.[0] === b && S.born[2] === S.ops && S.born[1].length === 4)
      S.born[1].push(v)
    else S.ops.push([op, b.id, v])
  }
}
