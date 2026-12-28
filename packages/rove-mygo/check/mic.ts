import { launch, sleep, until } from "./app.ts"
import { find } from "./probe.ts"
import type { Report } from "./report.ts"

const HEARD = "words from the fake microphone"

const VOICE = `(() => {
  const demo = globalThis.__roveDemo
  demo.put("voice.status", { ...demo.answer("voice.status"), available: true })
  demo.put("voice.transcribe", { text: ${JSON.stringify(HEARD)}, seconds: 1, ms: 1 })
  // The page asks voice.status once per connection, so it gets a new one.
  demo.drop()
  return true
})()`

export async function checkMic(report: Report) {
  const app = await launch()
  const press = async (text: string) =>
    app.click(...((await until(text, () => app.ev(find(text)), 8000)) as [number, number]))
  try {
    await app.ev(VOICE)
    await press("New session")
    await press("Say")
    await sleep(1200)
    const running = await app.ev(
      `document.querySelector("[data-recording]")?.getAttribute("aria-label") ?? ""`,
    )
    report.add("mic: the dictation button records and counts", /^Stop 0:0[1-9]$/.test(running), running)
    await app.click(
      ...((await app.ev(`(() => {
        const r = document.querySelector("[data-recording]").getBoundingClientRect()
        return [r.left + r.width / 2, r.top + r.height / 2]
      })()`)) as [number, number]),
    )
    const said = await until(
      "the transcript in the box",
      () => app.ev(`[...document.querySelectorAll("textarea")].some((t) => t.value.includes(${JSON.stringify(HEARD)}))`),
      8000,
    )
    report.add("mic: what was heard lands in the box", !!said)
    const stopped = await until("the microphone to close", () => /mic \d+: stop/.test(app.log()), 4000)
    report.add("mic: stopping closes the microphone", !!stopped)
  } catch (error) {
    report.add(
      "mic",
      false,
      `${error}\n${app
        .log()
        .split("\n")
        .filter((l) => /mic|error/i.test(l))
        .slice(-12)
        .join("\n")}`,
    )
  } finally {
    await app.close()
  }
}
