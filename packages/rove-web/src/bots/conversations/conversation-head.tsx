import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../../bot-avatar.tsx"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { tabLabel } from "../../rail/rail.ts"
import { BOT_AVATAR_CHILD, CONVERSATION_BOT, CONVERSATION_HEAD, CONVERSATION_TITLE } from "../../ui/chat/bot.ts"
import { openMainChat } from "./conversations.ts"

export function ConversationFace({ task: { id, repo } }: { task: Pick<TaskRow, "id" | "repo"> }) {
  return <BotAvatar task={{ id, repo }} still className={BOT_AVATAR_CHILD} />
}

export function ConversationHead({ model, task, tab }: { model: AppModel; task: TaskRow; tab: TabRow | undefined }) {
  return (
    <div className={CONVERSATION_HEAD} data-conversation-head="">
      <Button
        variant="row"
        className={CONVERSATION_BOT}
        title={t("bots.conversationBack", { name: task.label })}
        onClick={() => openMainChat(model, task)}
      >
        <ConversationFace task={task} />
        {task.label}
      </Button>
      <span className="flex-none text-subtle" aria-hidden="true">
        /
      </span>
      <h1 className={CONVERSATION_TITLE}>{tab ? tabLabel(tab) : t("bots.newConversation")}</h1>
    </div>
  )
}
