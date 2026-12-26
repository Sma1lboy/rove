import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Component, type ErrorInfo, type ReactNode } from "react"
import { t } from "../i18n/index.ts"
import { reloadPage } from "../lib/chunk-load.ts"
import { noteCrash } from "../rail/phone-return.ts"
import { CopyButton } from "../ui/controls/copy-button.tsx"
import { crashLog } from "./crash-log.ts"

type State = { error: Error | null; componentStack: string }

export class CrashBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, componentStack: "" }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch(_error: Error, info: ErrorInfo): void {
    noteCrash()
    this.setState({ componentStack: info.componentStack ?? "" })
  }

  render() {
    const { error, componentStack } = this.state
    if (!error) return this.props.children
    const report = [`${error.message}\n${error.stack ?? ""}`, componentStack, crashLog()].filter(Boolean).join("\n\n")
    return <CrashScreen report={report} />
  }
}

function CrashScreen({ report }: { report: string }) {
  return (
    <div className="flex h-full min-h-0 flex-col gap-3 bg-surface p-4 text-ink">
      <p className="font-sans text-title">{t("crash.title")}</p>
      <div className="flex gap-4">
        <CopyButton tone="primary" label={t("crash.copy")} text={report}>
          {t("crash.copy")}
        </CopyButton>
        <Button onClick={() => void reloadPage()}>{t("crash.reload")}</Button>
      </div>
      <pre className="min-h-0 flex-1 select-text overflow-auto whitespace-pre-wrap break-all font-mono text-meta text-muted-foreground">
        {report}
      </pre>
    </div>
  )
}
