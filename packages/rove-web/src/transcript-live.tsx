import type { ScreenChat } from "@sma1lboy/rove-core/types/screen-chat.ts"
import type { ReactNode } from "react"
import { useMemo } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import type { AppModel } from "./model.ts"
import { LiveStatus, ScreenBlocks } from "./screen-chat-view.tsx"
import { liveTail, noteDetails, screenIsLive, useEngineTab, useScreenChat } from "./screen-chat.ts"
import { streamKey } from "./term-contract.ts"
import type { Entry, Transcript } from "./transcript-data.ts"
import { ToolRow, type TranscriptShow } from "./transcript-parts.tsx"
import { toast } from "./ui.ts"
import * as s from "./ui/transcript.ts"

const NOTE_SHOW: TranscriptShow = { output: true, edits: true }

export function useLiveChat(o: {
  model: AppModel
  task: TaskRow
  active: boolean
  entries: readonly Entry[]
  transcript: Transcript | null
}): { live: boolean; from: number | null; thread: ReactNode; status: ReactNode; screen: ScreenChat | null } {
  const { model, task, entries, transcript } = o
  const kind = task.rowStatus?.kind
  const engineTab = useEngineTab(model, task.id)
  const screen = useScreenChat(model, task.id, engineTab, task.engine?.protocol, o.active && transcript !== null)
  const live = screen ? screenIsLive(screen) : kind === "running" || kind === "needs-input"
  const tail = useMemo(() => (screen && live ? liveTail(entries, screen.blocks) : null), [screen, live, entries])
  const details = useMemo(() => {
    const out = new Map<number, ReactNode>()
    if (!tail || !transcript) return out
    for (const [at, detail] of noteDetails(transcript.entries, transcript.thoughts, tail.blocks)) {
      if (detail.tools.length === 0 && detail.thoughts.length === 0) continue
      out.set(
        at,
        <>
          {detail.thoughts.map((text) => (
            <p key={text} className={s.LIVE_THOUGHT}>
              {text}
            </p>
          ))}
          {detail.tools.map((tool) => (
            <ToolRow
              key={tool.callId}
              tool={tool}
              failed={transcript.failed.has(tool.callId)}
              needle=""
              output={transcript.outputs.get(tool.callId)}
              show={NOTE_SHOW}
            />
          ))}
        </>,
      )
    }
    return out
  }, [tail, transcript])
  return {
    live,
    screen: tail ? screen : null,
    from: tail?.from ?? null,
    thread: tail && (
      <ScreenBlocks
        blocks={tail.blocks}
        details={details}
        menu={screen?.menu ?? null}
        onAnswer={(keys) =>
          engineTab &&
          void model.client
            .request("term.input", { stream: streamKey(task.id, engineTab), data: keys })
            .catch((e) => toast(String(e), "error"))
        }
      />
    ),
    status: screen && live && screen.working && <LiveStatus text={screen.status?.text ?? ""} />,
  }
}
