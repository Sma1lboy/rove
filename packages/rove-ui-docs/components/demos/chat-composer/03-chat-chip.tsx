import { ChatChip } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { IconGitBranch, IconPaperclip } from "@tabler/icons-react"

export default function ChatComposerChatChip() {
  return (
    <>
      <ChatChip
        icon={<IconPaperclip aria-hidden="true" />}
        label="Attach"
        title="Attach a file"
        part="attach"
        onClick={() => {}}
      />
      <ChatChip
        icon={<IconGitBranch aria-hidden="true" />}
        label="Branch"
        title="Switch branch"
        part="branch"
        onClick={() => {}}
      />
    </>
  )
}
