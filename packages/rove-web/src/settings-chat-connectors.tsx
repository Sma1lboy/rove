import { useEffect, useState } from "react"
import { connectorBotName, connectorBots } from "./bot-directory.ts"
import { handConnector } from "./connector-handoff.tsx"
import { t } from "./i18n/index.ts"
import { composing } from "./ime.ts"
import { useNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { lastReply, requestRemembered } from "./remembered.ts"
import { useStore } from "./store.ts"
import { page, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { ConfirmInline } from "./ui/confirm-inline.tsx"
import { ConnectorHead } from "./ui/connector-head.tsx"
import {
  PhoneConfirmSheet,
  PhoneConnectorActionRow,
  PhoneConnectorHeader,
  PhoneConnectorInlineEdit,
  PhoneConnectorLink,
  PhoneConnectorSection,
  PhoneConnectorStackRow,
} from "./ui/connectors-phone.tsx"
import { Fact } from "./ui/fact.tsx"
import { Mark } from "./ui/glyph.tsx"
import { PhoneFact, PhoneGroup } from "./ui/phone.tsx"
import { Select } from "./ui/select.tsx"
import {
  BENTO,
  ENG_FACTS,
  SETTINGS_GROUP_HINT,
  SETTINGS_GROUP_LABEL,
  SETTINGS_INPUT,
  SETTINGS_NOTE,
  bentoCardClass,
} from "./ui/settings.ts"
import { SectionPending, Stale } from "./ui/stale.tsx"
import { TONE } from "./ui/tone.ts"

const c = (key: string, params?: Record<string, string | number>): string => t(`settings.connectors.${key}`, params)

interface ChatStatus {
  readonly id: string
  readonly connectable?: boolean
  readonly connected: boolean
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

function ChatMark({ id }: { id: string }) {
  return (
    <svg className="size-7 flex-none" viewBox="0 0 16 16" aria-hidden="true">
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
  onCommit: (value: string) => void
  onDone: () => void
}) {
  const [value, setValue] = useState(props.initial)
  return (
    <input
      // biome-ignore lint/a11y/noAutofocus: opened by the click that asked for it
      autoFocus
      className={`${SETTINGS_INPUT} min-w-0 flex-1 py-0 text-meta`}
      placeholder={props.placeholder}
      value={value}
      spellCheck={false}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (composing(e)) return
        if (e.key === "Enter") {
          props.onCommit(value)
          props.onDone()
        } else if (e.key === "Escape") {
          e.stopPropagation()
          props.onDone()
        }
      }}
      onBlur={props.onDone}
    />
  )
}

function BotPick(props: { model: AppModel; row: ChatStatus; onPick: (taskId: string | null) => void }) {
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

function ChatCard({ model, row, reload }: { model: AppModel; row: ChatStatus; reload: () => Promise<void> }) {
  const narrow = useNarrow()
  const { client } = model
  const meta = CHAT[row.id] as { copy: string; command: string }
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
    const out = await run("connectors.chatConnect")
    setNext(out?.ok === false && typeof out.message === "string" ? out.message : null)
  }
  const allow = row.allow ?? []
  const setAllow = (ids: readonly string[]) => void run("connectors.chatUpdate", { allow: ids })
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
          {!row.connected && (next ?? !row.connectable) && (
            <div className="px-3 py-2.5">
              <p className="m-0 font-sans text-meta text-muted-foreground">
                {c("chatRunInTerminal", { command: next ?? meta.command })}
              </p>
            </div>
          )}
          {!row.connected && row.connectable && (
            <PhoneConnectorActionRow tone="accent" disabled={busy} onClick={() => void connect()}>
              {busy ? c("chatConnecting") : c("connect")}
            </PhoneConnectorActionRow>
          )}
          {row.connected && (
            <>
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
                <div className="px-3 py-2.5">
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
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span>{row.owner ? c("chatYouNamed", { name: row.owner }) : c("chatYou")}</span>
                  {allow.map((id) => (
                    <span key={id} className="inline-flex min-w-0 items-center gap-1 text-muted-foreground">
                      <span className="max-w-44 truncate" title={id}>
                        {id}
                      </span>
                      <Button
                        hit="tight"
                        disabled={busy}
                        aria-label={c("chatRemove", { id })}
                        title={c("chatRemove", { id })}
                        onClick={() => setAllow(allow.filter((a) => a !== id))}
                      >
                        <Mark is="close" />
                      </Button>
                    </span>
                  ))}
                </div>
                {editing === "allow" && (
                  <PhoneConnectorInlineEdit
                    initial=""
                    placeholder={c("chatAllowAdd")}
                    saveLabel={t("dialog.save")}
                    cancelLabel={t("dialog.cancel")}
                    onCommit={(id) => id.trim() && setAllow([...allow, id.trim()])}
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
                      onCommit={(tone) => tone.trim() !== row.tone && void run("connectors.chatUpdate", { tone })}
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
          <PhoneConfirmSheet
            title={c(`${meta.copy}Name`)}
            body={c("chatDisconnectBody", { name: c(`${meta.copy}Name`), command: meta.command })}
            confirmLabel={c("disconnect")}
            cancelLabel={t("dialog.cancel")}
            busy={busy}
            onConfirm={() => void run("connectors.chatDisconnect").then(() => setConfirming(false))}
            onClose={() => setConfirming(false)}
          />
        )}
      </>
    )
  }

  return (
    <div className={bentoCardClass()}>
      <ConnectorHead mark={<ChatMark id={row.id} />} name={c(`${meta.copy}Name`)} note={c(`${meta.copy}Description`)}>
        {row.connected ? (
          <Button disabled={busy} onClick={() => setConfirming(true)}>
            {c("disconnect")}
          </Button>
        ) : (
          row.connectable && (
            <Button tone="primary" disabled={busy} onClick={() => void connect()}>
              {busy ? c("chatConnecting") : c("connect")}
            </Button>
          )
        )}
      </ConnectorHead>
      {!row.connected && (next ?? !row.connectable) && (
        <p className={`${SETTINGS_NOTE} m-0 pl-10 w-narrow:pl-0`}>
          {c("chatRunInTerminal", { command: next ?? meta.command })}
        </p>
      )}
      {row.connected && (
        <dl className={`${ENG_FACTS} pl-10 w-narrow:pl-0`}>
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
              <Button onClick={() => openAgent(row.botTaskId as string)}>{c("chatOpen")}</Button>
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
                  hit="tight"
                  disabled={busy}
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
                onCommit={(id) => id.trim() && setAllow([...allow, id.trim()])}
                onDone={() => setEditing(null)}
              />
            ) : (
              <Button disabled={busy} onClick={() => setEditing("allow")}>
                {c("chatAdd")}
              </Button>
            )}
          </Fact>
          {row.tone !== undefined && (
            <Fact term={c("chatTone")}>
              {editing === "tone" ? (
                <InlineEdit
                  initial={row.tone}
                  onCommit={(tone) => tone.trim() !== row.tone && void run("connectors.chatUpdate", { tone })}
                  onDone={() => setEditing(null)}
                />
              ) : (
                <>
                  <span className="min-w-0">{row.tone}</span>
                  <Button disabled={busy} onClick={() => setEditing("tone")}>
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
          onConfirm={() => void run("connectors.chatDisconnect").then(() => setConfirming(false))}
        />
      )}
    </div>
  )
}

export function ChatConnectors({ model }: { model: AppModel }) {
  const narrow = useNarrow()
  const { client } = model
  const [rows, setRows] = useState(() => lastReply<{ connectors: ChatStatus[] }>(client, "connectors.chat")?.connectors)
  const [stale, setStale] = useState(rows !== undefined)
  const [failed, setFailed] = useState<string | null>(null)
  const reload = () =>
    requestRemembered<{ connectors: ChatStatus[] }>(client, "connectors.chat").then(
      (reply) => {
        setRows(reply.connectors)
        setStale(false)
      },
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
        className="pt-4"
        onRetry={() => {
          setFailed(null)
          void reload()
        }}
      />
    )
  const known = rows.filter((row) => CHAT[row.id])
  if (known.length === 0) return null
  if (narrow) {
    return (
      <PhoneConnectorSection label={c("chat")} hint={c("chatHint")}>
        <Stale stale={stale} className="flex flex-col gap-3">
          {known.map((row) => (
            <ChatCard key={row.id} model={model} row={row} reload={reload} />
          ))}
        </Stale>
      </PhoneConnectorSection>
    )
  }
  return (
    <section className="flex flex-col pt-4">
      <h2 className={SETTINGS_GROUP_LABEL}>{c("chat")}</h2>
      <p className={SETTINGS_GROUP_HINT}>{c("chatHint")}</p>
      <Stale stale={stale} className={BENTO}>
        {known.map((row) => (
          <ChatCard key={row.id} model={model} row={row} reload={reload} />
        ))}
      </Stale>
    </section>
  )
}
