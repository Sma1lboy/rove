import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { PairDigits } from "@sma1lboy/rove-ui/pair-digits.tsx"
import { useEffect, useRef, useState } from "react"
import { forgetLastWords } from "../editor/drafts/last-words.ts"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { claimPairCode } from "../relay/pair-claim.ts"
import { forgetPairingCaches } from "../relay/relay-cache.ts"
import { relayed } from "../relay/relay-transport.ts"
import { ShowPairCode } from "../relay/show-pair-code.tsx"
import { useStore } from "../store.ts"
import { dialog } from "../ui.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { FIELD, FIELD_LABEL } from "../ui/controls/form.ts"
import { MoreButton } from "../ui/controls/more-button.tsx"
import { HINT } from "../ui/controls/text.ts"
import {
  COMPUTER_LIST,
  COMPUTER_NAME,
  COMPUTER_NOTE,
  COMPUTER_ROW,
  PAIR_CODE_INPUT,
  PAIR_CODE_ROW,
} from "../ui/pages/pairing.ts"
import { forgetPages } from "../unsent/pages.ts"
import {
  type Computer,
  PAIR_HASH,
  forgetComputer,
  isCurrent,
  openComputer,
  rememberComputer,
  savedComputers,
} from "./computers.ts"

export function openComputers(model: AppModel): void {
  dialog.set(<ComputersDialog model={model} />)
}

function reloadTo(hash: string): void {
  window.location.hash = hash
  window.location.reload()
}

const relayLink = (c: Computer): string =>
  `${c.server}/#${new URLSearchParams({ code: c.code, relay: c.server, token: c.token })}`

function openElsewhere(c: Computer): void {
  const desktop = window.roveDesktop?.computers?.open
  if (desktop) void desktop(relayLink(c))
  else window.open(relayLink(c), "_blank", "noopener")
}

interface Paired {
  readonly computers: Computer[]
}

function PairByCode({ relay, onPaired }: { relay: string; onPaired: (computer: Computer) => void }) {
  const [code, setCode] = useState("")
  const [status, setStatus] = useState<{ text: string; tone: "loading" | "error" } | null>(null)
  const [verify, setVerify] = useState<string | null>(null)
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
        setCode("")
        onPaired(computer)
        return
      }
      rememberComputer(computer)
      openComputer(computer)
      reloadTo("")
    })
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
          <Button tone="primary" type="submit" busy={busy} disabled={!code.trim()}>
            {t("pairing.codeSubmit")}
          </Button>
        </div>
      )}
      {status &&
        (status.tone === "error" ? (
          <ErrorLine>{status.text}</ErrorLine>
        ) : (
          <output className={`block ${HINT}`}>
            {status.text}
            {busy && <Dots />}
          </output>
        ))}
    </form>
  )
}

function ComputersDialog({ model }: { model: AppModel }) {
  useLocale()
  const hello = useStore(model.client.conn).hello
  const [list, setList] = useState(relayed ? savedComputers : [])
  const [forgetting, setForgetting] = useState<string | null>(null)
  const relay = relayed ? window.location.origin : hello?.relay
  const home = relayed ? window.roveDesktop?.computers?.home : undefined
  const { client } = model
  const kept = (ask: Promise<Paired>, otherwise: (old: Computer[]) => Computer[] = (old) => old) =>
    void ask.then(
      (reply) => setList(reply.computers),
      () => setList(otherwise),
    )
  const forget = (c: Computer) => {
    /* act-ok: 3 forget waits on the reply */
    if (!relayed) return kept(client.request<Paired>("computers.forget", { server: c.server, code: c.code }))
    const current = isCurrent(c)
    forgetPages(c)
    forgetLastWords(c)
    forgetComputer(c)
    if (!current) setList(savedComputers())
    void forgetPairingCaches(c.code).then(() => current && reloadTo(PAIR_HASH))
  }
  useEffect(() => {
    if (relayed) return
    void client.request<Paired>("computers.list").then(
      (reply) => setList(reply.computers),
      () => setList([]),
    )
  }, [client])
  return (
    <DialogShell title={t("pairing.computers")}>
      <div className={DIALOG_BODY}>
        {(list.length > 0 || home) && (
          <ul className={COMPUTER_LIST}>
            {home && (
              <li className={COMPUTER_ROW}>
                <span className={COMPUTER_NAME}>{t("pairing.thisComputer")}</span>
                <Button variant="link" onClick={() => void home()}>
                  {t("pairing.open")}
                </Button>
              </li>
            )}
            {list.map((c) => {
              const key = `${c.server} ${c.code}`
              const name = c.name ?? new URL(c.server).host
              return (
                <li key={key}>
                  <div className={COMPUTER_ROW}>
                    <span className={COMPUTER_NAME}>{name}</span>
                    {relayed && isCurrent(c) ? (
                      <span className={COMPUTER_NOTE}>{t("pairing.current")}</span>
                    ) : (
                      <Button
                        variant="link"
                        onClick={() => {
                          if (!relayed) return openElsewhere(c)
                          openComputer(c)
                          reloadTo("")
                        }}
                      >
                        {t("pairing.open")}
                      </Button>
                    )}
                    <MoreButton
                      label={t("pairing.moreFor", { name })}
                      items={[{ label: t("pairing.forget"), danger: true, run: () => setForgetting(key) }]}
                    />
                  </div>
                  {forgetting === key && (
                    <div className="pb-2">
                      <ConfirmInline
                        title={t("pairing.forgetTitle", { name })}
                        body={t("pairing.forgetBody")}
                        action={t("pairing.forget")}
                        onCancel={() => setForgetting(null)}
                        onConfirm={() => {
                          setForgetting(null)
                          forget(c)
                        }}
                      />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {relay && (
          <PairByCode
            relay={relay}
            /* act-ok: 3 pair dialog waits on the reply */
            onPaired={(c) => kept(client.request<Paired>("computers.remember", { ...c }), (old) => [...old, c])}
          />
        )}
        <ShowPairCode model={model} />
      </div>
    </DialogShell>
  )
}
