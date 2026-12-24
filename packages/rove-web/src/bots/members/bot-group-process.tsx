import { groupTab } from "@sma1lboy/rove-core/engine/session/group-tab.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { t } from "../../i18n/index.ts"
import { TranscriptView } from "../../transcript/transcript-view.tsx"
import { stopMember } from "../bot-group-activity.tsx"
import type { SideProps } from "../bot-group-side.tsx"

export function ProcessPane(props: SideProps & { member: string }) {
  const member = props.group.members.find((m) => m.taskId === props.member)
  const task = props.task(props.member)
  const run = props.runs?.find((r) => r.member.taskId === props.member)
  if (!member || !task) return <p className="m-0 p-4 text-muted-foreground">{t("bots.memberUnavailable")}</p>
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-group-process={member.handle}>
      <div className="flex min-h-10 flex-none items-center gap-2 border-b-hairline border-border px-3.5">
        <span className="min-w-0 flex-1 truncate font-medium">{member.name}</span>
        {run?.working && (
          <>
            <span className="flex flex-none items-center gap-1 font-sans text-meta text-success">
              {t(run.typing ? "bots.memberTyping" : "bots.memberWorking")}
              <Dots />
            </span>
            <Button
              variant="link"
              className="flex-none"
              aria-label={t("bots.stopOne", { name: member.name })}
              onClick={() => stopMember(props.model, props.group.id, run.trigger ?? 0, member, props.reload)}
            >
              {t("bots.stopReplies")}
            </Button>
          </>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        <TranscriptView model={props.model} task={task} active tab={groupTab(props.group.id)} />
      </div>
    </div>
  )
}
