import { rankFiles } from "@sma1lboy/rove-core/lib/pure/files/file-find.ts"
import type { SearchFile, SearchHit } from "@sma1lboy/rove-core/lib/pure/files/text-search-result.ts"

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

const HOME = "/Users/sam"

const TEXTS: Record<string, string> = {
  "src/charges/retry.ts": `import { db } from "../db"

const DELAYS_MS = [1_000, 5_000, 30_000]

export async function retryCharge(id: string, attempt = 0): Promise<boolean> {
  const charge = await db.charges.find(id)
  if (!charge || charge.settled) return false
  if (await charge.submit()) return true
  const wait = DELAYS_MS[attempt]
  if (wait === undefined) return false
  await Bun.sleep(wait)
  return retryCharge(id, attempt + 1)
}
`,
  "src/invoices/list.ts": `import { db } from "../db"

export async function listInvoices(customerId: string) {
  const rows = await db.invoices.where({ customerId })
  return rows.map((row) => ({ id: row.id, total: row.total, charge: row.chargeId }))
}
`,
  "src/refunds/store.ts": `import { db } from "../db"
import { retryCharge } from "../charges/retry"

export const refunds = {
  async apply(event: { chargeId: string; amount: number }) {
    await db.refunds.insert(event)
    if (event.amount === 0) await retryCharge(event.chargeId)
  },
}
`,
  "test/charges/retry.test.ts": `import { expect, test } from "bun:test"
import { retryCharge } from "../../src/charges/retry"

test("a settled charge is not retried", async () => {
  expect(await retryCharge("ch_settled")).toBe(false)
})
`,
  "orders.csv": orders,
  "settings.json": settings,
  "orders.ipynb": notebook,
}

const FOLDERS: Readonly<Record<string, readonly string[]>> = {
  [HOME]: ["Documents/", "Downloads/", "notes.md", "work/"],
  [`${HOME}/work`]: ["payments-api/", "payments-web/", "todo.md"],
}

const many = new URLSearchParams(globalThis.location?.search ?? "").has("many")
const MANY = [
  ".dockerignore",
  ".editorconfig",
  ".env.example",
  ".gitattributes",
  ".gitignore",
  ".npmrc",
  ".nvmrc",
  ".prettierrc",
  "CHANGELOG.md",
  "CODEOWNERS",
  "CONTRIBUTING.md",
  "Dockerfile",
  "LICENSE",
  "Makefile",
  "Procfile",
  "README.md",
  "SECURITY.md",
  "biome.json",
  "bun.lock",
  "codecov.yml",
  "docker-compose.yml",
  "drizzle.config.ts",
  "eslint.config.js",
  "fly.toml",
  "openapi.yaml",
  "package.json",
  "playwright.config.ts",
  "renovate.json",
  "tsconfig.build.json",
  "tsconfig.json",
  "turbo.json",
  "vitest.config.ts",
]

interface Args {
  readonly [key: string]: unknown
}

export const addDemoFile = (path: string, text: string): void => {
  TEXTS[path] = text
}

export function demoFile(op: string, args: Record<string, unknown>) {
  if (op === "files.list") return { files: [...Object.keys(TEXTS), ...(many ? MANY : [])] }
  const text = typeof args.path === "string" ? TEXTS[args.path] : undefined
  if (text === undefined) return null
  if (op === "diff.file") return args.content === true ? { kind: "code", text } : null
  if (op === "file.read" && /\.html$/.test(String(args.path)))
    return { path: args.path, mime: "text/html", size: text.length, version: "1", base64: btoa(text) }
  if (op !== "file.part") return null
  const bytes = new TextEncoder().encode(text)
  const offset = Number(args.offset) || 0
  const part = bytes.subarray(offset, offset + (Number(args.length) || bytes.length))
  const base64 = btoa(String.fromCharCode(...part))
  return { mime: "text/plain", size: bytes.length, offset, version: "1", base64 }
}

export function demoTextFile(op: string, args: Args) {
  const path = String(args.path)
  const disk = (text: string) => ({ text, rev: `v${text.length}-${text.slice(-24)}` })
  if (op === "files.save") {
    TEXTS[path] = String(args.text)
    return { rev: disk(String(args.text)).rev }
  }
  const text = TEXTS[path]
  const file = text === undefined ? null : disk(text)
  return { path: `/work/payments-api/${path}`, file: file && file.rev === args.known ? "unchanged" : file }
}

export function demoFind(args: Args, files: readonly string[]) {
  const recent = Array.isArray(args.recent) ? (args.recent as string[]) : []
  const hits = rankFiles(files, String(args.query ?? ""), { recent, changed: ["src/refunds/store.ts"] })
  return { hits, total: files.length }
}

export function demoBrowse(args: Args) {
  const dir = String(args.dir).replace(/^~/, HOME).replace(/\/$/, "")
  return { dir: dir || "/", files: FOLDERS[dir] ?? [], root: "/work/payments-api" }
}

export function demoSearch(args: Args) {
  const typed = String(args.query ?? "")
  const source = args.regex ? typed : typed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const pattern = new RegExp(args.wholeWord ? `\\b(?:${source})\\b` : source, args.matchCase ? "g" : "gi")
  const files = Object.entries(TEXTS).flatMap(([path, text]): SearchFile[] => {
    const hits = text.split("\n").flatMap((line, i): SearchHit[] => {
      const ranges = [...line.matchAll(pattern)].map((m) => [m.index, m.index + m[0].length] as const)
      return ranges.length > 0 ? [{ line: i + 1, text: line, ranges }] : []
    })
    return hits.length > 0 ? [{ path, hits }] : []
  })
  return { files, end: { matches: files.reduce((sum, file) => sum + file.hits.length, 0), files: files.length } }
}
