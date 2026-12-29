import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { codeText } from "@sma1lboy/rove-ui/code-text.tsx"
import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { useId, useState } from "react"
import { t } from "../i18n/index.ts"
import { requestRemembered, useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { CopyButton } from "../ui/controls/copy-button.tsx"
import { CHIPS_ROW, FIELD, FIELD_LABEL, chipClass } from "../ui/controls/form.ts"
import { BRIEF, INSET_BOX } from "../ui/controls/text.ts"
import { MC_ACTIONS, MC_ADD, MC_NOTE, MC_SECTION } from "../ui/pages/machines.ts"
import { BusyDots } from "../ui/status/status-dots.tsx"
import { type ConnectStep, type MachineFix, nextKey, reasonKey } from "./machines-overview.ts"

const HOSTS_SHOWN = 12

type Doing = "check" | "trust" | MachineFix

interface Connecting {
  readonly at: string
  readonly doing: Doing | null
  readonly step?: ConnectStep
  readonly error?: string
}

export function useConnect(model: AppModel) {
  const [state, setState] = useState<Connecting | null>(null)
  const [asked, setAsked] = useState<Record<string, unknown>>({})
  const send = async (doing: Doing, at: string, args: Record<string, unknown>) => {
    setAsked(args)
    setState({ at, doing })
    try {
      /* act-ok: 3 connect dialog shows doing */
      const step = await model.client.request<ConnectStep>("machines.add", args)
      if (step.step === "added") await requestRemembered(model, "machines.list").catch(() => {})
      setState({ at, doing: null, step })
    } catch (err) {
      setState({ at, doing: null, error: err instanceof Error ? err.message : String(err) })
    }
  }
  return {
    state,
    busy: state?.doing != null,
    clear: () => setState(null),
    start: (at: string, args: Record<string, unknown>) => void send("check", at, args),
    again: () => {
      const { trust: _, fix: __, ...args } = asked
      void send("check", state?.at ?? "", args)
    },
    trust: (fingerprints: readonly string[]) =>
      void send("trust", state?.at ?? "", { ...asked, fix: undefined, trust: fingerprints }),
    fix: (id: MachineFix) => void send(id, state?.at ?? "", { ...asked, trust: undefined, fix: id }),
  }
}

export type Connect = ReturnType<typeof useConnect>

export function ConnectSteps({ connect, onStart }: { connect: Connect; onStart: (alias: string) => void }) {
  const { state } = connect
  if (!state) return null
  return (
    <Arrive fresh plain>
      <div className={`${INSET_BOX} mt-2`} data-field="machine-connect" aria-live="polite">
        {state.doing ? (
          <p className="m-0 flex items-center gap-2 text-muted-foreground">
            <BusyDots />
            {t(`machines.doing.${state.doing}`, { machine: state.at })}
          </p>
        ) : state.step ? (
          <Step connect={connect} step={state.step} onStart={onStart} />
        ) : (
          <>
            <ErrorLine>{t("machines.connectFailed", { message: state.error ?? "" })}</ErrorLine>
            <Again connect={connect} />
          </>
        )}
      </div>
    </Arrive>
  )
}

const Again = ({ connect }: { connect: Connect }) => (
  <div className={MC_ACTIONS}>
    <Button variant="link" onClick={connect.again}>
      {t("machines.checkAgain")}
    </Button>
  </div>
)

export function StepText({ step }: { step: ConnectStep }) {
  if (step.step === "added") {
    return (
      <p className="m-0 text-foreground">
        {t(step.already ? "machines.alreadyAdded" : "machines.added", { machine: step.alias })}
      </p>
    )
  }
  if (step.step === "host-key") {
    return (
      <>
        <p className="m-0 text-foreground">{t("machines.hostKey", { machine: step.target })}</p>
        <pre className={BRIEF}>{step.fingerprints.join("\n")}</pre>
        <p className={MC_NOTE}>{codeText(t("machines.hostKeyHow"))}</p>
      </>
    )
  }
  const why = reasonKey(step.reason)
  const next = nextKey(step)
  return (
    <>
      <ErrorLine>
        {step.target}: {why ? t(why) : step.reason}
      </ErrorLine>
      {next && <p className={MC_NOTE}>{codeText(t(next, { machine: step.target }))}</p>}
      {step.command && <pre className={BRIEF}>{step.command.text}</pre>}
      {step.detail && <pre className={BRIEF}>{step.detail}</pre>}
      {step.fix && (
        <>
          <p className={MC_NOTE}>{t("machines.fixRuns", { machine: step.target })}</p>
          <pre className={BRIEF}>{step.fix.runs}</pre>
        </>
      )}
    </>
  )
}

type StepProps = { connect: Connect; step: ConnectStep; onStart: (alias: string) => void }

const Step = (props: StepProps) => (
  <>
    <StepText step={props.step} />
    <div className={MC_ACTIONS}>
      <StepButtons {...props} />
    </div>
  </>
)

function StepButtons({ connect, step, onStart }: StepProps) {
  if (step.step === "added") {
    return (
      <Button tone="primary" onClick={() => onStart(step.alias)}>
        {t("machines.newHere")}
      </Button>
    )
  }
  if (step.step === "host-key") {
    return (
      <Button tone="primary" onClick={() => connect.trust(step.fingerprints)}>
        {t("machines.trust")}
      </Button>
    )
  }
  return (
    <>
      {step.fix && (
        <Button size="sm" tone="primary" onClick={() => step.fix && connect.fix(step.fix.id)}>
          {t(`machines.fix.${step.fix.id}`, { machine: step.target })}
        </Button>
      )}
      {step.reason !== "bad-address" && (
        <Button variant="link" onClick={connect.again}>
          {t("machines.checkAgain")}
        </Button>
      )}
      {step.command && (
        <CopyButton size="sm" label={t("machines.copyCommand")} text={step.command.text}>
          {t("machines.copyCommand")}
        </CopyButton>
      )}
    </>
  )
}

interface SshHost {
  readonly host: string
  readonly address?: string
}

export function AddMachine(props: {
  model: AppModel
  first: boolean
  onStart: (alias: string) => void
}) {
  const [open, setOpen] = useState(props.first)
  if (props.first && !open) setOpen(true)
  if (open) return <AddForm {...props} onClose={() => setOpen(false)} />
  return (
    <section className={MC_SECTION}>
      <Button variant="row" className={MC_ADD} onClick={() => setOpen(true)}>
        <Icon name="add" />
        {/* act-ok: 1 button text key, not a request */}
        {t("machines.add")}
      </Button>
    </section>
  )
}

export function useAddMachine(model: AppModel, wanted = true) {
  const [address, setAddress] = useState("")
  const connect = useConnect(model)
  const read = useRemembered<{ hosts: readonly SshHost[] }>(model, "machines.hosts", {}, { hold: !wanted })
  const typed = address.trim()
  const start = (target: string) => {
    setAddress(target)
    connect.start(target, { target })
  }
  return {
    address,
    typed,
    connect,
    start,
    type: (next: string) => {
      setAddress(next)
      connect.clear()
    },
    offered: (read.value?.hosts ?? [])
      .filter(({ host }) => host.toLowerCase().includes(typed.toLowerCase()))
      .slice(0, HOSTS_SHOWN),
  }
}

function AddForm(props: { model: AppModel; first: boolean; onStart: (alias: string) => void; onClose: () => void }) {
  const { address, typed, connect, start, type, offered } = useAddMachine(props.model)
  const id = useId()
  return (
    <Arrive fresh plain>
      <section className={`${MC_SECTION} gap-2 py-2`}>
        <form
          className={FIELD}
          onSubmit={(e) => {
            e.preventDefault()
            if (typed && !connect.busy) start(typed)
          }}
        >
          <label className={FIELD_LABEL} htmlFor={id}>
            {t("machines.address")}
          </label>
          <div className="flex items-center gap-2">
            <input
              id={id}
              className={INPUT}
              // biome-ignore lint/a11y/noAutofocus: the person just asked for this form
              autoFocus
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              maxLength={300}
              placeholder="me@studio.local"
              value={address}
              disabled={connect.busy}
              onChange={(e) => type(e.target.value)}
            />
            <Button
              type="submit"
              tone={connect.state ? "neutral" : "primary"}
              className="flex-none"
              busy={connect.busy}
              disabled={!typed}
            >
              {t("machines.connect")}
            </Button>
          </div>
          <p className={MC_NOTE}>{codeText(t("machines.addressHint"))}</p>
        </form>
        {!connect.state && offered.length > 0 && (
          <div className={FIELD}>
            <span className={FIELD_LABEL}>{codeText(t("machines.fromSshConfig"))}</span>
            <div className={CHIPS_ROW}>
              {offered.map(({ host, address: at }) => (
                <Button key={host} variant="row" className={chipClass()} title={at} onClick={() => start(host)}>
                  {host}
                </Button>
              ))}
            </div>
          </div>
        )}
        <ConnectSteps connect={connect} onStart={props.onStart} />
        {!props.first && (
          <div className={MC_ACTIONS}>
            <Button variant="link" disabled={connect.busy} onClick={props.onClose}>
              {t("machines.hide")}
            </Button>
          </div>
        )}
      </section>
    </Arrive>
  )
}
