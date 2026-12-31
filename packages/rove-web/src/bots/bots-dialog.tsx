import { freeLook } from "@sma1lboy/rove-core/bots/look.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY, INPUT, TEXTAREA } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { MenuBackRow } from "@sma1lboy/rove-ui/option-list.tsx"
import { PhoneGroup } from "@sma1lboy/rove-ui/phone.tsx"
import { SECTION_HEAD } from "@sma1lboy/rove-ui/section.tsx"
import { type ReactNode, useEffect, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../bot-avatar.tsx"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { showPanel } from "../panels/panel-state.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { cancelForm, patchDraft, useFormDraft } from "../terminal/composer/form-draft.ts"
import { closeDialog, dialog, page, toast } from "../ui.ts"
import {
  BOT_AVATAR_ROW,
  BOT_AVATAR_START,
  BOT_CONN_NOTE,
  BOT_DIALOG,
  BOT_LOOK_BOX,
  BOT_ROLE_ROW,
  BOT_ROW_TEXT,
  BOT_START,
  BOT_STARTS,
  BOT_START_SUB,
  BOT_START_SUB_ONE,
  BOT_STEP,
} from "../ui/chat/bot.ts"
import { DialogActions, DialogShell, useSubmit } from "../ui/controls/dialogs.tsx"
import { useNewBotEngine } from "./bot-engine-picker.tsx"
import { BotLookPicker } from "./bot-look.tsx"
import { RoleDialog, keepRole, useRoles } from "./bot-roles.tsx"
import {
  type BotRole,
  ROLES,
  ROLE_IDS,
  type RoleWithLook,
  type Start,
  botOp,
  botRequest,
  botStart,
  roleLooks,
  roleStart,
} from "./bot-start.ts"
import { type BotLook, isBot } from "./bots.ts"
import { botFaces, loadBotFace } from "./face/face-cache.ts"
import { BotDefaults, BotRunsRow } from "./new/bot-defaults.tsx"
import { NewBotScreen, PhoneBotIdentity, PhoneCreate, type PhoneRole, PhoneRoles } from "./new/new-bot-phone.tsx"

const ROVE_HOME = /[\\/]bots[\\/]rove$/
const ROLES_SHOWN = 3

export interface BotReturn {
  readonly made: (taskId: string) => void
  readonly cancelled: () => void
}

function NewBotDialog({ model, back, first }: { model: AppModel; back?: BotReturn; first?: Start | RoleWithLook }) {
  const made = useRef<string | null>(null)
  useEffect(() => {
    if (!back) return
    return () =>
      queueMicrotask(() => {
        if (dialog.get() !== null) return
        if (made.current) back.made(made.current)
        else back.cancelled()
      })
  }, [back])
  const payload = useStore(model.tasks)
  const { busy, error, submit } = useSubmit()
  const listed = useRef<readonly TaskRow[]>([])
  if (!busy) listed.current = (payload?.tasks ?? []).filter(isBot)
  const bots = listed.current
  const hiddenRove = payload?.archived?.some((task) => isBot(task) && ROVE_HOME.test(task.repo))
  const hasRove = bots.some((task) => ROVE_HOME.test(task.repo))
  const faces = useStore(botFaces)
  const [seed] = useState(() => {
    if (!first) return null
    const taken = bots.map((task) => task.label)
    if (typeof first === "string") return botStart(first, taken)
    return roleStart(first.role, taken, first.look)
  })
  const [start, setStart] = useState<Start | null>(typeof first === "object" ? "own" : (first ?? null))
  const [looks, setLooks] = useState(false)
  const engine = useNewBotEngine(model)
  const narrow = useNarrow()
  const worn = bots.map((task) => faces[task.id]?.look)
  const [slot, setSlot] = useState(() => (typeof first === "object" ? first.role.id : (first ?? "")))
  const [drafted, setDrafted] = useState(() => ({
    name: seed?.name ?? "",
    purpose: seed?.purpose ?? "",
    look: seed?.look ?? freeLook(worn),
    checkins: true,
    asks: false,
  }))
  const draftKey = `form/new-bot/${slot}`
  const form = useFormDraft(draftKey, drafted)
  const { name, purpose, look, checkins, asks } = form.now
  const setName = (name: string) => form.patch({ name })
  const setPurpose = (purpose: string) => form.patch({ purpose })
  const setLook = (look: BotLook) => form.patch({ look })
  const setCheckins = (checkins: boolean) => form.patch({ checkins })
  const setAsks = (asks: boolean) => form.patch({ asks })
  const { roles, unread } = useRoles(model)
  const [mine, setMine] = useState<BotRole | null>(typeof first === "object" ? first.role : null)
  const [keeping, setKeeping] = useState(false)
  const given = drafted.purpose.trim()
  const [allRoles, setAllRoles] = useState(false)
  const roleLook = roleLooks(roles.length, worn)
  const pickRole = (role: BotRole) => {
    const draft = roleStart(
      role,
      bots.map((task) => task.label),
      roleLook[roles.indexOf(role)] ?? freeLook(worn),
    )
    setDrafted({ ...drafted, name: draft.name, purpose: draft.purpose, look: draft.look })
    setSlot(role.id)
    setLooks(false)
    setMine(role)
    setStart("own")
  }
  const reopen = () => openNewBot(model, back)
  const title = t(bots.length > 0 ? "bots.fresh" : "bots.first")
  const pick = (next: Start) => {
    const draft = botStart(
      next,
      bots.map((task) => task.label),
    )
    setDrafted({ ...drafted, name: draft.name, purpose: draft.purpose, look: draft.look ?? freeLook(worn) })
    setSlot(next)
    setLooks(false)
    setMine(null)
    setStart(next)
  }
  const create = (args: Record<string, unknown>) =>
    submit(async () => {
      const asking = asks && !(start === "rove" && hiddenRove)
      const reply = await model.client
        .request<{ taskId: string; checkins?: boolean | null; mode?: string }>(botOp(asking), {
          ...args,
          ...engine.args,
        })
        .catch((err) => {
          if (asking && err instanceof BridgeRequestError && err.code === "UNKNOWN_OP")
            throw new Error(t("bots.asksTooOld"))
          throw err
        })
      engine.keep()
      if (asking && reply.mode !== "default") toast(t("bots.asksUnsure"), "error")
      const { taskId } = reply
      if (!(start === "rove" && hiddenRove) && "checkins" in reply && reply.checkins !== (args.checkins !== false))
        toast(t("bots.checkinsUnsure"))
      form.clear()
      void loadBotFace(model, taskId)
      if (back) {
        made.current = taskId
        return
      }
      page.set(null)
      showPanel(taskId, "bot")
      model.selectWhenListed(taskId)
    })
  const row = (id: Start, label: string, sub: string, face: ReactNode) => (
    <Button key={id} variant="row" className={BOT_START} onClick={() => pick(id)}>
      {face}
      <span className={BOT_ROW_TEXT}>
        {label}
        <span className={BOT_START_SUB}>{sub}</span>
      </span>
    </Button>
  )
  const own = row(
    "own",
    t("bots.own"),
    t("bots.ownHint"),
    <BotAvatar task={{ repo: "" }} className={BOT_AVATAR_ROW} face={{ images: {}, look: {} }} />,
  )
  const shown = [...roles].reverse()
  const more = roles.length > ROLES_SHOWN && (
    <Button variant="link" className="mx-2 self-start" aria-expanded={allRoles} onClick={() => setAllRoles(!allRoles)}>
      {t(allRoles ? "bots.roleFewer" : "bots.roleAll", { count: roles.length })}
    </Button>
  )
  if (start === null && narrow) {
    const face = (repo: string, look?: BotLook) => (
      <BotAvatar task={{ repo }} className={BOT_AVATAR_ROW} face={look && { images: {}, look }} />
    )
    const ownRole: PhoneRole = {
      key: "own",
      name: t("bots.own"),
      note: t("bots.ownHint"),
      face: <BotAvatar task={{ repo: "" }} className={BOT_AVATAR_ROW} face={{ images: {}, look: {} }} />,
      onPick: () => pick("own"),
    }
    const others: PhoneRole[] = [
      ...(!hasRove
        ? [{ key: "rove", name: "Rove", note: t("bots.roveHint"), face: face("rove"), onPick: () => pick("rove") }]
        : []),
      ...ROLE_IDS.map((id) => ({
        key: id,
        name: t(`bots.role_${id}`),
        note: t(`bots.roleFor_${id}`),
        face: face(id, ROLES[id]),
        onPick: () => pick(id),
      })),
    ]
    return (
      <NewBotScreen
        title={title}
        step="roles"
        back={{ kind: "close", label: t("dialog.close"), onClick: closeDialog }}
        onClose={closeDialog}
      >
        <PhoneRoles
          unread={unread}
          more={more}
          mine={(allRoles ? shown : shown.slice(0, ROLES_SHOWN)).map((role) => ({
            key: role.id,
            name: role.name,
            note: role.purpose,
            face: face(role.id, roleLook[roles.indexOf(role)] ?? {}),
            onPick: () => pickRole(role),
            onEdit: () => dialog.set(<RoleDialog model={model} role={role} onDone={reopen} />),
          }))}
          others={roles.length > 0 ? [ownRole, ...others] : [...others, ownRole]}
        />
      </NewBotScreen>
    )
  }
  if (start === null)
    return (
      <DialogShell title={title}>
        <div className={`${DIALOG_BODY} ${BOT_DIALOG}`}>
          <p className="text-muted-foreground">{t("bots.starts")}</p>
          {unread && <ErrorLine className="flex-none">{t("bots.roleUnread")}</ErrorLine>}
          <div className={BOT_STARTS}>
            {roles.length > 0 && <h4 className={`${SECTION_HEAD} mx-2`}>{t("bots.roleMine")}</h4>}
            {(allRoles ? shown : shown.slice(0, ROLES_SHOWN)).map((role) => (
              <div key={role.id} className={BOT_ROLE_ROW}>
                <Button variant="row" className={BOT_START} onClick={() => pickRole(role)}>
                  <BotAvatar
                    task={{ repo: role.id }}
                    className={BOT_AVATAR_ROW}
                    face={{ images: {}, look: roleLook[roles.indexOf(role)] ?? {} }}
                  />
                  <span className={BOT_ROW_TEXT}>
                    {role.name}
                    <span className={BOT_START_SUB_ONE}>{role.purpose}</span>
                  </span>
                </Button>
                <Button
                  variant="icon"
                  className="mr-2 flex-none"
                  aria-label={t("bots.roleEdit", { name: role.name })}
                  title={t("bots.roleEdit", { name: role.name })}
                  onClick={() => dialog.set(<RoleDialog model={model} role={role} onDone={reopen} />)}
                >
                  <Icon name="edit" size="md" />
                </Button>
              </div>
            ))}
            {more}
            {roles.length > 0 && <h4 className={`${SECTION_HEAD} mx-2 mt-2`}>{t("bots.roleOther")}</h4>}
            {roles.length > 0 && own}
            {!hasRove &&
              row("rove", "Rove", t("bots.roveHint"), <BotAvatar task={{ repo: "rove" }} className={BOT_AVATAR_ROW} />)}
            {ROLE_IDS.map((id) =>
              row(
                id,
                t(`bots.role_${id}`),
                t(`bots.roleFor_${id}`),
                <BotAvatar task={{ repo: id }} className={BOT_AVATAR_ROW} face={{ images: {}, look: ROLES[id] }} />,
              ),
            )}
            {roles.length === 0 && own}
          </div>
          <div className={ACTIONS}>
            <Button variant="link" onClick={closeDialog}>
              {t("dialog.cancel")}
            </Button>
          </div>
        </div>
      </DialogShell>
    )
  const rove = start === "rove"
  const restores = rove && !!hiddenRove
  const called = name.trim()
  const taken = !rove && bots.some((task) => task.label.toLowerCase() === called.toLowerCase())
  const ready = rove || (!!called && !taken)
  const edited = !unread && !!called && !!purpose.trim() && purpose.trim() !== given
  const keep = (
    <Button
      variant="link"
      busy={keeping}
      className={mine ? "inline" : "flex-none self-end"}
      disabled={!mine && roles.some((role) => role.name.toLowerCase() === called.toLowerCase())}
      onClick={() => {
        if (keeping) return
        setKeeping(true)
        void keepRole(model, mine ? { id: mine.id, name: mine.name, purpose } : { name, purpose })
          .then(
            (role) => {
              setMine(role)
              const next = { ...drafted, purpose: role.purpose }
              patchDraft(draftKey, next, { purpose: role.purpose })
              setDrafted(next)
            },
            (err) => toast(err instanceof Error ? err.message : String(err)),
          )
          .finally(() => setKeeping(false))
      }}
    >
      {t(mine ? "bots.roleUpdate" : "bots.roleKeep", { name: mine?.name ?? "" })}
    </Button>
  )
  const send = () => {
    if (busy || !ready) return
    void create(botRequest(rove ? "rove" : { name, purpose, look }, restores || checkins))
  }
  const defaults = {
    model,
    engine: !restores && engine.picker,
    needsGithub: start === "prs",
    checkins: restores ? null : checkins,
    onCheckins: setCheckins,
    asks: restores ? null : asks,
    onAsks: setAsks,
  }
  const errorText = taken ? t("bots.nameTaken", { name: called }) : error
  if (narrow)
    return (
      <NewBotScreen
        title={title}
        step="form"
        back={{ kind: "back", label: t("bots.setupBack"), onClick: () => setStart(null) }}
        onClose={closeDialog}
        onSubmit={send}
        foot={
          <PhoneCreate
            label={t(rove ? "bots.use" : "bots.create")}
            disabled={busy || !ready}
            error={errorText}
            onCreate={send}
          />
        }
      >
        <PhoneBotIdentity
          rove={rove}
          name={name}
          onName={setName}
          autoFocus={start === "own"}
          look={look}
          onLook={setLook}
          purpose={purpose}
          onPurpose={setPurpose}
          note={
            mine ? (
              <>
                {t("bots.roleCopies", { name: mine.name })} {edited && keep}
              </>
            ) : (
              edited && keep
            )
          }
        />
        <PhoneGroup label={t("bots.runs")}>
          <BotRunsRow {...defaults} engineLabel={restores ? undefined : engine.label} />
        </PhoneGroup>
      </NewBotScreen>
    )
  return (
    <DialogShell title={title} keeps>
      <form
        className={`${DIALOG_BODY} ${BOT_DIALOG} ${BOT_STEP}`}
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <MenuBackRow label={t("bots.setupBack")} ruled={false} onClick={() => setStart(null)} />
        {rove ? (
          <div className="flex items-center gap-3">
            <BotAvatar task={{ repo: "rove" }} className={BOT_AVATAR_START} followEyes />
            <p className={BOT_ROW_TEXT}>
              Rove
              <span className={BOT_START_SUB}>{t("bots.roveHint")}</span>
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3">
              <BotAvatar
                task={{ repo: name.trim() }}
                className={BOT_AVATAR_START}
                face={{ images: {}, look }}
                followEyes
              />
              <input
                className={`${INPUT} min-w-0 flex-auto`}
                aria-label={t("bots.name")}
                placeholder={t("bots.name")}
                // biome-ignore lint/a11y/noAutofocus: the one field a blank bot still needs
                autoFocus={start === "own"}
                spellCheck={false}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <Button variant="link" className="flex-none" aria-expanded={looks} onClick={() => setLooks(!looks)}>
                {t("bots.faceEdit")}
              </Button>
            </div>
            {looks && (
              <div className={BOT_LOOK_BOX}>
                <BotLookPicker look={look} onChange={setLook} />
              </div>
            )}
            <textarea
              className={`${INPUT} ${TEXTAREA} flex-none`}
              aria-label={t("bots.purpose")}
              placeholder={t("bots.purposeHint")}
              maxLength={2000}
              rows={2}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
            />
            {mine && (
              <p className={`${BOT_CONN_NOTE} mt-0 flex-none`}>
                {t("bots.roleCopies", { name: mine.name })} {edited && keep}
              </p>
            )}
            {!mine && edited && keep}
          </>
        )}
        <BotDefaults {...defaults} />
        <ErrorLine className="flex-none">{errorText}</ErrorLine>
        <DialogActions
          busy={busy}
          disabled={!ready && !busy}
          submitLabel={t(rove ? "bots.use" : "bots.create")}
          onCancel={() => cancelForm(draftKey)}
        />
      </form>
    </DialogShell>
  )
}

export const isRoveHome = (repo: string): boolean => ROVE_HOME.test(repo)

export function openNewBot(model: AppModel, back?: BotReturn, first?: Start | RoleWithLook): void {
  dialog.set(<NewBotDialog model={model} back={back} first={first} />)
}
