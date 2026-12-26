import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../../bot-avatar.tsx"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { TermComposer } from "../../terminal/composer/term-composer.tsx"
import { BOT_AVATAR_HERO, CONVERSATION_BRING, CONVERSATION_HERO } from "../../ui/chat/bot.ts"
import { CHAT, CHAT_FLOAT } from "../../ui/chat/transcript.ts"
import { DRAFT_TAB, sendFirst } from "./conversations.ts"

export function NewConversation({ model, task }: { model: AppModel; task: TaskRow }) {
  const [bring, setBring] = useState(false)
  return (
    <div className={CHAT} data-bot="" data-new-conversation="">
      <div className={CONVERSATION_HERO}>
        <BotAvatar task={{ id: task.id, repo: task.repo }} className={BOT_AVATAR_HERO} followEyes />
        <h2 className="m-0 text-display font-semibold text-foreground">
          {t("bots.conversationHello", { name: task.label })}
        </h2>
        <p className="m-0 max-w-sm text-body text-muted-foreground">{t("bots.conversationNote")}</p>
      </div>
      <div className={CHAT_FLOAT}>
        <TermComposer
          model={model}
          taskId={task.id}
          tabId={DRAFT_TAB}
          inPackage={{ placeholder: t("bots.conversationFirst") }}
          faint
          chat
          lead
          first={(prompt) => sendFirst(model, task, prompt, bring)}
        />
        {/* biome-ignore lint/a11y/noLabelWithoutControl: the switch is the control */}
        <label className={CONVERSATION_BRING}>
          <Switch on={bring} aria-label={t("bots.conversationBring")} onClick={() => setBring(!bring)} />
          <span>{t("bots.conversationBring")}</span>
        </label>
      </div>
    </div>
  )
}
