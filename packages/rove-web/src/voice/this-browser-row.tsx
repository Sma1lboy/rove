import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { SETTINGS_VALUE } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { Row } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useEffect, useState } from "react"
import { t } from "../i18n/index.ts"
import { isTouch } from "../keys/key-hints.ts"
import { useStore } from "../store.ts"
import { Choice } from "../ui/controls/settings-rows.tsx"
import { DEFAULT_DICTATE_CODE, dictateCode, keyName, recordingKey, setDictateCode } from "./dictate-key.ts"
import {
  type BrowserDictation,
  browserDictation,
  browserMic,
  canRecord,
  setBrowserDictation,
  setBrowserMic,
} from "./this-browser.ts"

function why(here: BrowserDictation, available: boolean, key: string): string {
  if (here === "off") return t("voice.browser.why.off")
  if (!canRecord()) return t("voice.browser.why.insecure")
  if (!available) return t("voice.browser.why.noService")
  if (here === "auto" && isTouch()) return t("voice.browser.why.touch")
  return t("voice.browser.why.ready", { key })
}

function useMics(): readonly MediaDeviceInfo[] {
  const [mics, setMics] = useState<readonly MediaDeviceInfo[]>([])
  useEffect(() => {
    const media = navigator.mediaDevices
    if (!media?.enumerateDevices) return
    const load = () =>
      void media.enumerateDevices().then((all) => setMics(all.filter((d) => d.kind === "audioinput" && d.deviceId)))
    load()
    media.addEventListener("devicechange", load)
    return () => media.removeEventListener("devicechange", load)
  }, [])
  return mics.filter((d) => d.deviceId !== "default")
}

function MicRow() {
  const chosen = useStore(browserMic)
  const mics = useMics()
  const unnamed = mics.some((d) => !d.label)
  const picks = [
    { value: "", label: t("voice.mic.default") },
    ...mics.map((d, i) => ({ value: d.deviceId, label: d.label || t("voice.mic.unnamed", { n: i + 1 }) })),
  ]
  if (chosen && !picks.some((p) => p.value === chosen))
    picks.push({ value: chosen, label: t("voice.mic.unnamed", { n: picks.length }) })
  return (
    <Choice
      settingId="voice.mic"
      label={t("voice.mic.label")}
      hint={unnamed ? `${t("voice.mic.hint")} ${t("voice.mic.unnamedHint")}` : t("voice.mic.hint")}
      value={chosen}
      picks={picks}
      onPick={setBrowserMic}
    />
  )
}

function KeyRow() {
  const code = useStore(dictateCode)
  const listening = useStore(recordingKey)
  useEffect(() => {
    if (!listening) return
    let last = ""
    const swallow = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    const onDown = (e: KeyboardEvent) => {
      swallow(e)
      if (e.code === "Escape") return recordingKey.set(false)
      last = e.code
    }
    const onUp = (e: KeyboardEvent) => {
      swallow(e)
      if (!last) return
      setDictateCode(last)
      recordingKey.set(false)
    }
    const stop = () => recordingKey.set(false)
    window.addEventListener("keydown", onDown, true)
    window.addEventListener("keyup", onUp, true)
    window.addEventListener("blur", stop)
    return () => {
      window.removeEventListener("keydown", onDown, true)
      window.removeEventListener("keyup", onUp, true)
      window.removeEventListener("blur", stop)
      recordingKey.set(false)
    }
  }, [listening])
  return (
    <Row settingId="voice.key" label={t("voice.key.label")} hint={t("voice.key.hint")}>
      <span className={SETTINGS_VALUE}>{listening ? t("voice.key.press") : keyName(code)}</span>
      {!listening && code !== DEFAULT_DICTATE_CODE && (
        <Button variant="link" onClick={() => setDictateCode(DEFAULT_DICTATE_CODE)}>
          {t("voice.key.reset")}
        </Button>
      )}
      {!listening && <Button onClick={() => recordingKey.set(true)}>{t("voice.key.set")}</Button>}
    </Row>
  )
}

export function ThisBrowserRow({ available }: { available: boolean }) {
  const here = useStore(browserDictation)
  const key = keyName(useStore(dictateCode))
  return (
    <>
      <Choice
        settingId="voice.thisBrowser"
        label={t("voice.browser.label")}
        hint={why(here, available, key)}
        value={here}
        picks={(["auto", "on", "off"] as const).map((value) => ({ value, label: t(`voice.browser.${value}`) }))}
        onPick={setBrowserDictation}
      />
      {here !== "off" && canRecord() && (
        <>
          <MicRow />
          <KeyRow />
        </>
      )}
    </>
  )
}
