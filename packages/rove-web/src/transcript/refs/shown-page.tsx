import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { browserHost } from "../../browser/browser-tabs.ts"
import { localAddress } from "../../browser/browser-url.ts"
import { openLinkedFile } from "../../docs/doc-links.tsx"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { type ShownPage, roveApiBrief } from "../../mods/rove-api-brief.ts"
import { ICONS } from "../../panels/panel-icons.ts"
import { openBrowser, openDiff, showPanel } from "../../panels/panel-state.ts"
import { followLinkTo } from "../../shell/nav-history.ts"
import { BOT_LINE, BOT_LINE_TEXT, PAGE_OPENS } from "../../ui/chat/bot.ts"
import type { ToolLine } from "../transcript-data.ts"

const TARGET = /"target":\s*(\{[^{}]*\})/
const VIEWS: readonly unknown[] = ["browser", "files", "diff"] satisfies readonly ShownPage["view"][]

function answeredPage(output: string): ShownPage | null {
  const raw = output.match(TARGET)?.[1]
  if (!raw || !/"shown":\s*\d/.test(output)) return null
  try {
    const page = JSON.parse(raw) as ShownPage
    return VIEWS.includes(page.view) ? page : null
  } catch {
    return null
  }
}

export function shownPage(tool: ToolLine, output = ""): ShownPage | null {
  const brief = roveApiBrief(tool.input, () => undefined)
  return brief ? (answeredPage(output) ?? brief.page ?? null) : null
}

export function pagesShown(
  tools: readonly ToolLine[],
  outputs: ReadonlyMap<string, string>,
  done: (callId: string) => boolean,
): ReadonlyMap<ToolLine, ShownPage> {
  const last = new Map<string, readonly [ToolLine, ShownPage]>()
  for (const tool of tools) {
    const page = done(tool.callId) ? shownPage(tool, outputs.get(tool.callId)) : null
    if (page) last.set(JSON.stringify([page.view, page.url, page.path]), [tool, page])
  }
  return new Map(last.values())
}

const pageLabel = ({ view, url, path }: ShownPage): string =>
  url
    ? t("rove.pageOpen", { name: browserHost(url) })
    : path
      ? t("rove.pageOpen", { name: path.slice(path.lastIndexOf("/") + 1) })
      : t(view === "diff" ? "rove.pageOpenChanges" : "rove.pageOpenFiles")

function openPage(model: AppModel, taskId: string, { view, url, path }: ShownPage): void {
  followLinkTo(model, taskId)
  if (url) openBrowser(taskId, localAddress(url) ?? url)
  else if (view === "diff") openDiff({ taskId, path: path ?? ".", scope: "working" }, path ? undefined : true)
  else if (path) openLinkedFile(model, taskId, path)
  else showPanel(taskId, view)
}

export function PageButton({ model, taskId, page }: { model: AppModel; taskId: string; page: ShownPage }) {
  return (
    <Button
      variant="row"
      className={`${BOT_LINE} ${PAGE_OPENS}`}
      data-tp-part="shown-page"
      onClick={() => openPage(model, page.taskId ?? taskId, page)}
    >
      <Icon name={page.view === "files" && page.path ? "file" : ICONS[page.view]} size="md" />
      <span className={BOT_LINE_TEXT}>{pageLabel(page)}</span>
      <Chevron right />
    </Button>
  )
}
