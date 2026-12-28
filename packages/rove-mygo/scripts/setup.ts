import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { resolve } from "node:path"
import { BUILD, MYGO, REPO } from "./paths.ts"

const PLUGIN = resolve(MYGO, "plugins/terminal/mygo-plugin.json")
const CACHE = resolve(homedir(), "Library/Caches/rove-mygo")
export const TERMINAL_LIBRARY = resolve(BUILD, "libghostty-vt.dylib")

const sha256 = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex")

async function checkOutMygo() {
  if (existsSync(PLUGIN)) return
  await Bun.$`git submodule update --init --depth 1 vendor/mygo`.cwd(REPO)
}

function findFile(node: any, target: string): any {
  if (!node || typeof node !== "object") return
  if (node[target]?.url) return node[target]
  for (const value of Object.values(node)) {
    const found = findFile(value, target)
    if (found) return found
  }
}

async function fetchTerminalLibrary() {
  const file = findFile(
    JSON.parse(readFileSync(PLUGIN, "utf8")),
    `darwin-${process.arch === "x64" ? "amd64" : "arm64"}`,
  )
  if (!file) throw new Error(`no terminal library for ${process.arch} in ${PLUGIN}`)
  if (existsSync(TERMINAL_LIBRARY) && sha256(TERMINAL_LIBRARY) === file.sha256) return
  const cached = resolve(CACHE, `${file.sha256}.dylib`)
  if (!existsSync(cached) || sha256(cached) !== file.sha256) {
    mkdirSync(CACHE, { recursive: true })
    const reply = await fetch(file.url, { signal: AbortSignal.timeout(120_000) })
    if (!reply.ok) throw new Error(`${file.url}: ${reply.status}`)
    writeFileSync(cached, Buffer.from(await reply.arrayBuffer()))
    if (sha256(cached) !== file.sha256) throw new Error(`${file.url} does not match its checksum`)
  }
  mkdirSync(BUILD, { recursive: true })
  copyFileSync(cached, TERMINAL_LIBRARY)
}

export async function setUp() {
  if (process.platform !== "darwin") throw new Error("rove-mygo runs on macOS only")
  if (!Bun.which("go")) throw new Error("Go is not installed. Run: brew install go")
  await checkOutMygo()
  await fetchTerminalLibrary()
}

if (import.meta.main) await setUp()
