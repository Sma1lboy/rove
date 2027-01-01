import type { ConnectorHealth } from "@sma1lboy/rove-core/connectors/health.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { FACTS, Fact } from "@sma1lboy/rove-ui/facts.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { PhoneFact, PhoneGroup } from "@sma1lboy/rove-ui/phone.tsx"
import { SETTINGS_NOTE } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { type ReactNode, useEffect, useState } from "react"
import { connectorBotName, connectorBots } from "../bots/bot-directory.ts"
import { chatHealth } from "../connectors/chat-health.ts"
import { handConnector } from "../connectors/connector-handoff.tsx"
import { t } from "../i18n/index.ts"
import { requestRemembered, useLastReply } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { type InlineCommit, inlineEditKeyDown } from "../terminal/composer/ime.ts"
import { page, toast } from "../ui.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { useInlineSave } from "../ui/controls/inline-save.ts"
import { MoreButton } from "../ui/controls/more-button.tsx"
import { Select } from "../ui/controls/select.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import {
  PhoneConnectorActionRow,
  PhoneConnectorHeader,
  PhoneConnectorInlineEdit,
  PhoneConnectorLink,
  PhoneConnectorStackRow,
} from "../ui/pages/connectors-phone.tsx"
import { CONNECTOR_ACTIONS } from "../ui/pages/connectors.ts"
import { bentoCardClass } from "../ui/pages/settings.ts"
import { CardFold } from "../ui/pages/showcase.tsx"
import { TONE } from "../ui/status/tone.ts"

const c = (key: string, params?: Record<string, string | number>): string => t(`settings.connectors.${key}`, params)

export interface ChatStatus {
  readonly id: string
  readonly connectable?: boolean
  readonly connected: boolean
  readonly health?: ConnectorHealth
  readonly since?: string
  readonly account?: string
  readonly owner?: string
  readonly botTaskId?: string
  readonly botName?: string
  readonly allow?: readonly string[]
  readonly tone?: string
}

const CHAT: Readonly<Record<string, { readonly copy: string; readonly command: string }>> = {
  weixin: { copy: "weixin", command: "rove weixin login" },
  lark: { copy: "lark", command: "rove lark connect" },
}

export function ChatMark({ id, className = "size-7" }: { id: string; className?: string }) {
  return (
    <svg className={`${className} flex-none`} viewBox="0 0 16 16" aria-hidden="true">
      {id === "lark" ? (
        <path
          fill="currentColor"
          d="M14.6 1.6 1.5 7.2c-.5.2-.5.9 0 1.1l3.4 1.3 1.3 3.9c.2.5.8.6 1.1.2l1.9-2.1 3.3 2.4c.4.3 1 .1 1.1-.4l2-11.2c.1-.5-.5-1-1-.8ZM6 9.3l6.2-5.1-4.8 6-.4 2.1L6 9.3Z"
        />
      ) : (
        <path
          fill="currentColor"
          d="M6 2C3.2 2 1 3.9 1 6.2c0 1.3.7 2.5 1.8 3.2L2.3 11l1.9-1c.6.2 1.2.3 1.8.3h.3A3.6 3.6 0 0 1 6.2 9c0-2.2 2-3.9 4.5-3.9h.2C10.4 3.3 8.4 2 6 2Zm4.7 3.9c-2.1 0-3.7 1.4-3.7 3.1s1.6 3.1 3.7 3.1c.5 0 .9-.1 1.3-.2l1.5.8-.4-1.3c.8-.6 1.3-1.4 1.3-2.4 0-1.7-1.6-3.1-3.7-3.1Z"
        />
      )}
    </svg>
  )
}

function InlineEdit(props: {
  initial: string
  placeholder?: string
  onCommit: InlineCommit
  onDone: () => void
}) {
  const [value, setValue] = useState(props.initial)
  const { save, pending, refused } = useInlineSave(props.onCommit)
  return (
    <input
      // biome-ignore lint/a11y/noAutofocus: opened by the click that asked for it
      autoFocus
      className={`${INPUT} min-w-0 flex-1 py-0`}
      placeholder={props.placeholder}
      value={value}
      spellCheck={false}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => inlineEditKeyDown(e, value, save, props.onDone)}
      onBlur={() => {
        if (!pending.current && !refused.current) props.onDone()
      }}
    />
  )
}

