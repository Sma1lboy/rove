import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { codeText } from "@sma1lboy/rove-ui/code-text.tsx"
import { ACTIONS, DIALOG_TITLE, INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { RoveWordmark } from "../ui/brand/rove-mark.tsx"
import { CONNECT, CONNECT_CARD } from "../ui/shell/shell.ts"
import { type LoginOutcome, submitPassword } from "./login.ts"

function message(outcome: LoginOutcome | null): string | null {
  if (!outcome) return null
  switch (outcome.kind) {
    case "ok":
      return null
    case "wrong":
      return t("login.wrong")
    case "locked":
      return t("login.locked", { minutes: outcome.minutes })
    case "lockedHost":
      return t("login.lockedHost")
    case "unreachable":
      return t("login.unreachable")
  }
}

export function LoginScreen() {
  useLocale()
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<LoginOutcome | null>(null)
  const error = message(outcome)
  return (
    <div className={CONNECT}>
      <form
        className={CONNECT_CARD}
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy || !password) return
          setBusy(true)
          const next = await submitPassword(password)
          if (next.kind === "ok") {
            window.location.reload()
            return
          }
          setPassword("")
          setOutcome(next)
          setBusy(false)
        }}
      >
        <RoveWordmark size={32} />
        <h1 className={DIALOG_TITLE}>{t("login.title")}</h1>
        <p className="text-muted-foreground">{t("login.body")}</p>
        <input
          className={INPUT}
          type="password"
          autoComplete="current-password"
          aria-label={t("login.field")}
          placeholder={t("login.field")}
          // biome-ignore lint/a11y/noAutofocus: the only control on the page
          autoFocus
          value={password}
          disabled={busy}
          onChange={(e) => {
            setPassword(e.target.value)
            setOutcome(null)
          }}
        />
        {error && (
          <p className="text-error" role="alert">
            {codeText(error)}
          </p>
        )}
        <div className={ACTIONS}>
          <Button type="submit" tone="primary" disabled={busy || !password}>
            {busy ? t("login.checking") : t("login.submit")}
          </Button>
        </div>
      </form>
    </div>
  )
}
