import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../../bot-avatar.tsx"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { BOT_AVATAR_CHILD, CONVERSATION_BOT, CONVERSATION_HEAD, CONVERSATION_TITLE } from "../../ui/chat/bot.ts"
import { isConversation } from "../bots.ts"
import { openMainChat } from "./conversations.ts"

export function ConversationFace({ task }: { task: TaskRow }) {
  const id = (isConversation(task) && task.parentTaskId) || task.id
  return <BotAvatar task={{ id, repo: task.repo }} still className={BOT_AVATAR_CHILD} />
}

export function ConversationHead({ model, task, title }: { model: AppModel; task: TaskRow; title: string }) {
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
      <h1 className={CONVERSATION_TITLE} title={title}>
        {title}
      </h1>
    </div>
  )
}
