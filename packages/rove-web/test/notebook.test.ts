import { expect, test } from "bun:test"
import { ansiPieces } from "../src/artifacts/notebook/ansi.ts"
import { grammarOf } from "../src/artifacts/notebook/code-text.tsx"
import { mathSource } from "../src/artifacts/notebook/math-source.ts"
import { bestOf, parseNotebook } from "../src/artifacts/notebook/notebook-parse.ts"
import { saidHeight } from "../src/artifacts/notebook/output-page.ts"

const code = (source: unknown, outputs: unknown[] = [], execution_count: number | null = 1) => ({
  cell_type: "code",
  source,
  outputs,
  execution_count,
})
const book = (cells: unknown[], more = {}) => JSON.stringify({ nbformat: 4, metadata: {}, cells, ...more })

test("cells, their language and their outputs", () => {
  const { cells, problem } = parseNotebook(
    book(
      [
        { cell_type: "markdown", source: ["# One\n", "two"], attachments: { "a.png": { "image/png": "aGk=\n" } } },
        code("x <- 1", [{ output_type: "stream", name: "stdout", text: ["a\n", "b\n"] }]),
        { cell_type: "widget" },
        null,
      ],
      { metadata: { language_info: { name: "R" } } },
    ),
  )
  expect(problem).toBeNull()
  expect(cells.map((cell) => [cell.kind, cell.source, cell.language])).toEqual([
    ["markdown", "# One\ntwo", "r"],
    ["code", "x <- 1", "r"],
  ])
  expect(cells[0]?.attachments["a.png"]).toBe("data:image/png;base64,aGk=")
  expect(cells[1]?.outputs).toEqual([{ kind: "text", text: "a\nb\n", error: false }])
})

test("streams join, a progress line keeps its last state, an error shows its trace", () => {
  const out = (text: string, name = "stdout") => ({ output_type: "stream", name, text })
  const [cell] = parseNotebook(
    book([
      code("", [
        out(" 10%\r 50%"),
        out("\r100%\ndone\r\n"),
        out("careful", "stderr"),
        { output_type: "error", ename: "ValueError", evalue: "no", traceback: [] },
      ]),
    ]),
  ).cells
  expect(cell?.outputs).toEqual([
    { kind: "text", text: "100%\ndone\n", error: false },
    { kind: "text", text: "careful", error: true },
    { kind: "text", text: "ValueError: no", error: true },
  ])
})

test("one output is shown once, in the best form that works without a network", () => {
  const plain = { "text/plain": "<Figure>" }
  expect(bestOf({ ...plain, "image/png": ["aa\n", "bb"] })).toMatchObject({
    kind: "image",
    src: "data:image/png;base64,aabb",
  })
  expect(bestOf({ ...plain, "text/html": "<b>x</b>" })).toEqual({ kind: "html", html: "<b>x</b>", setups: 0 })
  const away = '<div id="v"></div><script src="https://cdn.example/vega.js"></script>'
  expect(bestOf({ "text/html": away, "image/png": "aa" })).toMatchObject({ kind: "image" })
  expect(bestOf({ "text/html": away })).toMatchObject({ kind: "html" })
  expect(bestOf({ "text/html": "<script>window.lib = 1</script>\n" })).toMatchObject({ kind: "setup" })
  expect(bestOf({ ...plain, "text/latex": "x^2" })).toEqual({ kind: "markdown", text: "$$\nx^2\n$$" })
  expect(bestOf({ "text/latex": "\\[x^2\\]" })).toEqual({ kind: "markdown", text: "$$x^2$$" })
  expect(bestOf({ "application/vnd.jupyter.widget-view+json": {}, ...plain })).toMatchObject({ text: "<Figure>" })
  expect(bestOf({ "application/json": { a: 1 } })).toMatchObject({ text: '{\n  "a": 1\n}' })
  expect(bestOf({ "application/vnd.plotly.v1+json": {} })).toEqual({
    kind: "unknown",
    mime: "application/vnd.plotly.v1+json",
  })
  expect(bestOf({})).toBeNull()
  const png = "iVBORw0KGgoAAAANSUhEUgAAAoAAAAHgCAIAAAC6s0uz"
  expect(bestOf({ "image/png": png })).toMatchObject({ size: [640, 480], backdrop: null })
  const metadata = { "image/png": { width: 320, height: 240 }, needs_background: "light" }
  expect(bestOf({ "image/png": png }, metadata)).toMatchObject({ size: [320, 240], backdrop: "light" })
})

test("a script that only sets things up runs before the outputs that need it", () => {
  const html = (body: string) => ({ output_type: "display_data", data: { "text/html": body } })
  const read = parseNotebook(
    book([
      code("", [html("<script>window.draw = 1</script>")]),
      code("", [html("<div></div><script>draw</script>"), html("<table></table>")]),
      code("", [{ output_type: "display_data", data: { "application/javascript": "x('</script>')" } }]),
    ]),
  )
  expect(read.setups).toEqual(["<script>window.draw = 1</script>", "<script>x('<\\/script>')</script>"])
  expect(read.cells.map((cell) => cell.outputs)).toEqual([
    [],
    [
      { kind: "html", html: "<div></div><script>draw</script>", setups: 1 },
      { kind: "html", html: "<table></table>", setups: 0 },
    ],
    [],
  ])
})

