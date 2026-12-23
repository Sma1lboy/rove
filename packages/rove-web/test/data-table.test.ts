import { expect, test } from "bun:test"
import { decodeBytes } from "../src/artifacts/data/decode.ts"
import { type TableAsk, numberIn, tableOrder } from "../src/artifacts/data/table-order.ts"
import { type Table, cellText, cellsIn, guessDelimiter, parseTable } from "../src/artifacts/data/table-parse.ts"

const grid = (table: Table): string[][] =>
  Array.from({ length: table.rows }, (_, row) =>
    Array.from({ length: cellsIn(table, row) }, (_, column) => cellText(table, row, column)),
  )
const ask = (over: Partial<TableAsk>): TableAsk => ({
  query: "",
  filters: [],
  sort: null,
  header: true,
  locale: "en",
  ...over,
})

test("quotes, doubled quotes, line breaks inside a cell and CRLF read as written", () => {
  const table = parseTable('a,b,c\r\n"x, y","say ""hi""","two\nlines"\r\n1,,3\r\n', ",")
  expect(grid(table)).toEqual([
    ["a", "b", "c"],
    ["x, y", 'say "hi"', "two\nlines"],
    ["1", "", "3"],
  ])
  expect(table.columns).toBe(3)
  expect(grid(parseTable("a,b\n1,", ","))).toEqual([
    ["a", "b"],
    ["1", ""],
  ])
  expect(parseTable("", ",").rows).toBe(0)
})

test("a quote that never closes is shown as text, and the rows after it stay rows", () => {
  const table = parseTable('a,b\n"ok",1\n"broken,2\nfine,3\n', ",")
  expect(table.openQuote?.row).toBe(2)
  expect(grid(table)).toEqual([
    ["a", "b"],
    ["ok", "1"],
    ['"broken', "2"],
    ["fine", "3"],
  ])
})

test("rows may have too few or too many cells", () => {
  const table = parseTable("a,b\n1\n1,2,3\n", ",")
  expect(table.columns).toBe(3)
  expect(cellText(table, 1, 2)).toBe("")
  expect(cellText(table, 2, 2)).toBe("3")
})

test("the separator is the one that splits every row alike", () => {
  expect(guessDelimiter("a.tsv", "a,b\tc")).toBe("\t")
  expect(guessDelimiter("a.csv", "a;b\n1,25;3,5\n2,50;4,5\n")).toBe(";")
  expect(guessDelimiter("a.csv", 'name,note\nx,"a;b;c"\ny,"d;e;f"\n')).toBe(",")
  expect(guessDelimiter("a.csv", "a\tb\n1\t2\n")).toBe("\t")
  expect(guessDelimiter("a.csv", "one\ntwo\n")).toBe(",")
})

test("UTF-8 with and without a mark, UTF-16, GBK and Latin text decode without being asked", () => {
  const bytes = (...codes: number[]) => Uint8Array.from(codes)
  expect(decodeBytes(new TextEncoder().encode("\ufeff城市,人口"))).toEqual({ text: "城市,人口", encoding: "utf-8" })
  expect(decodeBytes(new TextEncoder().encode("城市").subarray(0, 5)).encoding).toBe("utf-8")
  expect(decodeBytes(bytes(0xff, 0xfe, 0xce, 0x57)).text).toBe("城")
  expect(decodeBytes(bytes(0xb3, 0xc7, 0xca, 0xd0, 0x2c, 0xc8, 0xcb, 0xbf, 0xda))).toEqual({
    text: "城市,人口",
    encoding: "gb18030",
  })
  expect(decodeBytes(bytes(0x63, 0x61, 0x66, 0xe9, 0x2c, 0x6e, 0x6f, 0xeb, 0x6c)).text).toBe("café,noël")
  expect(decodeBytes(bytes(0xa4, 0xa4), "big5").text).toBe("中")
})

test("numbers are read through currency signs, thousands separators and percent; ids and dates are not", () => {
  expect(["1,234.5", "$12", "-¥3", "45%", "1e3", " 7 "].map(numberIn)).toEqual([1234.5, 12, -3, 45, 1000, 7])
  expect(["", "12-03", "1.2.3", "abc", "1,2"].every((cell) => Number.isNaN(numberIn(cell)))).toBe(true)
})

test("sorting puts numbers in number order, empty cells last both ways, and leaves equal rows in file order", () => {
  const table = parseTable("n,k\n10,a\n9,b\n,c\nx2,d\nx10,e\n9,f\n", ",")
  const keys = (down: boolean) =>
    [...(tableOrder(table, ask({ sort: { column: 0, down } })) ?? [])].map((row) => cellText(table, row, 1)).join("")
  expect(keys(false)).toBe("bfadec")
  expect(keys(true)).toBe("edabfc")
  expect(tableOrder(table, ask({}))).toBeNull()
})

test("search looks inside single cells, filters add up, and the header is never filtered", () => {
  const table = parseTable('city,pop\n"Paris, FR",2100000\nLima,10000000\nOslo,700000\n', ",")
  const rows = (over: Partial<TableAsk>) => [...(tableOrder(table, ask(over)) ?? [])]
  expect(rows({ query: "pARIS, f" })).toEqual([1])
  expect(rows({ query: "lima,1" })).toEqual([])
  expect(rows({ query: "city" })).toEqual([])
  expect(rows({ filters: [{ column: 1, op: "above", value: "1,000,000" }] })).toEqual([1, 2])
  expect(
    rows({
      filters: [
        { column: 1, op: "above", value: "1000000" },
        { column: 0, op: "lacks", value: "FR" },
      ],
    }),
  ).toEqual([2])
  expect(rows({ query: "city", header: false })).toEqual([0])
})
