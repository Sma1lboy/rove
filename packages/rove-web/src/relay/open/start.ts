import { currentComputer } from "../../machines/computers.ts"
import { FILES, pairingCache } from "../relay-cache.ts"
import { handOff } from "../relay-handoff.ts"
import { relayTransportInstance } from "../relay-transport.ts"
import { DamagedFile, type OpenManifest, keepOnly, lateUrls, openFiles } from "./files.ts"
import { lateFonts, splitFaces } from "./late-fonts.ts"
import { fileUrl, pathIn, watchImages } from "./late-images.ts"

type Word = "loading" | "damaged" | "failed" | "retry"
declare const __OPEN_MANIFEST__: OpenManifest
declare const __OPEN_WORDS__: Readonly<Record<"en" | "zh", Readonly<Record<Word, string>>>>

const SLOW_MS = 1500
const logo = document.getElementById("relay-logo")

function word(key: Word): string {
  let lang: string | undefined
  try {
    lang = JSON.parse(localStorage.getItem("rove.prefs") ?? "null")?.prefs?.locale
  } catch {}
  return __OPEN_WORDS__[(lang ?? navigator.language).toLowerCase().startsWith("zh") ? "zh" : "en"][key]
}

function keepSplash(): () => void {
  const splash = document.getElementById("relay-splash")
  const status = document.getElementById("relay-status")
  if (logo && splash) {
    const still = logo.cloneNode(true) as HTMLElement
    still.removeAttribute("style")
    splash.prepend(still)
  }
  const slow = setTimeout(() => {
    if (!status) return
    status.textContent = word("loading").replace(/…$/, "")
    const dots = document.createElement("span")
    dots.className = "dots"
    dots.append(...[0, 1, 2].map(() => document.createElement("i")))
    status.append(dots)
    status.dataset.visible = ""
  }, SLOW_MS)
  return () => clearTimeout(slow)
}

function sayFailed(err: unknown): void {
  const status = document.getElementById("relay-status")
  const retry = document.getElementById("relay-retry")
  if (!status || !retry) return
  if (logo && !logo.closest("#relay-splash")) logo.parentElement?.remove()
  const error = err instanceof Error ? err.message : String(err)
  status.textContent = err instanceof DamagedFile ? word("damaged") : word("failed").replace("{error}", error)
  status.dataset.tone = "error"
  status.dataset.visible = ""
  status.setAttribute("role", "alert")
  retry.textContent = word("retry")
  retry.hidden = false
  document.getElementById("relay-logo")?.setAttribute("data-still", "")
}

async function open(): Promise<void> {
  const stopSaying = keepSplash()
  const transport = relayTransportInstance()
  if (!transport) return
  const manifest = __OPEN_MANIFEST__
  const cache = await pairingCache(currentComputer()?.code ?? "", FILES)
  const files = openFiles({ transport, cache, manifest })
  try {
    await keepOnly(cache, files.keys)
    const urls = lateUrls(files)
    const pictures = Object.keys(manifest.files).filter((path) => /\.(?:png|webp)$/.test(path))
    const [script, css] = await Promise.all([
      files.whole(manifest.script),
      files.whole(manifest.css),
      ...pictures.map(async (path) => ((await files.kept(path)) ? urls.url(path).catch(() => {}) : undefined)),
    ])
    const { rest, faces } = splitFaces(new TextDecoder().decode(css as Uint8Array))
    const style = document.createElement("style")
    style.textContent = rest
    document.head.append(style)
    await lateFonts(faces, urls, files.kept, (path) => manifest.files[path]?.[0] ?? 0)
    Reflect.set(globalThis, "__roveFile", fileUrl(urls))
    Object.assign(transport, {
      lateFile: (url: string) => {
        const path = pathIn(url)
        return path ? urls.url(path) : Promise.resolve(url)
      },
    })
    watchImages(urls)
    stopSaying()
    if (!logo?.isConnected) handOff()
    await import(URL.createObjectURL(new Blob([script as BlobPart], { type: "text/javascript" })))
  } catch (err) {
    stopSaying()
    sayFailed(err)
  }
}

void open()
