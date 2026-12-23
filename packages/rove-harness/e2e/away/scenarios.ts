import { BOT_SCENARIOS } from "./bots.ts"
import { DESKTOP } from "./desktop.ts"
import { PHONE } from "./phone.ts"
import { SHORT_AWAY } from "./short.ts"
import type { Scenario } from "./steps.ts"
import { TERM_PAINT } from "./term-paint.ts"

export const SCENARIOS: readonly Scenario[] = [DESKTOP[0]!, PHONE[0]!, ...DESKTOP.slice(1), ...PHONE.slice(1), ...BOT_SCENARIOS, ...SHORT_AWAY, TERM_PAINT]
