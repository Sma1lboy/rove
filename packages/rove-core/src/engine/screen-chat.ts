import type { ScreenChatParser } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { parseClaudeScreen } from "./claude-code-local/screen-chat.ts"

import { parseCodexScreen } from "./codex-local/screen-chat.ts"

const PARSERS: Readonly<Record<string, ScreenChatParser>> = { claude: parseClaudeScreen, codex: parseCodexScreen }

export const screenChatParser = (protocol: string | undefined): ScreenChatParser | null =>
  (protocol && PARSERS[protocol]) || null
