import { useEffect, useRef, useState } from "react"
import {
  type Computer,
  PAIR_HASH,
  forgetComputer,
  isCurrent,
  openComputer,
  rememberComputer,
  savedComputers,
} from "./computers.ts"
import { DialogShell } from "./dialogs.tsx"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { claimPairCode } from "./pair-claim.ts"
import { relayed } from "./relay-transport.ts"
import { ShowPairCode } from "./show-pair-code.tsx"
import { useStore } from "./store.ts"
import { dialog } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { Dots } from "./ui/dots.tsx"
import { FIELD, FIELD_LABEL } from "./ui/form.ts"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { PairDigits } from "./ui/pair-digits.tsx"
import {
  COMPUTER_LIST,
  COMPUTER_NAME,
  COMPUTER_NOTE,
  COMPUTER_ROW,
  PAIR_CODE_INPUT,
  PAIR_CODE_ROW,
} from "./ui/pairing.ts"
import { HINT } from "./ui/text.ts"

export function openComputers(model: AppModel): void {
  dialog.set(<ComputersDialog model={model} />)
}

function reloadTo(hash: string): void {
  window.location.hash = hash
  window.location.reload()
}

const relayLink = (c: Computer): string =>
  `${c.server}/#${new URLSearchParams({ code: c.code, relay: c.server, token: c.token })}`

function PairByCode({ relay }: { relay: string }) {
  const [code, setCode] = useState("")
  const [status, setStatus] = useState<{ text: string; tone: "loading" | "error" } | null>(null)
  const [verify, setVerify] = useState<string | null>(null)
  const [paired, setPaired] = useState<Computer | null>(null)
  const stop = useRef<AbortController | null>(null)
  useEffect(() => () => stop.current?.abort(), [])
  const busy = status?.tone === "loading"
  const submit = () => {
    const run = new AbortController()
    stop.current = run
    void claimPairCode(relay, code, {
      say: (text, tone) => setStatus({ text, tone }),
      verify: setVerify,
      signal: run.signal,
    }).then((computer) => {
      if (!computer || run.signal.aborted) return
      if (!relayed) {
        setStatus(null)
        setPaired(computer)
        return
      }
      rememberComputer(computer)
      openComputer(computer)
      reloadTo("")
    })
  }
  if (paired) {
    return (
      <div className={COMPUTER_ROW}>
        <span className={COMPUTER_NAME}>{paired.name ?? new URL(paired.server).host}</span>
        <Button variant="filled" onClick={() => window.open(relayLink(paired), "_blank", "noopener")}>
          {t("pairing.open")}
        </Button>
      </div>
    )
  }
  return (
    <form
      className={FIELD}
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy) submit()
      }}
    >
      <label className={FIELD_LABEL} htmlFor="pair-code">
        {t("pairing.pairAnother")}
      </label>
      {verify ? (
        <PairDigits verify={verify} label={t("pairing.waitMatch")} />
      ) : (
        <div className={PAIR_CODE_ROW}>
          <input
            id="pair-code"
            className={PAIR_CODE_INPUT}
            placeholder="XXXX-XXXX"
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="characters"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <Button variant="filled" type="submit" disabled={busy || !code.trim()}>
            {t("pairing.codeSubmit")}
          </Button>
        </div>
      )}
      <p
        className={status?.tone === "error" ? "text-error" : HINT}
        role={status?.tone === "error" ? "alert" : "status"}
      >
        {status?.text ?? t("pairing.codeHint")}
        {busy && <Dots />}
      </p>
    </form>
  )
}

function ComputersDialog({ model }: { model: AppModel }) {
  useLocale()
  const hello = useStore(model.client.conn).hello
  const [list, setList] = useState(savedComputers)
  const here = hello?.name ?? hello?.host ?? t("rail.computer")
  const relay = relayed ? window.location.origin : hello?.relay
  return (
    <DialogShell title={t("pairing.computers")}>
      <div className={DIALOG_BODY}>
        {relayed ? (
          <ul className={COMPUTER_LIST}>
            {list.map((c) => (
              <li key={`${c.server} ${c.code}`} className={COMPUTER_ROW}>
                <span className={COMPUTER_NAME}>{c.name ?? new URL(c.server).host}</span>
                {isCurrent(c) ? (
                  <span className={COMPUTER_NOTE}>{t("pairing.current")}</span>
                ) : (
                  <Button
                    onClick={() => {
                      openComputer(c)
                      reloadTo("")
                    }}
                  >
                    {t("pairing.open")}
                  </Button>
                )}
                <Button
                  onClick={() => {
                    const current = isCurrent(c)
                    forgetComputer(c)
                    if (current) reloadTo(PAIR_HASH)
                    else setList(savedComputers())
                  }}
                >
                  {t("pairing.forget")}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p>{t("pairing.localBody", { computer: here })}</p>
        )}
        {relay && <PairByCode relay={relay} />}
        <ShowPairCode model={model} here={here} />
      </div>
    </DialogShell>
  )
}
