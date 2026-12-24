import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { type ReactNode, useState } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { useCopied } from "../ui/controls/copy-button.tsx"
import { PhoneConnectorActionRow } from "../ui/pages/connectors-phone.tsx"
import { MCP_FORM, MCP_NOTE, MCP_RULE, MCP_STEPS } from "../ui/pages/machines.ts"
import { BusyDots } from "../ui/status/status-dots.tsx"
import { type Connect, StepText } from "./machine-connect.tsx"
import { useRename } from "./machine-work.ts"
import type { MachineRow } from "./machines-view.tsx"

export function ActionRow(props: {
  tone?: "accent" | "danger" | "ink"
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <>
      <hr className={MCP_RULE} />
      <PhoneConnectorActionRow {...props} />
    </>
  )
}

export function Grow({ fresh = true, children }: { fresh?: boolean; children: ReactNode }) {
  const [moves] = useState(fresh)
  return (
    <Arrive fresh={moves} plain leave={() => true}>
      {children}
    </Arrive>
  )
}

export function RowNote({ fresh, tone, children }: { fresh?: boolean; tone?: string; children: ReactNode }) {
  return (
    <Grow fresh={fresh}>
      <p className={`${MCP_NOTE} ${tone ?? "text-muted-foreground"}`}>{children}</p>
    </Grow>
  )
}

function CopyRow({ text }: { text: string }) {
  const { done, copy } = useCopied()
  return (
    <ActionRow onClick={() => void copy(text)}>
      <span aria-live="polite">{done ? t("menu.copyDone") : t("machines.copyCommand")}</span>
    </ActionRow>
  )
}

export function ConnectPhone(props: { connect: Connect; hidden?: boolean; onStart: (alias: string) => void }) {
  const { connect, onStart } = props
  const state = props.hidden ? null : connect.state
  const step = state?.step
  const failed = step?.step === "failed" ? step : null
  const phase = state?.doing ?? (failed ? `failed-${failed.reason}` : (step?.step ?? "error"))
  return (
    <div data-field="machine-connect" aria-live="polite">
      {state && (
        <Grow key={phase}>
          <div className={MCP_STEPS}>
            {state.doing ? (
              <p className="m-0 flex items-center gap-2 text-muted-foreground">
                <BusyDots />
                {t(`machines.doing.${state.doing}`, { machine: state.at })}
              </p>
            ) : step ? (
              <StepText step={step} />
            ) : (
              <ErrorLine>{t("machines.connectFailed", { message: state.error ?? "" })}</ErrorLine>
            )}
          </div>
          {step?.step === "added" && (
            <ActionRow tone="accent" onClick={() => onStart(step.alias)}>
              {t("machines.newHere")}
            </ActionRow>
          )}
          {step?.step === "host-key" && (
            <ActionRow tone="accent" onClick={() => connect.trust(step.fingerprints)}>
              {t("machines.trust")}
            </ActionRow>
          )}
          {failed?.fix && (
            <ActionRow tone="accent" onClick={() => failed.fix && connect.fix(failed.fix.id)}>
              {t(`machines.fix.${failed.fix.id}`, { machine: failed.target })}
            </ActionRow>
          )}
          {failed?.command && <CopyRow text={failed.command.text} />}
          {!state.doing && (!step || (failed && failed.reason !== "bad-address")) && (
            <ActionRow tone={failed?.fix ? "ink" : "accent"} onClick={connect.again}>
              {t("machines.checkAgain")}
            </ActionRow>
          )}
        </Grow>
      )}
    </div>
  )
}

export function RenameRow({ model, row, onClose }: { model: AppModel; row: MachineRow; onClose: () => void }) {
  const { name, setName, busy, error, save } = useRename(model, row, onClose)
  return (
    <Grow>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <div className={MCP_FORM}>
          <input
            className={INPUT}
            // biome-ignore lint/a11y/noAutofocus: the person just pressed Rename
            autoFocus
            aria-label={t("machines.name")}
            placeholder={row.alias}
            enterKeyHint="done"
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <ErrorLine>{error}</ErrorLine>
        </div>
        <ActionRow tone="accent" disabled={busy} onClick={() => void save()}>
          {t("machines.save")}
        </ActionRow>
        <ActionRow onClick={onClose}>{t("dialog.cancel")}</ActionRow>
      </form>
    </Grow>
  )
}
