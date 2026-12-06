import { useState } from "react"
import { renderSVG } from "uqr"
import { errorText } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { Button } from "./ui/button.tsx"
import { Dots } from "./ui/dots.tsx"
import { FIELD, FIELD_LABEL } from "./ui/form.ts"
import { PAIR_SHORT_CODE } from "./ui/pairing.ts"
import { HINT } from "./ui/text.ts"

interface Pairing {
  readonly code?: string
  readonly server?: string
  readonly link: string
}

export function ShowPairCode({ model, here }: { model: AppModel; here: string }) {
  const [state, setState] = useState<"idle" | "making" | Pairing | { error: string }>("idle")
  const show = () => {
    setState("making")
    model.client.request<Pairing>("phone.pair").then(setState, (err) => setState({ error: errorText(err) }))
  }
  const pairing = typeof state === "object" && "link" in state ? state : null
  return (
    <div className={`${FIELD} border-t-hairline border-t-line pt-3`}>
      <span className={FIELD_LABEL}>{t("pairing.showLabel", { computer: here })}</span>
      {pairing ? (
        <div className="flex flex-wrap items-start gap-4">
          <img
            className="size-32 flex-none rounded-sm bg-white p-1.5"
            alt={t("settings.connectors.phoneQrAlt")}
            src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(pairing.link, { blackColor: "#000", whiteColor: "#fff" }))}`}
          />
          <div className="flex min-w-0 flex-1 flex-col gap-2 text-meta text-muted">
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
            <p>{t("settings.connectors.phoneSecret")}</p>
          </div>
        </div>
      ) : (
        <div className="flex min-w-0 items-center justify-between gap-3">
          <p className={HINT}>{t("pairing.showHint")}</p>
          <Button className="flex-none" disabled={state === "making"} onClick={show}>
            {t("settings.connectors.phoneShow")}
            {state === "making" && <Dots />}
          </Button>
        </div>
      )}
      {typeof state === "object" && "error" in state && (
        <p className="text-error" role="alert">
          {t("settings.connectors.phoneFailed", { error: state.error })}
        </p>
      )}
    </div>
  )
}
