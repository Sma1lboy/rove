import { prefsStore } from "../../settings/prefs.ts"

function codexFills() {
  const fills = new Map<string, string>()
  function add(hex: string | undefined) {
    if (!hex || !/^#[\da-f]{6}$/i.test(hex)) return
    const rgb = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16))
    const light = rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722 > 127.5
    const blend = (amount: number) => rgb.map((c) => Math.floor(c + ((light ? 0 : 255) - c) * amount)).join(";")
    fills.set(blend(light ? 0.02 : 0.16), "233")
    fills.set(blend(light ? 0.04 : 0.12), "234")
  }
  add("#141413")
  add("#faf9f5")
  for (const theme of prefsStore.get().themes) {
    add(theme.dark.background)
    add(theme.light.background)
  }
  return fills
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const background = /(^|;)48;2;(\d+;\d+;\d+)(?=;|$)/g

export function terminalFills(protocol?: string): (data: Uint8Array, reset?: boolean) => Uint8Array {
  if (protocol !== "codex") return (data) => data
  const fills = codexFills()
  let pending: Uint8Array | undefined
  return (chunk, reset) => {
    let data = chunk
    if (pending && !reset) {
      const joined = new Uint8Array(pending.length + data.length)
      joined.set(pending)
      joined.set(data, pending.length)
      data = joined
    }
    pending = undefined
    let out: Uint8Array | undefined
    let start = 0
    let written = 0
    for (let i = data.indexOf(27); i >= 0; i = data.indexOf(27, i + 1)) {
      if (i + 1 < data.length && data[i + 1] !== 91) continue
      let end = i + 2
      while (end < data.length && data[end] >= 48 && data[end] <= 59 && end - i < 128) end++
      if (end >= data.length && end - i < 128) {
        pending = data.slice(i)
        data = data.subarray(0, i)
        break
      }
      if (data[end] !== 109 || end - i < 12) continue
      const params = decoder.decode(data.subarray(i + 2, end))
      const next = params.replace(background, (match, sep, rgb) => {
        const index = fills.get(rgb)
        return index ? `${sep}48;5;${index}` : match
      })
      if (next === params) continue
      out ??= new Uint8Array(data.length)
      out.set(data.subarray(start, i + 2), written)
      written += i + 2 - start
      written += encoder.encodeInto(next, out.subarray(written)).written
      start = end
    }
    if (!out) return data
    out.set(data.subarray(start), written)
    return out.subarray(0, written + data.length - start)
  }
}

export function engineFills(protocol?: string) {
  let codex = protocol === "codex"
  let paint = terminalFills(protocol)
  return {
    paint: (data: Uint8Array, reset?: boolean) => paint(data, reset),
    follow(next?: string): boolean {
      if ((next === "codex") === codex) return false
      codex = !codex
      paint = terminalFills(next)
      return true
    },
  }
}
