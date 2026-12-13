import { useEffect, useState } from "react"
import { storedToken } from "./auth.ts"
import { t, useLocale } from "./i18n/index.ts"
import { bridgeFetch } from "./relay-transport.ts"
import { Dots } from "./ui/dots.tsx"
import { PairDigits } from "./ui/pair-digits.tsx"
import { PAIR_VERIFY } from "./ui/pairing.ts"
import { BRACKET, CONNECT, CONNECT_CARD, WORDMARK } from "./ui/shell.ts"
import { HINT, KICKER } from "./ui/text.ts"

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
        <span className={WORDMARK}>
          <span className={BRACKET}>[</span> rove <span className={BRACKET}>]</span>
        </span>
        <h1 className={`${KICKER} text-muted-foreground`}>
          {t("pairing.waitTitle")} <Dots />
        </h1>
        <p className="text-muted-foreground">
          {t("pairing.waitBody", { computer: wait.computer ?? t("rail.computer") })}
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
