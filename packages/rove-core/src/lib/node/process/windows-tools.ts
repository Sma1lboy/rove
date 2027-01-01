import { type SpawnOptions, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { createWriteStream, existsSync } from "node:fs"
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Readable, Transform } from "node:stream"
import { pipeline } from "node:stream/promises"
import { windowsProgramsDir } from "./installer-dirs.ts"

type Tell = (line: string) => void
type WindowsTool = "git" | "node"

interface Download {
  readonly url: string
  readonly sha256: string
}

const GIT_RELEASE = "https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2"
const NODE_VERSION = "v26.15.1"
const NODE_RELEASE = `https://nodejs.org/dist/${NODE_VERSION}`

const NAMES: Readonly<Record<WindowsTool, string>> = { git: "Git for Windows", node: "Node.js" }

const DOWNLOADS: Readonly<Record<WindowsTool, Readonly<Record<"x64" | "arm64", Download>>>> = {
  git: {
    x64: {
      url: `${GIT_RELEASE}/Git-2.56.1.2-64-bit.exe`,
      sha256: "4666c08263a3d9e2b2631cc27a4b4b4fac67ce9815470b8fe10219dc09bd8b1f",
    },
    arm64: {
      url: `${GIT_RELEASE}/Git-2.56.1.2-arm64.exe`,
      sha256: "5ff5bb442ad5cfead030b4a3e490dc7e7d74b83f3a6b1ed85c8e66529c36cbff",
    },
  },
  node: {
    x64: {
      url: `${NODE_RELEASE}/node-${NODE_VERSION}-win-x64.zip`,
      sha256: "d2547f11d5f9b9d227c73ae32ce7c47ea9acfdf1fe77421268909c5e0c37de1e",
    },
    arm64: {
      url: `${NODE_RELEASE}/node-${NODE_VERSION}-win-arm64.zip`,
      sha256: "41319cc1ed09ff2ec785fcc23343867d03e9479c5ebed3546a7fa50fb220729a",
    },
  },
}

const DOWNLOAD_LIMIT_MS = 30 * 60_000
const INSTALL_LIMIT_MS = 15 * 60_000
const MEGABYTE = 1_000_000
const QUIET_SETUP = ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/NOCANCEL", "/SP-"]

export async function downloadChecked({ url, sha256 }: Download, file: string, name: string, tell: Tell) {
  const reply = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_LIMIT_MS) })
  if (!reply.ok || !reply.body) throw new Error(`Could not download ${name}: the server answered ${reply.status}`)
  const total = Number(reply.headers.get("content-length")) || 0
  const hash = createHash("sha256")
  let got = 0
  let shown = -1
  const count = new Transform({
    transform(chunk: Buffer, _encoding, next) {
      hash.update(chunk)
      got += chunk.length
      const tenth = total ? Math.floor((got / total) * 10) : Math.floor(got / (10 * MEGABYTE))
      if (tenth > shown) {
        shown = tenth
        const size = total ? ` of ${Math.round(total / MEGABYTE)}` : ""
        tell(`Downloading ${name}: ${Math.round(got / MEGABYTE)}${size} MB`)
      }
      next(null, chunk)
    },
  })
  await pipeline(Readable.fromWeb(reply.body as never), count, createWriteStream(file))
  if (hash.digest("hex") !== sha256)
    throw new Error(`The download of ${name} is not the file Rove expects, so it was not opened`)
}

function run(program: string, args: readonly string[], options: SpawnOptions = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, [...args], {
      stdio: "ignore",
      windowsHide: true,
      timeout: INSTALL_LIMIT_MS,
      ...options,
    })
    child.once("error", reject)
    child.once("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`The installer stopped with an error (exit ${code})`)),
    )
  })
}

export async function putInPlace(ready: string, place: string): Promise<void> {
  if (existsSync(place)) await rename(place, `${place}-old-${Date.now()}`)
  await rename(ready, place)
}

async function unpackNode(zip: string, programs: string): Promise<void> {
  await mkdir(programs, { recursive: true })
  const staging = await mkdtemp(join(programs, "nodejs-new-"))
  try {
    await run(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), ["-xf", zip, "-C", staging])
    const arch = process.arch === "arm64" ? "arm64" : "x64"
    await putInPlace(join(staging, `node-${NODE_VERSION}-win-${arch}`), join(programs, "nodejs"))
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}

export async function installWindowsTool(tool: WindowsTool, tell: Tell): Promise<void> {
  const name = NAMES[tool]
  const folder = await mkdtemp(join(tmpdir(), "rove-install-"))
  const file = join(folder, tool === "git" ? "git-setup.exe" : "node.zip")
  try {
    await downloadChecked(DOWNLOADS[tool][process.arch === "arm64" ? "arm64" : "x64"], file, name, tell)
    tell(`Installing ${name}`)
    if (tool === "node") await unpackNode(file, windowsProgramsDir())
    else await run(file, QUIET_SETUP, { env: { ...process.env, __COMPAT_LAYER: "RunAsInvoker" } })
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => {})
  }
}
