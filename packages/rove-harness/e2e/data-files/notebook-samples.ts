import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { crc32, deflateSync } from "node:zlib"

function png(width: number, height: number, ink: (x: number, y: number) => readonly [number, number, number]): Buffer {
  const rows = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) rows.set(ink(x, y), y * (width * 3 + 1) + 1 + x * 3)
  const chunk = (type: string, body: Buffer) => {
    const named = Buffer.concat([Buffer.from(type), body])
    const out = Buffer.alloc(body.length + 12)
    out.writeUInt32BE(body.length, 0)
    named.copy(out, 4)
    out.writeUInt32BE(crc32(named), body.length + 8)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ])
}

const BARS = [0.42, 0.61, 0.55, 0.78, 0.9, 0.7, 0.96]
const plot = png(640, 360, (x, y) => {
  const at = Math.floor((x - 40) / 82)
  const inside = x >= 40 && (x - 40) % 82 < 54 && y < 330 && 330 - y < (BARS[at] ?? 0) * 300
  return inside ? [76, 114, 176] : y === 330 || x === 30 ? [60, 60, 60] : [255, 255, 255]
}).toString("base64")
const icon = png(64, 64, (x, y) => ((x - 32) ** 2 + (y - 32) ** 2 < 700 ? [214, 120, 60] : [255, 255, 255]))

type Cell = Record<string, unknown>
const md = (source: string, more: Cell = {}): Cell => ({ cell_type: "markdown", metadata: {}, source, ...more })
let count = 0
const code = (source: string, ...outputs: Cell[]): Cell => ({
  cell_type: "code",
  execution_count: ++count,
  metadata: {},
  source: source.split(/(?<=\n)/),
  outputs,
})
const shown = (data: Cell, metadata: Cell = {}): Cell => ({ output_type: "display_data", data, metadata })
const stream = (text: string, name = "stdout"): Cell => ({ output_type: "stream", name, text })
const book = (cells: readonly Cell[]): string =>
  JSON.stringify(
    { cells, metadata: { language_info: { name: "python" } }, nbformat: 4, nbformat_minor: 5 },
    null,
    1,
  )

const frame = (rows: number): string =>
  `<div><style scoped>.dataframe tbody tr th { vertical-align: top; }</style><table border="1" class="dataframe"><thead><tr><th></th>${["city", "orders", "total"].map((name) => `<th>${name}</th>`).join("")}</tr></thead><tbody>${Array.from({ length: rows }, (_, n) => `<tr><th>${n}</th><td>${["Lisbon", "Osaka", "Lima"][n % 3]}</td><td>${120 + n * 7}</td><td>${(n * 913.37 + 80).toFixed(2)}</td></tr>`).join("")}</tbody></table></div>`

const tryOut = (outside: string): string => `<div id="live" style="height:90px">waiting</div><script>
  const tried = []
  const attempt = (name, run) => { try { run(); tried.push(name + ":ran") } catch { tried.push(name + ":refused") } }
  attempt("parent", () => parent.parent.document.title)
  attempt("cookie", () => { if (!document.cookie) throw 0 })
  fetch("${outside}/data.json").then(() => tried.push("fetch:ran"), () => tried.push("fetch:refused")).then(() => {
    const live = document.getElementById("live")
    live.textContent = draw(tried)
    live.style.height = "300px"
  })
</script><img src="${outside}/pixel.png">`

const ERROR = [
  "\u001b[0;31m---------------------------------------------------------------------------\u001b[0m",
  "\u001b[0;31mKeyError\u001b[0m                                  Traceback (most recent call last)",
  "Cell \u001b[0;32mIn[9], line 1\u001b[0m\n\u001b[0;32m----> 1\u001b[0m orders[\u001b[38;5;124m'refund'\u001b[39m]",
  "\u001b[0;31mKeyError\u001b[0m: 'refund'",
]

