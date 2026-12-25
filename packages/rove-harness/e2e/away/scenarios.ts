import { BOT_SCENARIOS } from "./bots.ts"
import { DESKTOP } from "./desktop.ts"
import { EARLY } from "./early.ts"
import { PHONE } from "./phone.ts"
import { SHORT_AWAY, SHORT_AWAY_OVER_RELAY } from "./short.ts"
import { KEEPS } from "./keeps.ts"
import type { Scenario } from "./steps.ts"
import { TERM_PAINT } from "./term-paint.ts"
import { TYPING } from "./typing.ts"

export const SCENARIOS: readonly Scenario[] = [DESKTOP[0]!, PHONE[0]!, ...DESKTOP.slice(1), ...PHONE.slice(1), ...BOT_SCENARIOS, ...SHORT_AWAY, TERM_PAINT, ...SHORT_AWAY_OVER_RELAY, TYPING, EARLY, ...KEEPS]
