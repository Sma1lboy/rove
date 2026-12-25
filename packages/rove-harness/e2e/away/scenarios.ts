import { BOT_SCENARIOS } from "./bots.ts"
import { DESKTOP } from "./desktop.ts"
import { EARLY } from "./early.ts"
import { PHONE } from "./phone.ts"
import { PLAIN_FOLDER } from "./plain-folder.ts"
import { SHORT_AWAY, SHORT_AWAY_OVER_RELAY } from "./short.ts"
import type { Scenario } from "./steps.ts"
import { TERM_PAINT } from "./term-paint.ts"
import { TYPING } from "./typing.ts"

export const SCENARIOS: readonly Scenario[] = [DESKTOP[0]!, PHONE[0]!, ...DESKTOP.slice(1), ...PHONE.slice(1), ...BOT_SCENARIOS, ...PLAIN_FOLDER, ...SHORT_AWAY, TERM_PAINT, ...SHORT_AWAY_OVER_RELAY, TYPING, EARLY]
