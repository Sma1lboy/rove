import { copyFile, mkdir, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { deflateSync, crc32 } from "node:zlib"
import type { Page } from "@playwright/test"

export const WORD = "quokka"
const lines = (count: number, at: number, line: (n: number) => string, hit: string): string =>
  Array.from({ length: count }, (_, i) => (i + 1 === at ? hit : line(i + 1))).join("\n")

export function png(width: number, height = width): Buffer {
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
  head.set([8, 0, 0, 0, 0], 8)
  const rows = Buffer.alloc((width + 1) * height, 120)
  for (let y = 0; y < height; y++) rows[y * (width + 1)] = 0
  const mark = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  return Buffer.concat([mark, chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))])
}

export function tone(seconds: number): Buffer {
  const data = Buffer.alloc(8000 * seconds, 128)
  const head = Buffer.alloc(44)
  head.write("RIFF", 0)
  head.writeUInt32LE(36 + data.length, 4)
  head.write("WAVEfmt ", 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(8000, 24)
  head.writeUInt32LE(8000, 28)
  head.writeUInt16LE(1, 32)
  head.writeUInt16LE(8, 34)
  head.write("data", 36)
  head.writeUInt32LE(data.length, 40)
  return Buffer.concat([head, data])
}

const pdf = (n: number) => `%PDF-1.4
% Edition ${n}
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj
trailer<</Root 1 0 R>>
%%EOF
`

const notebook = (n: number): string =>
  JSON.stringify(
    {
      cells: [
        { cell_type: "markdown", metadata: {}, source: [`# Edition ${n}\n`] },
        ...Array.from({ length: 40 }, (_, i) => ({
          cell_type: "code",
          execution_count: i,
          metadata: {},
          source: [`step_${i} = ${i}`],
          outputs: [],
        })),
        { cell_type: "code", execution_count: 41, metadata: {}, source: [`${WORD} = 1`], outputs: [] },
      ],
      metadata: { language_info: { name: "python" } },
      nbformat: 4,
      nbformat_minor: 5,
    },
    null,
    1,
  )

export interface Sample {
  readonly name: string
  readonly ready: string
  readonly line?: number
  readonly body: (n: number) => string | Buffer
  readonly shows: (page: Page, n: number) => Promise<boolean>
}

const panel = (page: Page) => page.locator("section[data-kind='browser']").filter({ visible: true })
const says = async (page: Page, n: number) => (await panel(page).first().innerText()).includes(`Edition ${n}`)
const measures = (tag: string, key: string, want: (n: number) => number) => async (page: Page, n: number) =>
  panel(page)
    .locator(tag)
    .filter({ visible: true })
    .first()
    .evaluate(
      (el, [key, want]) => {
        if (el instanceof HTMLMediaElement) el.preload = "metadata"
        return Math.round(Reflect.get(el, key as string)) === want
      },
      [key, want(n)] as const,
    )
    .catch(() => false)

export const SAMPLES: readonly Sample[] = [
  {
    name: "notes.md",
    ready: "text=Edition",
    line: 120,
    body: (n) => `# Edition ${n}\n${lines(160, 119, (i) => (i % 2 ? "" : `Line ${i}.`), `The ${WORD} line.`)}\n`,
    shows: says,
  },
  {
    name: "flow.mmd",
    ready: "img",
    line: 4,
    body: (n) => `flowchart TD\n  A[Start] --> B[Edition ${n}]\n  B --> C[End]\n  C --> D[${WORD}]\n`,
    shows: (page, n) =>
      panel(page)
        .locator("img")
        .first()
        .evaluate(
          async (el: HTMLImageElement, want) => `${el.alt} ${decodeURIComponent(el.src)}`.includes(want),
          `Edition ${n}`,
        )
        .catch(() => false),
  },
  {
    name: "rows.csv",
    ready: '[role="gridcell"]',
    line: 900,
    body: (n) => `id,name\n0,Edition ${n}\n${lines(1200, 898, (i) => `${i},row`, `898,${WORD}`)}\n`,
    shows: says,
  },
  {
    name: "tree.json",
    ready: '[role="treeitem"]',
    line: 700,
    body: (n) => `{\n  "about": "Edition ${n}",\n${lines(900, 698, (i) => `  "k${i}": ${i},`, `  "${WORD}": 1,`)}\n  "end": 0\n}\n`,
    shows: says,
  },
  { name: "book.ipynb", ready: "[data-cell]", line: 0, body: notebook, shows: says },
  {
    name: "page.html",
    ready: "iframe",
    line: 200,
    body: (n) => `<!doctype html>\n<h1>Edition ${n}</h1>\n${lines(260, 198, (i) => `<p>Paragraph ${i}</p>`, `<p>${WORD}</p>`)}\n`,
    async shows(page, n) {
      for (const frame of page.frames().slice(1)) {
        const text = await frame.evaluate(() => document.body?.innerText ?? "").catch(() => "")
        if (text.includes(`Edition ${n}`)) return true
      }
      return false
    },
  },
  {
    name: "shape.svg",
    ready: "img, iframe",
    line: 3,
    body: (n) =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="${100 + n}" height="60">\n<rect width="40" height="40"/>\n<!-- ${WORD} -->\n</svg>\n`,
    shows: measures("img", "naturalWidth", (n) => 100 + n),
  },
  { name: "photo.png", ready: "img", body: (n) => png(100 + n), shows: measures("img", "naturalWidth", (n) => 100 + n) },
  { name: "tone.wav", ready: "audio", body: (n) => tone(4 + n), shows: measures("audio", "duration", (n) => 4 + n) },
  {
    name: "paper.pdf",
    ready: "a[href^='blob:']",
    body: pdf,
    shows: (page, n) =>
      panel(page)
        .locator("a[href^='blob:']")
        .first()
        .evaluate(async (el: HTMLAnchorElement, want) => (await Reflect.get(window, "blobOf")(el.href).text()).includes(want), `Edition ${n}\n`)
        .catch(() => false),
  },
]

export const lineOf = (sample: Sample): number =>
  sample.line || String(sample.body(1)).split("\n").findIndex((line) => line.includes(WORD)) + 1

export async function put(root: string, sample: Sample, n: number): Promise<void> {
  const path = join(root, "mix", sample.name)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, sample.body(n))
}

export const BIG_LINE = 250_000
export async function putAll(root: string): Promise<void> {
  for (const sample of SAMPLES) await put(root, sample, 1)
  await copyFile(join(import.meta.dirname, "../fixtures/clip.webm"), join(root, "mix/clip.webm"))
  const big = (line: (n: number) => string, hit: string) => lines(300_000, BIG_LINE, line, hit)
  await writeFile(join(root, "mix/big.ts"), big((n) => `export const value${n} = ${n}`, `export const ${WORD} = 1`))
  await writeFile(join(root, "mix/big.csv"), big((n) => `${n},some words,${n * 7}`, `${BIG_LINE},${WORD},1`))
  await writeFile(join(root, "mix/big.md"), big((n) => `Line ${n} of a long file.`, `The ${WORD} line.`))
  await writeFile(join(root, "mix/one-line.json"), `{"items":[${"1,".repeat(400_000)}1],"${WORD}":true}`)
}
