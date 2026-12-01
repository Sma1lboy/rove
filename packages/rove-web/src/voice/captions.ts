interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
  start(): void
  abort(): void
}

const OFF_KEY = "rove.voice.nativeCaptions.off.v2"

let gone: Promise<void> | null = null

export function captionsGone(ms = 1000): Promise<void> | null {
  return gone && Promise.race([gone, new Promise<void>((resolve) => setTimeout(resolve, ms))])
}

export interface Captions {
  stop(forever?: boolean): void
}

export function startCaptions(onText: (text: string) => void, onEnd: () => void): Captions | null {
  const Ctor = (Reflect.get(globalThis, "SpeechRecognition") ?? Reflect.get(globalThis, "webkitSpeechRecognition")) as
    | (new () => Recognition)
    | undefined
  if (!Ctor || localStorage.getItem(OFF_KEY)) return null
  const rec = new Ctor()
  rec.lang = navigator.language
  rec.continuous = true
  rec.interimResults = true
  let over = false
  const end = () => {
    if (over) return
    over = true
    onEnd()
  }
  rec.onresult = (e) => {
    let text = ""
    for (let i = 0; i < e.results.length; i++) text += e.results[i]?.[0]?.transcript ?? ""
    if (!over) onText(text.trim())
  }
  let ended = () => {}
  const mine: Promise<void> = new Promise((resolve) => {
    ended = () => {
      if (gone === mine) gone = null
      resolve()
    }
  })
  gone = mine
  rec.onerror = end
  rec.onend = () => {
    ended()
    end()
  }
  try {
    rec.start()
  } catch {
    ended()
    return null
  }
  return {
    stop(forever = false) {
      over = true
      if (forever) localStorage.setItem(OFF_KEY, "1")
      rec.abort()
    },
  }
}
