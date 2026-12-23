import { execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const CITIES = ["Lisbon", "Osaka", "Lima", "Oslo", "Accra", "Hanoi", "Quito", "Turin"]
const STATES = ["paid", "open", "refunded", "late"]

const order = (n: number): string =>
  [
    100_000 + n,
    `2026-${String((n % 12) + 1).padStart(2, "0")}-${String((n % 28) + 1).padStart(2, "0")}`,
    CITIES[(n * 7) % CITIES.length],
    n % 9 === 0 ? `"Rivera, Ana (${n})"` : `Customer ${n}`,
    STATES[(n * 5) % STATES.length],
    ((n * 7919) % 100_000) / 100,
    n % 4 === 0 ? "" : (n * 31) % 500,
    `SKU-${(n * 13) % 9000}`,
    n % 11 === 0 ? '"two\nlines"' : "ok",
    `${(n * 17) % 100}%`,
  ].join(",")
const HEAD = "order,date,city,customer,state,total,items,sku,note,margin"
const orders = (count: number): string => {
  const lines = [HEAD]
  for (let n = 1; n <= count; n++) lines.push(order(n))
  return `${lines.join("\n")}\n`
}

const event = (n: number) => ({
  id: n,
  type: ["session.start", "tool.call", "session.end"][n % 3],
  at: new Date(Date.UTC(2026, 11, 1) + n * 61_000).toISOString(),
  user: { name: CITIES[n % CITIES.length], tags: ["web", n % 2 ? "phone" : "desktop"] },
  ms: (n * 37) % 900,
  note: n % 5 ? null : "重试成功",
})

const SETTLE = {
  name: "storefront",
  version: "2.4.0",
  private: true,
  scripts: { build: "vite build", test: "bun test" },
  regions: [
    { code: "pt", name: "Lisbon", tax: 0.23, open: true },
    { code: "jp", name: "大阪", tax: 0.1, open: true },
    { code: "no", name: "Oslo", tax: 0.25, open: false },
  ],
  limits: { coupon: 3, basket: 250, note: null, ids: { first: "a-1", "last one": "z-9" } },
  about: 'A long line with "quotes", a tab\tand a break\nafter it.',
}

export const LARGE_ROWS = 60_000
export const HUGE_ROWS = 620_000

export function writeSamples(dir: string): void {
  mkdirSync(join(dir, "data"), { recursive: true })
  const put = (name: string, body: string) => writeFileSync(join(dir, "data", name), body)
  put("orders.csv", orders(40))
  put("large.csv", orders(LARGE_ROWS))
  put("huge.csv", orders(HUGE_ROWS))
  put("cities.tsv", `\ufeff城市\t人口\t备注\n${CITIES.map((c, i) => `${c}\t${i * 125_000}\t“引号”，逗号`).join("\n")}\n`)
  put("semicolon.csv", "name;price;tax\nCork;1,25;0,3\nLid;2,50;0,6\n")
  const gbk = "城市,人口,说明\n北京,21890000,首都\n上海,24870000,\"港口, 金融\"\n成都,20940000,火锅\n"
  writeFileSync(join(dir, "data", "gbk.csv"), execFileSync("iconv", ["-f", "UTF-8", "-t", "GBK"], { input: gbk }))
  put("broken.csv", 'id,name,note\n1,Ana,fine\n2,"Ben,never closed\n3,Cleo\n4,Dan,x,one too many\n')
  put("wide.csv", Array.from({ length: 40 }, (_, r) => Array.from({ length: 1500 }, (_, c) => `r${r}c${c}`).join(",")).join("\n"))
  put("empty.csv", "")
  put("settings.json", `${JSON.stringify(SETTLE, null, 2)}\n`)
  put("tsconfig.json", '{\n  // comments are fine here\n  "compilerOptions": { "strict": true, },\n}\n')
  put("broken.json", '{\n  "ok": [1, 2, 3],\n  "name": "cut",\n  "bad": oops,\n  "after": true\n}\n')
  put("large.json", JSON.stringify({ events: Array.from({ length: 110_000 }, (_, n) => event(n)) }))
  const lines = Array.from({ length: 3000 }, (_, n) => JSON.stringify(event(n)))
  lines[4] = '{"id": 4, "type": '
  put("events.jsonl", `${lines.join("\n")}\n`)
}
