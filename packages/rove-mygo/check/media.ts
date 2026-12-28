import { resolve } from "node:path"
import { chromium } from "playwright-core"
import { REPO } from "../scripts/paths.ts"
import { launch, sleep, until } from "./app.ts"
import { find } from "./probe.ts"
import type { Report } from "./report.ts"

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
}
