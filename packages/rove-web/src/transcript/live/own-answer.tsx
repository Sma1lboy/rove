import { encodePaste } from "@sma1lboy/rove-core/engine/session/paste-readiness.ts"
import type { ScreenMenu } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { SendOrStop } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { useGrow } from "@sma1lboy/rove-ui/grow.ts"
import { t } from "../../i18n/index.ts"
import * as s from "../../ui/chat/transcript.ts"
import { usePromptField } from "../prompt-field.ts"

const FIELD_ROWS = ["Type something else", "Tell Claude what to change"]

export const ownAnswerAt = (menu: ScreenMenu): number =>
  menu.id === undefined
    ? Math.max(...FIELD_ROWS.map((row) => menu.options.map((option) => option.label).lastIndexOf(row)))
    : -1

export const ownAnswerKeys = (keys: string, words: string): string => {
  const plain = words
    .trim()
    .replace(/\r\n?/g, "\n")
    .replace(/[^\P{Cc}\n\t]/gu, "")
  return `${keys.slice(0, -1)}${encodePaste(plain, true)}\r`
}

export function OwnAnswer(props: {
  label: string
  value: string
  busy: boolean
  onChange: (words: string) => void
  onSend: () => void
  onClose: () => void
}) {
  const { label, value, busy } = props
  const grow = useGrow(value)
  const send = () => {
    if (!busy && value.trim() !== "") props.onSend()
  }
  const typing = usePromptField({ onChange: props.onChange, onEnter: send })
  return (
    <form
      className={s.LIVE_MENU_OWN}
      onSubmit={(event) => {
        event.preventDefault()
        send()
      }}
    >
      <textarea
        ref={grow}
        // biome-ignore lint/a11y/noAutofocus: pressing the option asks for this field
        autoFocus
        rows={1}
        className={s.LIVE_MENU_FIELD}
        value={value}
        placeholder={label}
        aria-label={label}
        autoComplete="off"
        enterKeyHint="send"
        {...typing}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.stopPropagation()
            props.onClose()
          } else typing.onKeyDown(event)
        }}
      />
      <SendOrStop
        stops={false}
        ready={value.trim() !== ""}
        busy={busy}
        sendLabel={t("chatbar.send")}
        stopLabel=""
        onStop={() => {}}
      />
    </form>
  )
}
