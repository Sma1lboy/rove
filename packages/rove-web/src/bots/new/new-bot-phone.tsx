import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useGrow } from "@sma1lboy/rove-ui/grow.ts"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { PhoneActions, PhoneBar, PhoneGroup, PhoneListRow } from "@sma1lboy/rove-ui/phone.tsx"
import { SHEET_LIST, Sheet, SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import { bindLayer } from "@ui-sdk/core"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { BotAvatar } from "../../bot-avatar.tsx"
import { t } from "../../i18n/index.ts"
import { backPanel } from "../../shell/back-swipe.ts"
import { BOT_AVATAR_NEW } from "../../ui/chat/bot.ts"
import {
  NB_FACE,
  NB_FACE_BADGE,
  NB_FOOT,
  NB_HERO,
  NB_NAME,
  NB_NOTE,
  NB_OVERLAY,
  NB_PROMPT,
  NB_PURPOSE,
  NB_ROLE,
  NB_ROVE_NOTE,
  NB_SCREEN,
  NB_TITLE,
  NB_TOP,
  nbBody,
} from "../../ui/phone/bot-new.ts"
import { LookSheet } from "../bot-look.tsx"
import type { BotLook } from "../bots.ts"

export function NewBotScreen(props: {
  title: string
  step: string
  back: { kind: "back" | "close"; label: string; onClick: () => void }
  onClose: () => void
  onSubmit?: () => void
  dirty?: boolean
  foot?: ReactNode
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const [asking, setAsking] = useState<{ go: () => void; n: number } | null>(null)
  const dirty = useRef(props.dirty)
  dirty.current = props.dirty
  const leave = (go: () => void) => (dirty.current ? setAsking((was) => ({ go, n: (was?.n ?? 0) + 1 })) : go())
  const onClose = useRef(props.onClose)
  onClose.current = () => leave(props.onClose)
  const [first] = useState(props.step)
  const goBack = useRef(props.back.onClick)
  goBack.current = () => leave(props.back.onClick)
  const [swipe] = useState(() => backPanel(() => goBack.current()))
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (!el.contains(document.activeElement)) el.focus()
    return bindLayer(el, {
      modal: true,
      contains: (node) => !overlay.current?.contains(node),
      onDismiss: () => onClose.current(),
    })
  }, [])
  const Body = props.onSubmit ? "form" : "div"
  return (
    <div ref={overlay} className={NB_OVERLAY}>
      <dialog
        ref={(el) => {
          ref.current = el
          return swipe(el)
        }}
        tabIndex={-1}
        open
        className={NB_SCREEN}
        aria-label={props.title}
        data-new-bot={props.step}
      >
        <div className={NB_TOP}>
          <PhoneBar
            back={{ ...props.back, onClick: () => goBack.current() }}
            center={<h1 className={NB_TITLE}>{props.title}</h1>}
          />
        </div>
        <Body
          className="contents"
          onSubmit={(e) => {
            e.preventDefault()
            props.onSubmit?.()
          }}
        >
          <div key={props.step} className={nbBody(props.step !== first && props.step !== "roles")} data-new-bot-body>
            {props.children}
          </div>
          {props.foot && <div className={NB_FOOT}>{props.foot}</div>}
        </Body>
      </dialog>
      {asking && (
        <Sheet
          key={asking.n}
          label={t("bots.leaveTitle")}
          title={t("bots.leaveTitle")}
          onClose={() => setAsking((now) => (now?.n === asking.n ? null : now))}
        >
          {(close) => (
            <div className={SHEET_LIST}>
              <SheetRow
                tone="danger"
                onClick={() => {
                  setAsking(null)
                  asking.go()
                }}
              >
                {t("bots.leaveDiscard")}
              </SheetRow>
              <SheetRow tone="cancel" onClick={close}>
                {t("bots.leaveKeep")}
              </SheetRow>
            </div>
          )}
        </Sheet>
      )}
    </div>
  )
}

export interface PhoneRole {
  readonly key: string
  readonly name: string
  readonly note: string
  readonly face: ReactNode
  readonly onPick: () => void
  readonly onEdit?: () => void
}

