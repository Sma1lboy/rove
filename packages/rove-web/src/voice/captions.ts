/**
 * The phone's own speech recognizer (Web Speech: Siri's on iOS) as a held take's live captions. It only draws the text
 * while the finger is down; what is sent is still the computer's transcript of the recorded audio.
 */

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

/** Set once a recognizer took the microphone from the recording: this device keeps the computer's captions. */
const OFF_KEY = "rove.voice.nativeCaptions.off.v2"

/** Settles when the last recognizer has really ended: iOS gives the microphone back only then. Null once it has. */
let gone: Promise<void> | null = null

/** Null when no recognizer holds the microphone; else waits for it to let go, at most `ms` (an `onend` that never comes). */
export function captionsGone(ms = 1000): Promise<void> | null {
  return gone && Promise.race([gone, new Promise<void>((resolve) => setTimeout(resolve, ms))])
}

export interface Captions {
  /** Ends it. `forever`: never start one on this device again. */
  stop(forever?: boolean): void
}

/** Null where there is no recognizer (or it was turned off here); `onEnd` fires once if it stops on its own. */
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
  // Refused (no permission, the iPhone app without the usage string), or iOS ending it after a pause.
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
