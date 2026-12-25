import { CHAT_CHIP, ChatChip } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

export default function ChatComposerChatChip() {
  return (
    <div className="flex items-center gap-1 rounded-panel border-hairline border-border/60 bg-panel p-3">
      <ChatChip
        icon={<Icon name="paperclip" />}
        label="Attach"
        title="Attach a file"
        part="attach"
        onClick={() => {}}
      />
      <ChatChip
        icon={<Icon name="git-branch" />}
        label="Branch"
        title="Switch branch"
        part="branch"
        onClick={() => {}}
      />
      <button type="button" className={CHAT_CHIP}>
        <span className="min-w-0 truncate">Claude Opus</span>
      </button>
    </div>
  )
}