export function PhoneRoles(props: {
  mine: readonly PhoneRole[]
  more?: ReactNode
  others: readonly PhoneRole[]
  unread: boolean
}) {
  const row = (role: PhoneRole) => {
    const pick = (
      <PhoneListRow key={role.key} lead={role.face} title={role.name} subtitle={role.note} onClick={role.onPick} />
    )
    if (!role.onEdit) return pick
    return (
      <div key={role.key} className={NB_ROLE}>
        {pick}
        <Button
          variant="icon"
          className="size-11 flex-none"
          aria-label={t("bots.roleEdit", { name: role.name })}
          title={t("bots.roleEdit", { name: role.name })}
          onClick={role.onEdit}
        >
          <Icon name="edit" size="md" />
        </Button>
      </div>
    )
  }
  return (
    <>
      <p className={NB_PROMPT}>{t("bots.starts")}</p>
      {props.unread && <ErrorLine className="px-4">{t("bots.roleUnread")}</ErrorLine>}
      {props.mine.length > 0 && (
        <div className="flex flex-col gap-2">
          <PhoneGroup label={t("bots.roleMine")}>{props.mine.map(row)}</PhoneGroup>
          {props.more}
        </div>
      )}
      <PhoneGroup label={props.mine.length > 0 ? t("bots.roleOther") : undefined}>{props.others.map(row)}</PhoneGroup>
    </>
  )
}

export function PhoneBotIdentity(props: {
  rove: boolean
  name: string
  onName: (name: string) => void
  autoFocus: boolean
  look: BotLook
  onLook: (look: BotLook) => void
  purpose: string
  onPurpose: (purpose: string) => void
  note?: ReactNode
}) {
  const [looks, setLooks] = useState(false)
  const grow = useGrow(props.purpose)
  if (props.rove)
    return (
      <div className={NB_HERO}>
        <BotAvatar task={{ repo: "rove" }} className={BOT_AVATAR_NEW} followEyes />
        <span className={`${NB_NAME} border-transparent`}>Rove</span>
        <p className={NB_ROVE_NOTE}>{t("bots.roveHint")}</p>
      </div>
    )
  return (
    <>
      <div className={NB_HERO}>
        <Button
          variant="row"
          className={NB_FACE}
          aria-label={t("bots.faceEdit")}
          title={t("bots.lookTap")}
          aria-haspopup="dialog"
          onClick={() => setLooks(true)}
        >
          <BotAvatar
            task={{ repo: props.name.trim() }}
            className={BOT_AVATAR_NEW}
            face={{ images: {}, look: props.look }}
            followEyes
          />
          <span className={NB_FACE_BADGE} aria-hidden="true">
            <Icon name="edit" size="sm" />
          </span>
        </Button>
        <input
          className={NB_NAME}
          aria-label={t("bots.name")}
          placeholder={t("bots.name")}
          // biome-ignore lint/a11y/noAutofocus: the one field a blank bot still needs
          autoFocus={props.autoFocus}
          spellCheck={false}
          enterKeyHint="done"
          maxLength={80}
          value={props.name}
          onChange={(e) => props.onName(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <PhoneGroup label={t("bots.whatItDoes")}>
          <textarea
            ref={grow}
            className={NB_PURPOSE}
            aria-label={t("bots.purpose")}
            placeholder={t("bots.purposeHint")}
            maxLength={2000}
            rows={3}
            value={props.purpose}
            onChange={(e) => props.onPurpose(e.target.value)}
          />
        </PhoneGroup>
        {props.note && <div className={NB_NOTE}>{props.note}</div>}
      </div>
      {looks && <LookSheet look={props.look} onChange={props.onLook} onClose={() => setLooks(false)} />}
    </>
  )
}

export function PhoneCreate(props: { label: string; disabled: boolean; error: ReactNode; onCreate: () => void }) {
  return (
    <>
      <ErrorLine className="px-1">{props.error}</ErrorLine>
      <PhoneActions
        actions={[{ label: props.label, tone: "accent", disabled: props.disabled, onClick: props.onCreate }]}
      />
    </>
  )
}
