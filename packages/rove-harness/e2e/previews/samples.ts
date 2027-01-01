import { copyFile, mkdir, open as openFile, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { Locator } from "@playwright/test"

export const HOUR = 3600
export const FLOW = "flowchart TD\n  A[Start] --> B[Check the order]\n  B --> C[Done]"
export const block = (source: string) => `\`\`\`mermaid\n${source}\n\`\`\``
const BOOK = JSON.stringify({
  cells: [{ cell_type: "markdown", metadata: {}, source: [`# Latency notes\n\n${block(FLOW)}`] }],
  metadata: {},
  nbformat: 4,
  nbformat_minor: 5,
})

export async function hoursOfSound(path: string): Promise<number> {
  const rate = 48_000
  const bytes = rate * 2 * 5 * HOUR
  const head = Buffer.alloc(44)
  head.write("RIFF", 0)
  head.writeUInt32LE(36 + bytes, 4)
  head.write("WAVEfmt ", 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write("data", 36)
  head.writeUInt32LE(bytes, 40)
  const file = await openFile(path, "w")
  await file.write(head)
  await file.truncate(44 + bytes)
  await file.close()
  return bytes
}

export const LINKED = [
  ["orders.csv", '[role="gridcell"]:has-text("北京")'],
  ["orders.tsv", '[role="gridcell"]:has-text("大阪")'],
  ["settings.json", '[role="treeitem"]:has-text("storefront")'],
  ["events.jsonl", '[role="treeitem"]:has-text("id")'],
  ["notes.ipynb", '[data-cell]:has-text("Latency notes")'],
  ["flow.mmd", 'img[alt="Diagram"]'],
] as const
export async function draws(panel: Locator, ready: string, timeout = 20_000): Promise<void> {
  const drawn = panel.locator(ready).filter({ visible: true }).first()
  const text = panel.getByRole("button", { name: "Preview", exact: true }).filter({ visible: true }).first()
  await drawn.or(text).first().waitFor({ timeout })
  if (await text.isVisible()) await text.click()
  await drawn.waitFor({ timeout })
}
export const OUTSIDE = "http://127.0.0.1:9/never.webm"

export async function put(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true })
  const write = (name: string, body: string) => writeFile(join(dir, name), body)
  await write("orders.csv", 'id,city,note\n1,北京,"a, b"\n2,Oslo,"two\nlines"\n')
  await write("orders.tsv", "id\tcity\n1\t大阪\n2\tOslo\n")
  await write("settings.json", '{"name":"storefront","open":true}')
  await write("events.jsonl", '{"id":1}\n{"id":2}\n')
  await write("notes.ipynb", BOOK)
  await write("flow.mmd", FLOW)
  await write("broken.mmd", "flowchart TD\n  A[Start --> B\n")
  await write("huge.mmd", `flowchart TD\n${Array.from({ length: 4000 }, (_, i) => `  a${i} --> a${i + 1}`).join("\n")}\n`)
  await write("plan.md", `# Plan\n\n${block(FLOW)}\n\n${block("flowchart TD\n  A[Start --> B")}\n`)
  await write("big.json", JSON.stringify({ rows: Array.from({ length: 420_000 }, (_, id) => ({ id, name: `Order ${id}`, note: "a line of text that takes some room" })), last: "the end" }))
  await copyFile(join(import.meta.dirname, "../fixtures/clip.webm"), join(dir, "clip.webm"))
  await writeFile(join(dir, "cut.webm"), (await readFile(join(import.meta.dirname, "../fixtures/clip.webm"))).subarray(0, 300))
}