test("a version 3 notebook", () => {
  const cells = [
    { cell_type: "heading", level: 2, source: "Old" },
    {
      cell_type: "code",
      language: "python",
      input: "1/0",
      prompt_number: 4,
      outputs: [
        { output_type: "stream", stream: "stderr", text: "w" },
        { output_type: "pyout", text: "7", metadata: {} },
        { output_type: "pyerr", ename: "E", evalue: "v", traceback: ["t"] },
      ],
    },
  ]
  const read = parseNotebook(JSON.stringify({ nbformat: 3, metadata: {}, worksheets: [{ cells }] }))
  expect(read.cells.map(({ kind, source, count }) => [kind, source, count])).toEqual([
    ["markdown", "## Old", null],
    ["code", "1/0", 4],
  ])
  expect(read.cells[1]?.outputs).toEqual([
    { kind: "text", text: "w", error: true },
    { kind: "text", text: "7", error: false },
    { kind: "text", text: "t", error: true },
  ])
})

test("a notebook that breaks off keeps its whole cells and says where", () => {
  const text = book([code("a = 1"), code("b = 2"), code("c = 3")])
  const cut = text.slice(0, text.indexOf("c = 3") + 2)
  const read = parseNotebook(cut)
  expect(read.cells.map((cell) => cell.source)).toEqual(["a = 1", "b = 2"])
  expect(read.fault).toEqual({ line: 1, column: expect.any(Number) })
  expect(parseNotebook("<html>")).toMatchObject({ cells: [], problem: "json" })
  expect(parseNotebook("[1]").problem).toBe("shape")
  expect(parseNotebook(`\ufeff${book([])}`)).toEqual({ cells: [], setups: [], fault: null, problem: null })
})

test("one damaged part does not take the notebook down", () => {
  const shown = (data: unknown) => ({ output_type: "display_data", data })
  const read = parseNotebook(
    book([
      { cell_type: "heading", level: -3, source: "a" },
      { cell_type: "heading", level: 1e9, source: "b" },
      code("", [
        shown({ "image/png": "iVBORw0KGgo!!!!" }),
        shown({ "image/svg+xml": "<svg>\ud800</svg>" }),
        shown(7),
        "text",
      ]),
    ]),
  )
  expect(read.cells.map((cell) => cell.source)).toEqual(["# a", "###### b", ""])
  expect(read.cells[2]?.outputs.map((output) => output.kind)).toEqual(["image", "image"])
})

test("terminal colours", () => {
  expect(ansiPieces("a\x1b[1;31mb\x1b[0mc\x1b[2K")).toEqual([
    { text: "a" },
    { text: "b", bold: true, ink: 1 },
    { text: "c" },
  ])
  expect(ansiPieces("\x1b[38;5;196mx\x1b[48;2;1;2;3;4my\x1b[39;49mz").map(({ text, ...look }) => look)).toEqual([
    { ink: "rgb(255,0,0)" },
    { ink: "rgb(255,0,0)", fill: "rgb(1,2,3)", underline: true },
    { ink: undefined, fill: undefined, underline: true },
  ] as never)
  expect(ansiPieces("\x1b[94m-->\x1b[m!").map((piece) => piece.ink)).toEqual([12, undefined])
})

test("display math on its own line, and bare environments, become math blocks", () => {
  expect(mathSource("a\n$$x = 1$$\nb")).toBe("a\n$$\nx = 1\n$$\nb")
  expect(mathSource("$$ x\n = 1 $$")).toBe("$$\nx\n = 1\n$$")
  const align = "\\begin{align*}\na &= 1\n\\end{align*}"
  expect(mathSource(`t\n${align}`)).toBe(`t\n$$\n${align}\n$$`)
  expect(mathSource("\\begin{align}\na\\label{eq:a}\n\\end{align}")).toBe("$$\n\\begin{align*}\na\n\\end{align*}\n$$")
  const same = [
    `$$\n${align}\n$$`,
    "mid $$x$$ line",
    "```\n$$x$$\n```\nafter",
    "`$$x$$`",
    "costs $5 and $6",
    "~~~\n$$x$$",
  ]
  for (const source of same) expect(mathSource(source)).toBe(source)
})

test("a frame's height is taken only as a number in range", () => {
  const said = (height: unknown) => saidHeight({ rove: "page", scroll: 0, place: { "output-height": [height, 0] } })
  expect([said(120.2), said(9e9), said(-1), said("9"), said(Number.NaN)]).toEqual([121, 720, null, null, null])
  expect(saidHeight({ rove: "page", scroll: 3, place: { "": [3, 0] } })).toBeNull()
  expect(saidHeight(null)).toBeNull()
})

test("a cell magic names the language", () => {
  expect(grammarOf("python", "%%bash\nls")).toBe("bash")
  expect(grammarOf("ipython3", "%%time\nx")).toBe("python")
})
