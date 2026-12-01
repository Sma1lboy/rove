/** Which engines' screens can be read as a conversation, by the protocol a session runs. */

import type { ScreenChatParser } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { parseClaudeScreen } from "./claude-code-local/screen-chat.ts"

const PARSERS: Readonly<Record<string, ScreenChatParser>> = { claude: parseClaudeScreen }

export const screenChatParser = (protocol: string | undefined): ScreenChatParser | null =>
  (protocol && PARSERS[protocol]) || null
