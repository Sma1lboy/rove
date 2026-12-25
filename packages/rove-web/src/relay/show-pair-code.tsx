import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useState } from "react"
import { t } from "../i18n/index.ts"
import { requireChunk } from "../lib/chunk-load.ts"
import type { AppModel } from "../model.ts"
import { FIELD, FIELD_LABEL } from "../ui/controls/form.ts"
import { ON_WHITE } from "../ui/media.ts"
import { PAIR_SHORT_CODE } from "../ui/pages/pairing.ts"

interface Pairing {
  readonly code?: string
  readonly server?: string
  readonly link: string
}

interface PairingWithQr extends Pairing {
  readonly qr: string
}

export function ShowPairCode({ model }: { model: AppModel }) {
  const [state, setState] = useState<"idle" | "making" | PairingWithQr | { error: string }>("idle")
  const show = () => {
    setState("making")
    Promise.all([model.client.request<Pairing>("phone.pair"), requireChunk(import("uqr"))]).then(
      ([pairing, { renderSVG }]) =>
        setState({
          ...pairing,
          qr: `data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(pairing.link, { blackColor: "#000", whiteColor: "#fff" }))}`,
        }),
      (err) => setState({ error: errorText(err) }),
    )
  }
  const pairing = typeof state === "object" && "link" in state ? state : null
  return (
    <div className={`${FIELD} border-t-hairline border-t-line pt-3`}>
      <div className="flex min-w-0 items-center justify-between gap-3">
        <span className={FIELD_LABEL}>{t("pairing.showLabel")}</span>
        {!pairing && (
          <Button className="flex-none" disabled={state === "making"} onClick={show}>
            {t("settings.connectors.phoneShow")}
            {state === "making" && <Dots />}
          </Button>
        )}
      </div>
      {pairing && (
        <div className="flex flex-wrap items-start gap-4">
          <img
            className={`size-32 flex-none rounded-item p-1.5 ${ON_WHITE}`}
            alt={t("settings.connectors.phoneQrAlt")}
            src={pairing.qr}
          />
          <div className="flex min-w-0 flex-1 flex-col gap-2 text-meta text-muted-foreground">
            {pairing.code && (
              <p className="flex flex-col gap-0.5">
                <span>
                  {t("settings.connectors.phoneCode", { host: pairing.server ? new URL(pairing.server).host : "" })}
                </span>
                <span className={PAIR_SHORT_CODE}>
                  {pairing.code.slice(0, 4)}-{pairing.code.slice(4)}
                </span>
              </p>
            )}
          </div>
        </div>
      )}
      {typeof state === "object" && "error" in state && (
        <ErrorLine>{t("settings.connectors.phoneFailed", { error: state.error })}</ErrorLine>
      )}
    </div>
  )
}
