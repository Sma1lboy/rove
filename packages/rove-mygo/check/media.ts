import { mkdirSync } from "node:fs"
import { resolve } from "node:path"
import { chromium } from "playwright-core"
import { REPO } from "../scripts/paths.ts"
import { launch, sleep, until } from "./app.ts"
import { find } from "./probe.ts"
import type { Report } from "./report.ts"
import { clear, newRoot } from "./roots.ts"

const PULSE = resolve(REPO, "packages/rove-client/src/assets/pulse.wav")

// Events of one short sound, from new Audio() to its end.
const PLAY = (url: string) => `new Promise((ok) => {
  const audio = new Audio(${JSON.stringify(url)})
  const seen = []
  for (const type of ["loadedmetadata", "play", "playing", "pause", "ended", "error"])
    audio.addEventListener(type, () => seen.push(type))
  audio.volume = 0.5
  audio.addEventListener("ended", () => setTimeout(() => ok([seen.join(), audio.paused, audio.ended, audio.duration.toFixed(1)].join(" ")), 50))
  setTimeout(() => ok("never ended: " + seen.join()), 8000)
  audio.play().catch((e) => ok("refused " + e.message))
})`

export async function checkMedia(report: Report) {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (request) =>
      request.url.endsWith(".wav")
        ? new Response(Bun.file(PULSE), { headers: { "content-type": "audio/wav" } })
        : new Response("<p>", { headers: { "content-type": "text/html" } }),
  })
  const url = `http://127.0.0.1:${server.port}/pulse.wav`
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required"],
  })
  const app = await launch()
  try {
    const page = await browser.newPage()
    await page.goto(url.replace("pulse.wav", "x"))
    const theirs = await page.evaluate(PLAY(url))
    const ours = await app.ev(PLAY(url))
    report.add("media: a sound plays to its end as in Chromium", ours === theirs, `${theirs} | ${ours}`)

    for (const step of ["Settings", "Notifications", "40%", "80%"]) {
      await app.click(...((await until(step, () => app.ev(find(step)))) as [number, number]))
      await sleep(400)
    }
    const line = await until(
      "the chime",
      () => /media \d+: playing 0\.80 1\.00[\s\S]*?media \d+: ended/.exec(app.log()),
      8000,
    )
    report.add("media: picking a volume in Settings plays the chime, muted in checks", !!line)
  } catch (error) {
    report.add(
      "media",
      false,
      `${error}\n${app
        .log()
        .split("\n")
        .filter((l) => /media|error/i.test(l))
        .slice(-12)
        .join("\n")}`,
    )
  } finally {
    await app.close()
    await browser.close()
    server.stop(true)
  }
  await report.guard("media", () => checkVideo(report))
}

const centre = (selector: string) =>
  `(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return r && r.width ? [r.left + r.width / 2, r.top + r.height / 2] : null })()`

// A video and a sound file as rove-web's preview shows them, driven by their own buttons.
async function checkVideo(report: Report) {
  const root = newRoot("media")
  mkdirSync(`${root}/files`)
  const clip = `${root}/files/clip.mp4`
  const made = Bun.spawnSync(
    "ffmpeg -v error -f lavfi -i testsrc=duration=4:size=320x240:rate=30 -f lavfi -i sine=duration=4 -shortest -pix_fmt yuv420p"
      .split(" ")
      .concat(clip),
  )
  if (made.exitCode !== 0) throw new Error(`ffmpeg: ${made.stderr}`)
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response(Bun.file(clip)) })
  const app = await launch({ ROVE_MYGO_REPAINTS: "1" })
  try {
    const url = `http://127.0.0.1:${server.port}/clip.mp4`
    await app.ev(`(() => {
      const box = document.createElement("div")
      box.style.cssText = "position:fixed;left:400px;top:100px;z-index:99999;background:#000;color:#fff;display:flex;flex-direction:column;gap:8px"
      for (const tag of ["video", "audio"]) {
        const media = document.createElement(tag)
        media.setAttribute("controls", "")
        media.setAttribute("src", ${JSON.stringify(url)})
        if (tag === "audio") media.style.width = "320px"
        box.appendChild(media)
      }
      document.body.appendChild(box)
    })()`)
    const state = (tag: string) =>
      app.ev(
        `(() => { const m = document.querySelector("${tag}"), r = m.getBoundingClientRect(); return { paused: m.paused, at: m.currentTime, length: m.duration, w: Math.round(r.width), h: Math.round(r.height), vw: m.videoWidth } })()`,
      )
    await until("the video's metadata", async () => (await state("video")).vw === 320, 10_000)
    const first = await state("video")
    await until("the picture's layer", () => /media \d+: shown/.test(app.log()), 5000)
    report.add(
      "media: a video has its picture's size and length, and its own system layer",
      first.w === 320 && first.h >= 240 && Math.abs(first.length - 4) < 0.1,
      `${first.w}x${first.h} ${first.length}s`,
    )
    for (const tag of ["video", "audio"]) {
      const button = centre(`${tag} [data-media-controls] button`)
      await app.click(...((await until(`the ${tag}'s button`, () => app.ev(button))) as [number, number]))
      await until(`the ${tag} playing`, async () => (await state(tag)).at > 0.5, 8000)
      await app.click(...((await app.ev(button)) as [number, number]))
      await sleep(300)
      const stopped = await state(tag)
      await sleep(700)
      const later = await state(tag)
      report.add(
        `media: the ${tag}'s button plays and pauses it`,
        stopped.paused && later.at === stopped.at,
        `at ${later.at.toFixed(2)}s`,
      )
      const [x, y] = (await app.ev(centre(`${tag} [data-media-track]`))) as [number, number]
      await app.click(x, y)
      await sleep(500)
      const sought = (await state(tag)).at
      report.add(
        `media: a click in the middle of the ${tag}'s bar seeks there`,
        Math.abs(sought - 2) < 0.2,
        `${sought.toFixed(2)}s`,
      )
    }
    const from = app.log().length
    await sleep(31_000)
    const windows = [
      ...app
        .log()
        .slice(from)
        .matchAll(/last 10 s: (\d+) frames/g),
    ]
      .slice(1)
      .map((m) => Number(m[1]))
    report.add(
      "media: paused players draw no frames",
      windows.length > 0 && windows.every((n) => n <= 1),
      `frames per 10 s ${windows.join(",")}`,
    )
  } finally {
    await app.close()
    server.stop(true)
    clear(root)
  }
}
