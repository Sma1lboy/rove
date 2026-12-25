import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { type ReactNode, useRef } from "react"
import { CodeText } from "../../artifacts/notebook/code-text.tsx"
import { useNear } from "../../artifacts/notebook/near.ts"
import { t } from "../../i18n/index.ts"
import { CopiedNote, useCopied } from "../../ui/controls/copy-button.tsx"
import { RICH_CODE_BUTTON, RICH_CODE_HEAD, RICH_CODE_NAME, RICH_PRE } from "../../ui/controls/rich-text.ts"

export function PaperCode({ source, language, found }: { source: string; language: string; found: ReactNode }) {
  const box = useRef<HTMLPreElement>(null)
  const near = useNear(box, { margin: 1200, stay: true })
  const { done, copy } = useCopied()
  return (
    <>
      <div className={RICH_CODE_HEAD}>
        <span className={RICH_CODE_NAME}>{language || t("rich.plainCode")}</span>
        <Button variant="row" className={RICH_CODE_BUTTON} data-md-copy="" onClick={() => void copy(source)}>
          {t(done ? "rich.copied" : "rich.copy")}
        </Button>
        <CopiedNote done={done} />
      </div>
      <pre ref={box} className={RICH_PRE}>
        <code className="font-mono">{found ?? <CodeText source={source} language={language} near={near} />}</code>
      </pre>
    </>
  )
}
