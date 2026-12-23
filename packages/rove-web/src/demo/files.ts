const CITIES = ["Lisbon", "Osaka", "Lima", "Oslo", "Accra"]
const STATES = ["paid", "open", "refunded"]

const orders = [
  "order,city,customer,state,total",
  ...Array.from({ length: 240 }, (_, n) =>
    [100_001 + n, CITIES[(n * 3) % 5], `Customer ${n + 1}`, STATES[(n * 5) % 3], ((n * 7919) % 100_000) / 100].join(
      ",",
    ),
  ),
].join("\n")

const settings = JSON.stringify(
  {
    name: "payments-api",
    private: true,
    regions: [
      { code: "pt", name: "Lisbon", tax: 0.23, open: true },
      { code: "jp", name: "大阪", tax: 0.1, open: false },
    ],
    limits: { coupon: 3, basket: 250, note: null },
  },
  null,
  2,
)

const BARS = [38, 56, 49, 71, 82, 64, 88]
const chart = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="190"><rect width="420" height="190" fill="white"/>${BARS.map((tall, n) => `<rect x="${30 + n * 54}" y="${165 - tall * 1.6}" width="36" height="${tall * 1.6}" fill="#4c72b0"/>`).join("")}<path d="M20 165H400" stroke="#444"/></svg>`
const table = `<table><thead><tr><th>city</th><th>orders</th><th>total</th></tr></thead><tbody>${CITIES.map((city, n) => `<tr><td>${city}</td><td>${48 + n}</td><td>${(9120.5 + n * 731.25).toFixed(2)}</td></tr>`).join("")}</tbody></table>`

const cell = (execution_count: number, source: string, data: Record<string, string>) => ({
  cell_type: "code",
  execution_count,
  source,
  outputs: [{ output_type: "display_data", data }],
})
const notebook = JSON.stringify({
  nbformat: 4,
  metadata: { language_info: { name: "python" } },
  cells: [
    {
      cell_type: "markdown",
      source:
        "# Orders by city\n\nOne week of the export. The mean is $\\bar{x} = \\frac{1}{n}\\sum_i x_i$ and the variance is\n\n$$\\sigma^2 = \\frac{1}{n}\\sum_{i=1}^{n}(x_i - \\bar{x})^2$$",
    },
    cell(1, "import pandas as pd\n\n# one week of orders\norders = pd.read_csv('orders.csv')\nprint(len(orders))", {
      "text/plain": "240",
    }),
    cell(2, "orders.groupby('city').total.agg(['count', 'sum'])", { "text/html": table }),
    cell(3, "orders.groupby('day').total.sum().plot.bar()", { "image/svg+xml": chart }),
  ],
})

const FILES: Readonly<Record<string, string>> = {
  "orders.csv": orders,
  "settings.json": settings,
  "orders.ipynb": notebook,
}

export function demoFile(op: string, args: Record<string, unknown>) {
  if (op === "files.list") return { files: Object.keys(FILES) }
  const text = typeof args.path === "string" ? FILES[args.path] : undefined
  if (text === undefined) return null
  if (op === "diff.file") return { kind: "code", text }
  if (op !== "file.part") return null
  const bytes = new TextEncoder().encode(text)
  const offset = Number(args.offset) || 0
  const part = bytes.subarray(offset, offset + (Number(args.length) || bytes.length))
  const base64 = btoa(String.fromCharCode(...part))
  return { mime: "text/plain", size: bytes.length, offset, version: "1", base64 }
}
