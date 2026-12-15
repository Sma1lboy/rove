import type { GroupThread } from "@sma1lboy/rove-core/bots/group.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "./bot-avatar.tsx"
import { t } from "./i18n/index.ts"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { CHIPS_ROW, chipClass } from "./ui/form.ts"

export function EmptyGroup(props: {
  thread: GroupThread
  task: (id: string) => TaskRow | undefined
  fill: (text: string) => void
  edit: () => void
}) {
  const { group } = props.thread
  const off = group.members.filter((m) => !props.task(m.taskId))
  const first = group.members.find((m) => props.task(m.taskId))
  const examples = [t("bots.exampleAll"), ...(first ? [t("bots.exampleOne", { handle: first.handle })] : [])]
  return (
    <div className="mx-auto my-10 flex max-w-md flex-col items-center gap-4 px-4 text-center" data-group-empty="">
      <ul className="m-0 flex list-none flex-wrap justify-center gap-4 p-0">
        {group.members.map((m) => {
          const task = props.task(m.taskId)
          return (
            <li key={m.taskId} className="flex w-16 flex-col items-center gap-1" data-member-off={!task || undefined}>
              <BotAvatar
                task={task ?? { repo: m.id }}
                className={`block size-10 object-contain ${task ? "" : "opacity-50 grayscale"}`}
              />
              <span className="w-full truncate text-meta text-foreground">{m.name}</span>
              <span className="text-meta text-subtle-foreground">
                {t(task ? "bots.memberIdle" : "bots.memberUnavailable")}
              </span>
            </li>
          )
        })}
      </ul>
      <p className="m-0 text-body text-muted-foreground">{t("bots.emptyHow")}</p>
      <div className={`${CHIPS_ROW} justify-center`}>
        {examples.map((text) => (
          <Button
            key={text}
            variant="row"
            data-group-example=""
            className={`${chipClass()} cursor-pointer font-sans`}
            onClick={() => props.fill(text)}
          >
            {text}
          </Button>
        ))}
      </div>
      {off.length > 0 && (
        <Button variant="link" onClick={props.edit}>
          {t("bots.editGroup")}
        </Button>
      )}
    </div>
  )
}

export function GoneDraft({ text }: { text: string }) {
  if (!text.trim()) return null
  const copy = () =>
    void navigator.clipboard.writeText(text).then(
      () => toast(t("bots.copied")),
      () => {},
    )
  return (
    <div className="flex w-full flex-col items-center gap-2" data-gone-draft="">
      <p className="m-0 text-meta text-subtle-foreground">{t("bots.goneDraft")}</p>
      <p className="m-0 w-full select-text whitespace-pre-wrap break-words rounded-md bg-secondary px-3 py-2 text-left text-body text-foreground">
        {text}
      </p>
      <Button onClick={copy}>{t("bots.copy")}</Button>
    </div>
  )
}
