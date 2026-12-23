import { expect, test } from "bun:test"
import {
  BROKEN,
  type JsonTree,
  isBranch,
  isKeyed,
  kindOf,
  parseJson,
  parseJsonLines,
  placeOf,
} from "../src/artifacts/data/json-parse.ts"
import {
  carryOpen,
  findNodes,
  firstOpen,
  fullValue,
  keyText,
  parentsOf,
  pathOf,
  readJson,
  shownRows,
  valueText,
} from "../src/artifacts/data/json-tree.ts"

function rebuilt(tree: JsonTree, node = 0): unknown {
  if (!isBranch(tree, node)) return JSON.parse(tree.text.slice(tree.starts[node], tree.ends[node]))
  const inside: [string, unknown][] = []
  for (let at = node + 1; at < (tree.nexts[node] as number); at = tree.nexts[at] as number)
    inside.push([isKeyed(tree, at) ? keyText(tree, at) : String(tree.names[at]), rebuilt(tree, at)])
  expect(inside.length).toBe(tree.counts[node] as number)
  return kindOf(tree, node) === 0 ? Object.fromEntries(inside) : inside.map(([, value]) => value)
}

function madeUp(seed: number, depth = 0): unknown {
  const pick = (seed * 7919 + depth * 104729) % 8
  if (depth < 5 && pick < 3) return Array.from({ length: seed % 5 }, (_, i) => madeUp(seed + i + 1, depth + 1))
  if (depth < 5 && pick < 6)
    return Object.fromEntries(
      Array.from({ length: seed % 4 }, (_, i) => [`k"${i}\\中\n`, madeUp(seed * 3 + i, depth + 1)]),
    )
  return [seed, -seed / 3, `s\t${seed}"]},\\`, true, null, "", 1e21, "😀"][seed % 8]
}

test("the tree holds what JSON.parse reads, compact or indented", () => {
  for (let seed = 0; seed < 400; seed++) {
    const value = madeUp(seed)
    for (const indent of [0, 2]) {
      const tree = parseJson(JSON.stringify(value, null, indent))
      expect(tree.fault).toBeNull()
      expect(rebuilt(tree)).toEqual(value)
    }
  }
})

test("comments, trailing commas, NaN and a leading mark are read; long numbers keep every digit", () => {
  const tree = parseJson('\ufeff// config\n{"a": [1, 2,], /* b */ "b": NaN, "id": 12345678901234567890,}\n')
  expect(tree.fault).toBeNull()
  expect(tree.counts[0]).toBe(3)
  expect(fullValue(tree, tree.kinds.length - 1)).toBe("12345678901234567890")
})

test("a broken file keeps everything before the fault and says where it is", () => {
  const text = '{"a": 1,\n "b": {"c": [1, 2, oops]}}'
  const tree = parseJson(text)
  expect(tree.fault?.problem).toBe("value")
  expect(placeOf(text, tree.fault?.at ?? 0)).toEqual({ line: 2, column: 20 })
  expect([...tree.counts]).toEqual([2, 0, 1, 2, 0, 0])
  const why = (source: string) => parseJson(source).fault?.problem
  expect(["", '{"a": 1', '["x', '["x\n"]', "{a: 1}", '{"a" 1}', "[1 2]", "[1] 2", "[,]"].map(why)).toEqual([
    "end",
    "end",
    "string",
    "string",
    "key",
    "colon",
    "comma",
    "after",
    "value",
  ])
})

test("nesting deeper than the call stack is read, not a crash", () => {
  const deep = 200_000
  const tree = parseJson("[".repeat(deep) + "]".repeat(deep))
  expect(tree.fault).toBeNull()
  expect(tree.kinds.length).toBe(deep)
  expect(shownRows(tree, new Uint8Array(deep).fill(1)).nodes.length).toBe(deep)
})

test("JSON Lines: one entry per line under its line number, broken lines kept as text", () => {
  const tree = parseJsonLines('{"a":1}\n\n{"a":\n[2]\r\n')
  expect(tree.counts[0]).toBe(3)
  expect(tree.brokenLines).toBe(1)
  const rows = shownRows(
    tree,
    Uint8Array.from(tree.kinds, (_, i) => (i === 0 ? 1 : 0)),
  )
  expect([...rows.nodes].slice(1).map((node) => tree.names[node])).toEqual([0, 2, 3])
  expect(kindOf(tree, rows.nodes[2] as number)).toBe(BROKEN)
  expect(valueText(tree, rows.nodes[2] as number)).toBe('{"a":')
  expect(readJson("a.json", '{"a":1}\n{"a":2}\n').lines).toBe(true)
  expect(readJson("a.jsonl", '{\n"a":\n1\n}').lines).toBe(false)
})

test("a small file opens in full and a long list opens one level", () => {
  const small = parseJson('{"a":{"b":{"c":1}}}')
  expect(shownRows(small, firstOpen(small)).nodes.length).toBe(4)
  const long = parseJson(JSON.stringify(Array.from({ length: 5000 }, (_, id) => ({ id }))))
  expect(shownRows(long, firstOpen(long)).nodes.length).toBe(5001)
  expect(firstOpen(parseJson("")).length).toBe(0)
})

test("search finds keys and values, escaped or not, and nothing between them", () => {
  const tree = parseJson('{"name":"\\u4e2d文","list":["A.b","say \\"hi\\""],"中文":1}')
  const paths = (query: string) => [...findNodes(tree, query)].map((node) => pathOf(tree, node))
  expect(paths("中文")).toEqual(["$.name", '$["中文"]'])
  expect(paths("a.B")).toEqual(["$.list[0]"])
  expect(paths('"hi"')).toEqual(["$.list[1]"])
  expect(paths(":")).toEqual([])
  expect(parentsOf(tree, findNodes(tree, "a.b")[0] as number)).toEqual([0, 2])
})

test("what was open stays open when the file is read again", () => {
  const was = parseJson('{"a":{"x":1},"b":{"y":{"z":1}}}')
  const open = new Uint8Array(was.kinds.length)
  for (const node of [0, 3, 4]) open[node] = 1
  const now = parseJson('{"new":0,"b":{"more":2,"y":{"z":1}},"a":{"x":1}}')
  const shown = shownRows(now, carryOpen(was, open, now)).nodes
  expect([...shown].map((node) => pathOf(now, node))).toEqual([
    "$",
    "$.new",
    "$.b",
    "$.b.more",
    "$.b.y",
    "$.b.y.z",
    "$.a",
  ])
})

test("a long string is cut for its row without breaking an escape", () => {
  const tree = parseJson(JSON.stringify([`${"a".repeat(396)}\u0001\u0002tail`]))
  expect(valueText(tree, 1).startsWith("aaa")).toBe(true)
  expect(valueText(tree, 1).endsWith("…")).toBe(true)
  expect(valueText(tree, 1)).not.toContain("\\")
  expect(fullValue(tree, 1).endsWith("tail")).toBe(true)
})
