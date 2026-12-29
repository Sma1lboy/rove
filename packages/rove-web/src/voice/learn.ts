import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { once } from "../lib/press/once.ts"
import { toast } from "../ui.ts"

export interface Heard {
  readonly base: string
  readonly spans: readonly (readonly [number, number])[]
}

interface Learned {
  readonly term: string
  readonly spoken: string
}

export function afterTake(
  heard: Heard | null,
  before: string,
  next: string,
  at: number,
  end: number,
  take: readonly [number, number],
): Heard {
  const shift = next.length - before.length
  const kept =
    heard?.base === before
      ? heard.spans
          .filter(([s, e]) => e <= at || s >= end)
          .map(([s, e]): readonly [number, number] => (s >= end ? [s + shift, e + shift] : [s, e]))
      : []
  return { base: next, spans: [...kept, take] }
}

export async function learnFromSend(client: BridgeClient, heard: Heard, sent: string): Promise<void> {
  if (sent === heard.base) return
  let learned: readonly Learned[]
  try {
    const reply = await client.request<{ learned?: Learned[] }>("voice.learn", {
      base: heard.base,
      spans: heard.spans,
      sent,
    })
    learned = reply.learned ?? []
  } catch {
    return
  }
  if (learned.length === 0) return
  const pairs = learned.map((l) => t("voice.learnedPair", { spoken: l.spoken, term: l.term })).join(", ")
  const id = learned.map((l) => `${l.spoken}>${l.term}`).join(",")
  toast(t("voice.learned", { pairs }), "info", {
    label: t("voice.undo"),
    run: () =>
      void once(
        `unlearn:${id}`,
        "",
        () =>
          client.request("voice.unlearn", { learned }).then(
            () => toast(t("voice.unlearned")),
            () => toast(t("voice.unlearnFailed"), "error"),
          ),
        { silent: true },
      ),
  })
}
