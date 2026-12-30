import { relaunchSelf } from "@sma1lboy/rove-api/cli/self-relaunch.ts"
import { CATALOGS, type LocaleId } from "@sma1lboy/rove-core/i18n/catalog.ts"
import { interpolate, lookup } from "@sma1lboy/rove-core/i18n/lookup.ts"
import { readPersistedUiPrefs } from "@sma1lboy/rove-core/lib/node/persisted-ui-prefs.ts"
import { breakingVersionsCrossed } from "@sma1lboy/rove-core/version.ts"
import { flushClientLog, logClient, logClientError } from "@sma1lboy/rove-daemon/client/client-log.ts"
import { connectIfRunning } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { alreadyFollowed, coreToFollow, followedBy } from "@sma1lboy/rove-daemon/client/follow.ts"
import { type TakeOver, createTakeOver } from "@sma1lboy/rove-daemon/client/take-over.ts"
import { isNewerSemver } from "@sma1lboy/rove-daemon/version.ts"

const LOOK_AGAIN_MS = 5_000

export async function followDaemon(env: Readonly<Record<string, string>> = {}): Promise<void> {
  if (alreadyFollowed()) return
  const core = await coreToFollow().catch(() => null)
  if (!core) return
  logClient("follow", `running on Rove ${core.version}, which the daemon runs on`)
  await flushClientLog()
  const next = followedBy(core, process.argv.slice(2))
  await relaunchSelf({ renderer: null, proc: next.proc, env: { ...next.env, ...env } })
}

export type Say = (sentence: string) => void

export function sentenceFor(done: TakeOver, locale: LocaleId): string | null {
  const say = (key: string, params: Record<string, string>) =>
    interpolate(lookup(CATALOGS[locale], `update.takeOver.${key}`) ?? "", params)
  if (done.kind === "led" && isNewerSemver(done.from, done.version))
    return say("older", { from: done.from, version: done.version })
  if (done.kind !== "failed") return null
  if (done.stays === null) return say("down", { version: done.version })
  return say(done.service ? "service" : "failed", { version: done.version, daemon: done.stays })
}

export async function joinDaemon(say: Say, takeOver = createTakeOver({ breaks: crosses })): Promise<void> {
  const done = await takeOver().catch((err: unknown): TakeOver => {
    logClientError("take-over", err)
    return { kind: "leave" }
  })
  if (done.kind === "wait") {
    setTimeout(() => void joinDaemon(say, takeOver), LOOK_AGAIN_MS).unref()
    return
  }
  if (done.kind === "led" || done.kind === "failed") logClient("take-over", JSON.stringify(done))
  const sentence = sentenceFor(done, readPersistedUiPrefs("claude").locale)
  if (sentence) say(sentence)
}

const crosses = (from: string, to: string) => breakingVersionsCrossed(from, to).length > 0

export async function tellWindows(sentence: string): Promise<void> {
  const client = await connectIfRunning()
  if (!client) return
  const at = sentence.search(/(?<=[:：，。])(?=.)|(?<=[.,])(?=\s)/)
  const [title, body] = at > 0 ? [sentence.slice(0, at), sentence.slice(at).trim()] : [sentence, undefined]
  await client.request("notice.send", { title, body, kind: "error", source: "Rove" }).finally(() => client.close())
}
