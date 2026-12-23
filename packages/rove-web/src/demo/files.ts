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

const FILES: Readonly<Record<string, string>> = { "orders.csv": orders, "settings.json": settings }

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
