import { codeText } from "@sma1lboy/rove-ui/code-text.tsx"
import { DIALOG_TITLE } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { PairDigits } from "@sma1lboy/rove-ui/pair-digits.tsx"
import { useEffect, useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { RoveWordmark } from "../ui/brand/rove-mark.tsx"
import { HINT } from "../ui/controls/text.ts"
import { PAIR_VERIFY } from "../ui/pages/pairing.ts"
import { CONNECT, CONNECT_CARD } from "../ui/shell/shell.ts"
import { storedToken } from "./auth.ts"
import { bridgeFetch } from "./relay-transport.ts"

const POLL_MS = 2000
const FIRST_ASK_MS = 1200

export interface PairWait {
  readonly state: "pending" | "approved" | "unknown"
  readonly verify?: string
  readonly computer?: string
}

export async function askToPair(): Promise<PairWait> {
  const token = storedToken()
  if (!token) return { state: "unknown" }
  try {
    const res = await bridgeFetch("/pair/hello", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ userAgent: navigator.userAgent }),
    })
    const body = (await res.json()) as PairWait
    return body.state === "pending" || body.state === "approved" ? body : { state: "unknown" }
  } catch {
    return { state: "unknown" }
  }
}

export function usePairWait(stuck: boolean): PairWait | null {
  const [wait, setWait] = useState<PairWait | null>(null)
  const pending = wait?.state === "pending"
  const asked = wait !== null
  useEffect(() => {
    if (!stuck || (asked && !pending)) return
    const ask = () =>
      void askToPair().then((next) => {
        if (pending && next.state !== "pending") window.location.reload()
        else setWait(next)
      })
    const id = pending ? window.setInterval(ask, POLL_MS) : window.setTimeout(ask, FIRST_ASK_MS)
    return () => (pending ? window.clearInterval(id) : window.clearTimeout(id))
  }, [stuck, asked, pending])
  return wait
}

export function PairWaitScreen({ wait }: { wait: PairWait }) {
  useLocale()
  return (
    <div className={CONNECT}>
      <div className={CONNECT_CARD}>
        <RoveWordmark size={32} />
        <h1 className={DIALOG_TITLE}>
          {t("pairing.waitTitle")} <Dots />
        </h1>
        <p className="text-muted-foreground">
          {codeText(t("pairing.waitBody", { computer: wait.computer ?? t("rail.computer") }))}
        </p>
        {wait.verify && (
          <div className={PAIR_VERIFY}>
            <PairDigits verify={wait.verify} label={t("pairing.waitMatch")} />
            <span className={HINT}>{t("pairing.waitMatch")}</span>
          </div>
        )}
      </div>
    </div>
  )
}