function BotPick(props: { model: AppModel; row: ChatStatus; onPick: (taskId: string | null) => unknown }) {
  const bots = connectorBots(useStore(props.model.tasks), props.row)
  return (
    <Select
      label={c("chatAnswers")}
      value={props.row.botTaskId ?? ""}
      picks={[{ value: "", label: c("chatNoBot") }, ...bots]}
      onPick={(id) => props.onPick(id || null)}
    />
  )
}

function ChatCard({
  model,
  row,
  reload,
  example,
}: { model: AppModel; row: ChatStatus; reload: () => Promise<void>; example?: ReactNode }) {
  const narrow = useNarrow()
  const { client } = model
  const meta = CHAT[row.id] as { copy: string; command: string }
  const health = chatHealth(row)
  const healthTone = health?.down ? TONE.warning : row.health?.state === "receiving" ? TONE.success : TONE.muted
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [next, setNext] = useState<string | null>(null)
  const [editing, setEditing] = useState<"allow" | "tone" | null>(null)

  const run = async (op: string, args: Record<string, unknown> = {}) => {
    setBusy(true)
    try {
      return await client.request<Record<string, unknown>>(op, { id: row.id, ...args })
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err))
      return null
    } finally {
      setBusy(false)
      await reload()
    }
  }
  const connect = async () => {
    /* act-ok: 3 connect button has busy */
    const out = await run("connectors.chatConnect")
    setNext(out?.ok === false && typeof out.message === "string" ? out.message : null)
  }
  const allow = row.allow ?? []
  /* act-ok: 3 edit controls have busy */
  const setAllow = (ids: readonly string[]) => void run("connectors.chatUpdate", { allow: ids })
  const commitAllow = (value: string): boolean | Promise<boolean> => {
    const id = value.trim()
    if (!id) return true
    /* act-ok: 3 edit controls have busy */
    return run("connectors.chatUpdate", { allow: [...allow, id] }).then((out) => out !== null)
  }
  const commitTone = (value: string): boolean | Promise<boolean> => {
    if (value.trim() === row.tone) return true
    /* act-ok: 3 edit controls have busy */
    return run("connectors.chatUpdate", { tone: value }).then((out) => out !== null)
  }
  const tasks = useStore(model.tasks)
  const party = (id: string | null | undefined) =>
    id ? { id, name: connectorBotName(tasks, id, id === row.botTaskId ? row.botName : undefined) } : null
  const setBot = (taskId: string | null) =>
    handConnector(model, {
      id: row.id,
      name: c(`${meta.copy}Name`),
      from: party(row.botTaskId),
      to: party(taskId),
      nameOf: (id, fallback) => connectorBotName(tasks, id, fallback),
      done: () => void reload(),
    })
  const openAgent = (taskId: string) => {
    page.set(null)
    model.select(taskId)
  }

  if (narrow) {
    return (
      <>
        <PhoneGroup>
          <PhoneConnectorHeader
            icon={<ChatMark id={row.id} />}
            title={c(`${meta.copy}Name`)}
            note={c(`${meta.copy}Description`)}
          />
          {example && (
            <CardFold open={!row.connected} row>
              {example}
            </CardFold>
          )}
          {!row.connected && (next ?? !row.connectable) && (
            <div className="px-3 py-2">
              <p className="m-0 font-sans text-meta text-muted-foreground">
                {c("chatRunInTerminal", { command: next ?? meta.command })}
              </p>
            </div>
          )}
          {!row.connected && row.connectable && (
            <PhoneConnectorActionRow tone="accent" disabled={busy} onClick={() => void connect()}>
              {busy ? c("chatConnecting") : c("chatSetUp", { name: c(`${meta.copy}Name`) })}
            </PhoneConnectorActionRow>
          )}
          {row.connected && (
            <>
              {health && (
                <PhoneFact label={c("chatStatus")}>
                  <span className={healthTone}>{health.state}</span>
                </PhoneFact>
              )}
              {health?.fix && (
                <div className="px-3 py-2">
                  <p className={`m-0 font-sans text-meta wrap-anywhere ${TONE.warning}`}>{health.fix}</p>
                </div>
              )}
              {row.account && (
                <PhoneFact label={c("chatBot")}>
                  <span title={row.since ? c("chatSince", { date: row.since.slice(0, 10) }) : undefined}>
                    {row.account}
                  </span>
                </PhoneFact>
              )}
              <PhoneFact label={c("chatAnswers")}>
                <BotPick model={model} row={row} onPick={setBot} />
              </PhoneFact>
              {!row.botTaskId && (
                <div className="px-3 py-2">
                  <p className={`m-0 font-sans text-meta ${TONE.warning}`}>{c("chatNoBotNote")}</p>
                </div>
              )}
              <PhoneConnectorStackRow
                label={c("chatAllowed")}
                trailing={
                  editing === "allow" ? null : (
                    <PhoneConnectorLink disabled={busy} onClick={() => setEditing("allow")}>
                      {c("chatAdd")}
                    </PhoneConnectorLink>
                  )
                }
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>{row.owner ? c("chatYouNamed", { name: row.owner }) : c("chatYou")}</span>
                  {allow.map((id) => (
                    <span key={id} className="inline-flex min-w-0 items-center gap-1 text-muted-foreground">
                      <span className="max-w-44 truncate" title={id}>
                        {id}
                      </span>
                      <Button
                        hit="tight"
                        busy={busy}
                        aria-label={c("chatRemove", { id })}
                        title={c("chatRemove", { id })}
                        onClick={() => setAllow(allow.filter((a) => a !== id))}
                      >
                        <Mark is="close" />
                      </Button>
                    </span>
                  ))}
                </div>
                {row.id === "weixin" && (allow.length > 0 || editing === "allow") && (
                  <span className={SETTINGS_NOTE}>{c("chatCommandsYours")}</span>
                )}
                {editing === "allow" && (
                  <PhoneConnectorInlineEdit
                    initial=""
                    placeholder={c("chatAllowAdd")}
                    saveLabel={t("dialog.save")}
                    cancelLabel={t("dialog.cancel")}
                    onCommit={commitAllow}
                    onDone={() => setEditing(null)}
                  />
                )}
              </PhoneConnectorStackRow>
              {row.tone !== undefined && (
                <PhoneConnectorStackRow
                  label={c("chatTone")}
                  trailing={
                    editing === "tone" ? null : (
                      <PhoneConnectorLink disabled={busy} onClick={() => setEditing("tone")}>
                        {c("chatEdit")}
                      </PhoneConnectorLink>
                    )
                  }
                >
                  {editing === "tone" ? (
                    <PhoneConnectorInlineEdit
                      initial={row.tone}
                      saveLabel={t("dialog.save")}
                      cancelLabel={t("dialog.cancel")}
                      onCommit={commitTone}
                      onDone={() => setEditing(null)}
                    />
                  ) : (
                    row.tone
                  )}
                </PhoneConnectorStackRow>
              )}
              <PhoneConnectorActionRow tone="danger" disabled={busy} onClick={() => setConfirming(true)}>
                {c("disconnect")}
              </PhoneConnectorActionRow>
            </>
          )}
        </PhoneGroup>
        {confirming && (
          <ConfirmInline
            title={c(`${meta.copy}Name`)}
            body={c("chatDisconnectBody", { name: c(`${meta.copy}Name`), command: meta.command })}
            action={c("disconnect")}
            busy={busy}
            /* act-ok: 3 confirm has busy */
            onConfirm={() => void run("connectors.chatDisconnect").then(() => setConfirming(false))}
            onCancel={() => setConfirming(false)}
          />
        )}
      </>
    )
  }

  return (
    <div className={bentoCardClass()}>
      <CardHead mark={<ChatMark id={row.id} />} name={c(`${meta.copy}Name`)} note={c(`${meta.copy}Description`)}>
        {row.connected && (
          <MoreButton
            label={c("moreFor", { name: c(`${meta.copy}Name`) })}
            disabled={busy}
            items={[{ label: c("disconnect"), danger: true, run: () => setConfirming(true) }]}
          />
        )}
      </CardHead>
      {example && <CardFold open={!row.connected}>{example}</CardFold>}
      <CardFold open={!row.connected && row.connectable === true}>
        <div className={CONNECTOR_ACTIONS}>
          <Button tone="primary" busy={busy} onClick={() => void connect()}>
            {busy ? c("chatConnecting") : c("chatSetUp", { name: c(`${meta.copy}Name`) })}
          </Button>
          <span className={SETTINGS_NOTE}>{c("chatWho")}</span>
        </div>
      </CardFold>
      {!row.connected && (next ?? !row.connectable) && (
        <p className={`${SETTINGS_NOTE} m-0`}>{c("chatRunInTerminal", { command: next ?? meta.command })}</p>
      )}
      {row.connected && (
        <dl className={`${FACTS} pl-10 w-narrow:pl-0`}>
          {health && (
            <Fact term={c("chatStatus")}>
              <span className={healthTone}>{health.state}</span>
              {health.fix && <span className={TONE.warning}>{health.fix}</span>}
            </Fact>
          )}
          {row.account && (
            <Fact term={c("chatBot")}>
              <span title={row.since ? c("chatSince", { date: row.since.slice(0, 10) }) : undefined}>
                {row.account}
              </span>
            </Fact>
          )}
          <Fact term={c("chatAnswers")}>
            <BotPick model={model} row={row} onPick={setBot} />
            {row.botTaskId ? (
              <Button variant="link" onClick={() => openAgent(row.botTaskId as string)}>
                {c("chatOpen")}
              </Button>
            ) : (
              <span className={TONE.warning}>{c("chatNoBotNote")}</span>
            )}
          </Fact>
          <Fact term={c("chatAllowed")}>
            <span>{row.owner ? c("chatYouNamed", { name: row.owner }) : c("chatYou")}</span>
            {allow.map((id) => (
              <span key={id} className="inline-flex min-w-0 items-baseline gap-1 text-muted-foreground">
                <span className="max-w-40 truncate" title={id}>
                  {id}
                </span>
                <Button
                  variant="icon"
                  className="-my-1.5 self-center"
                  busy={busy}
                  aria-label={c("chatRemove", { id })}
                  title={c("chatRemove", { id })}
                  onClick={() => setAllow(allow.filter((a) => a !== id))}
                >
                  <Mark is="close" />
                </Button>
              </span>
            ))}
            {editing === "allow" ? (
              <InlineEdit
                initial=""
                placeholder={c("chatAllowAdd")}
                onCommit={commitAllow}
                onDone={() => setEditing(null)}
              />
            ) : (
              <Button variant="link" disabled={busy} onClick={() => setEditing("allow")}>
                {c("chatAdd")}
              </Button>
            )}
            {row.id === "weixin" && (allow.length > 0 || editing === "allow") && (
              <span className={SETTINGS_NOTE}>{c("chatCommandsYours")}</span>
            )}
          </Fact>
          {row.tone !== undefined && (
            <Fact term={c("chatTone")}>
              {editing === "tone" ? (
                <InlineEdit initial={row.tone} onCommit={commitTone} onDone={() => setEditing(null)} />
              ) : (
                <>
                  <span className="min-w-0">{row.tone}</span>
                  <Button variant="link" disabled={busy} onClick={() => setEditing("tone")}>
                    {c("chatEdit")}
                  </Button>
                </>
              )}
            </Fact>
          )}
        </dl>
      )}
      {confirming && (
        <ConfirmInline
          body={c("chatDisconnectBody", { name: c(`${meta.copy}Name`), command: meta.command })}
          action={c("disconnect")}
          busy={busy}
          onCancel={() => setConfirming(false)}
          /* act-ok: 3 confirm has busy */
          onConfirm={() => void run("connectors.chatDisconnect").then(() => setConfirming(false))}
        />
      )}
    </div>
  )
}

export function ChatConnector({ model, id, example }: { model: AppModel; id: string; example?: ReactNode }) {
  const { client } = model
  const rows = useLastReply<{ connectors: ChatStatus[] }>(client, "connectors.chat")?.connectors
  const [stale, setStale] = useState(rows !== undefined)
  const [failed, setFailed] = useState<string | null>(null)
  const reload = () =>
    requestRemembered<{ connectors: ChatStatus[] }>(client, "connectors.chat").then(
      () => setStale(false),
      (err: unknown) => {
        setStale(false)
        setFailed(err instanceof Error ? err.message : String(err))
      },
    )
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once per client
  useEffect(() => {
    void reload()
  }, [client])
  if (rows === undefined)
    return (
      <SectionPending
        failed={failed !== null}
        error={failed ?? ""}
        rows={3}
        onRetry={() => {
          setFailed(null)
          void reload()
        }}
      />
    )
  const row = rows.find((one) => one.id === id)
  if (!row || !CHAT[id]) return null
  return (
    <Stale stale={stale}>
      <ChatCard model={model} row={row} reload={reload} example={example} />
    </Stale>
  )
}
