import type { FileNews } from "@sma1lboy/rove-core/types/engine.ts"
import { t } from "../../i18n/index.ts"
import { FILE_NEWS_FILE, FILE_NEWS_LINE, FILE_NEWS_LIST, FILE_NEWS_ROW, FILE_NEWS_SIGN } from "../../ui/chat/bot.ts"
import { ChatFoldRow } from "../../ui/chat/transcript-row.tsx"

export function fileNewsTitle({ name, files }: FileNews): string {
  const soul = files.some((file) => file.name === "SOUL.md")
  return [
    ...(name === undefined ? [] : [t("bots.newsName")]),
    ...(soul ? [t("bots.newsSoul")] : []),
    ...(files.length > (soul ? 1 : 0) ? [t("bots.newsMemory")] : []),
  ].join(" · ")
}

export function FileNewsRow({ news }: { news: FileNews }) {
  return (
    <ChatFoldRow fit className={FILE_NEWS_ROW} data-tp-part="file-news" summary={<span>{fileNewsTitle(news)}</span>}>
      <div className={FILE_NEWS_LIST}>
        {news.name !== undefined && <p className={FILE_NEWS_FILE}>{t("bots.newsNow", { name: news.name })}</p>}
        {news.files.map((file) => (
          <section key={file.name}>
            <p className={FILE_NEWS_FILE}>{file.name}</p>
            {file.lines.map((line, i) => (
              <p key={`${i}${line}`} className={FILE_NEWS_LINE} data-gone={line.startsWith("-") || undefined}>
                <span className={FILE_NEWS_SIGN}>{line[0]}</span>
                <span>{line.slice(2).replace(/^\s*[-*+] /, "")}</span>
              </p>
            ))}
            {(file.deleted || file.reread) && (
              <p className={FILE_NEWS_LINE}>{t(file.deleted ? "bots.newsDeleted" : "bots.newsReread")}</p>
            )}
          </section>
        ))}
      </div>
    </ChatFoldRow>
  )
}