function report(outside: string): Cell[] {
  count = 0
  return [
    md(
      '# Orders by city\n\nThe mean is $\\bar{x} = \\frac{1}{n}\\sum_i x_i$, and a price of \\$5 is not math.\n\n$$\\sigma^2 = \\frac{1}{n}\\sum_{i=1}^{n}(x_i - \\bar{x})^2$$\n\n| city | share |\n| --- | --- |\n| Lisbon | 42% |\n\n<b>Bold from HTML</b><script>window.leaked = 1</script><img src="x" onerror="window.leaked = 2">\n\n![mark](attachment:mark.png) ![beside](img/beside.png)' +
        `\n\n<picture><source srcset="${outside}/source.png"><img alt="outside" src="${outside}/picture.png"></picture>`,
      { attachments: { "mark.png": { "image/png": icon.toString("base64") } } },
    ),
    md("\\begin{align}\na &= b + c \\\\\nd &= e\n\\end{align}"),
    code("import pandas as pd\n\n# one week of orders\norders = pd.read_csv('orders.csv')\nprint(len(orders))", stream("  0%|     | 0/3\r 66%|###  | 2/3\r100%|#####| 3/3\n"), stream("1,240\n"), stream("DeprecationWarning: use copy=False\n", "stderr")),
    code("orders.head()", shown({ "text/html": frame(5), "text/plain": "   city  orders" })),
    code("orders.groupby('day').total.sum().plot.bar()", shown({ "image/png": plot, "text/plain": "<Figure size 640x360>" }, { needs_background: "light" })),
    code("load_chart_library()", shown({ "text/html": "<script>window.draw = (tried) => 'drawn ' + tried.join(' ')</script>" })),
    code("chart()", shown({ "text/html": tryOut(outside), "text/plain": "<Chart>" })),
    code("formula", shown({ "text/latex": "$\\displaystyle \\int_0^1 x^2\\,dx = \\frac{1}{3}$", "text/plain": "1/3" })),
    code("logo", shown({ "image/svg+xml": '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="60"><rect width="160" height="60" rx="8" fill="#4c72b0"/><text x="80" y="37" text-anchor="middle" fill="white" font-size="20">SVG</text></svg>' })),
    code("orders['refund']", { output_type: "error", ename: "KeyError", evalue: "'refund'", traceback: ERROR }),
    code("%%bash\nls -la | head -3", stream("total 8\n")),
    code("widget", shown({ "application/vnd.plotly.v1+json": {} })),
    { cell_type: "raw", metadata: {}, source: "raw text" },
  ]
}

const review = (): Cell[] => report("").filter((_, n) => [0, 2, 3, 4, 9].includes(n)).map((cell, n) => (n === 0 ? md("# Orders by city\n\nThe mean is $\\bar{x} = \\frac{1}{n}\\sum_i x_i$ and the variance is\n\n$$\\sigma^2 = \\frac{1}{n}\\sum_{i=1}^{n}(x_i - \\bar{x})^2$$") : cell))

export const LARGE_CELLS = 3000

function large(): string {
  count = 0
  const noise = (n: number) =>
    png(400, 150, (x, y) => [(x * y * (n + 3)) % 251, (x * 7 + y * n) % 241, (x ^ (y * 13)) % 239]).toString("base64")
  const pictures = Array.from({ length: 12 }, (_, n) => noise(n))
  const cells = Array.from({ length: LARGE_CELLS / 4 }, (_, n) => [
    md(`## Step ${n + 1}\n\nWith $k = ${n}$ and some words about it.`),
    code(`result_${n} = [value * ${n} for value in range(100)]\nprint(result_${n})`, stream(`${"0, ".repeat(300)}\n`)),
    code(`table_${n}`, shown({ "text/html": frame(12) })),
    code(`plot_${n}`, shown({ "image/png": pictures[n % 12] })),
  ])
  return book([...cells.flat(), code("log", stream("a long line of output\n".repeat(200_000)))])
}

export function writeNotebooks(dir: string, outside: string): void {
  mkdirSync(join(dir, "data", "img"), { recursive: true })
  const put = (name: string, body: string | Buffer) => writeFileSync(join(dir, "data", name), body)
  put("img/beside.png", icon)
  put("report.ipynb", book(report(outside)))
  put("review.ipynb", book(review()))
  const whole = book(report(outside))
  put("cut.ipynb", whole.slice(0, whole.indexOf("load_chart_library") + 6))
  put("not-a-notebook.ipynb", '{"name": "something else"}\n')
  put("garbage.ipynb", "<<<<<<< HEAD\n")
  const old = [
    { cell_type: "heading", level: 1, source: ["Old format"] },
    { cell_type: "code", input: ["1 + 1"], prompt_number: 7, outputs: [{ output_type: "pyout", text: ["2"] }] },
  ]
  put("old.ipynb", JSON.stringify({ nbformat: 3, metadata: {}, worksheets: [{ cells: old }] }))
  put("large.ipynb", large())
}
