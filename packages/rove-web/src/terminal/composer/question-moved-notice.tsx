import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { t } from "../../i18n/index.ts"
import { INTERRUPTED_NOTICE } from "../../ui/shell/shell.ts"

export function QuestionMovedNotice({ moved, open }: { readonly moved: boolean; readonly open: boolean }) {
  if (!moved) return null
  return (
    <Arrive fresh plain leave={() => true}>
      <div className={`m-1 ${INTERRUPTED_NOTICE}`} role="alert" data-question-moved="">
        {t(open ? "chatbar.questionChanged" : "chatbar.questionClosed")}
      </div>
    </Arrive>
  )
}
