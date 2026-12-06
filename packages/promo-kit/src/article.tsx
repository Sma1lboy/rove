import { useCallback, useEffect, useState } from "react"
import { articlePlainText, articleRichHtml } from "./article-md.ts"
import { saveArticleToXDraft, useDraftExtension } from "./ext-bridge.ts"
import { Activity, SendStatus, Versions } from "./history.tsx"
import {
  type Action,
  type Event,
  type Item,
  type Version,
  actionBtn,
  copy,
  extOf,
  fmtSize,
  fmtTime,
  linkBtn,
  logEvent,
  mediaOf,
  postJson,
  primaryBtn,
  toast,
  vurl,
} from "./lib.ts"

type History = { versions: Version[]; events: Event[] }

export function ArticleDetail({ item, me, onChange }: { item: Item; me: string; onChange: () => void }) {
  const article = item.article!
  const ext = useDraftExtension()
  const [history, setHistory] = useState<History>({ versions: [{ posts: item.posts, by: "" }], events: [] })
  const [posts, setPosts] = useState(item.posts)
  const [viewing, setViewing] = useState(-1)
  const [savingVersion, setSavingVersion] = useState(false)
  const [drafting, setDrafting] = useState(false)
  const [status, setStatus] = useState("")
  const [draftUrl, setDraftUrl] = useState("")

  const media = mediaOf(item)
  const versions = history.versions
  const current = versions[versions.length - 1].posts
  const dirty = JSON.stringify(posts) !== JSON.stringify(current)
  const shown = viewing < 0 ? versions.length - 1 : viewing

  const loadHistory = useCallback(
    () =>
      fetch(`/api/items/${item.id}/history`)
        .then((r) => (r.ok ? r.json() : null))
        .then((h: History | null) => h && setHistory(h)),
    [item.id],
  )
  useEffect(() => {
    document.title = `${item.title} · Rove 宣发包`
    loadHistory()
  }, [item.title, loadHistory])

  const act = (action: Action, post = 0) => {
    logEvent(item.id, action, post).then(() => {
      loadHistory()
      if (action === "send" || action === "draft") onChange()
    })
  }

  const downloadImages = () => {
    const list = [
      ...(item.cover ? [{ key: item.cover, name: `${item.id}-00-cover.${extOf(item.cover)}` }] : []),
      ...media.map((m, i) => ({
        key: m.key,
        name: `${item.id}-${String(i + 1).padStart(2, "0")}-${m.key.split("/").pop()}`,
      })),
    ]
    for (const { key, name } of list) {
      const a = document.createElement("a")
      a.href = `${vurl(key)}?dl=${encodeURIComponent(name)}`
      a.download = name
      a.click()
    }
    act("download")
    toast(`正在下载 ${list.length} 张配图`)
  }

  const copyRichFallback = async () => {
    const html = articleRichHtml(item.title, article.blocks)
    const plain = articlePlainText(item.title, article.blocks)
    let ok = false
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/html": new Blob([html], { type: "text/html" }),
            "text/plain": new Blob([plain], { type: "text/plain" }),
          }),
        ])
        ok = true
      }
    } catch {}
    if (!ok) ok = await copy(article.markdown)
    act("copy")
    window.open("https://x.com/compose/articles", "_blank", "noopener")
    toast(ok ? "已复制带排版富文本并打开 X Articles，直接粘贴即可" : "打开了 X Articles，请手动复制正文", 6000)
  }

  const onSaveToXDraft = async () => {
    if (!ext.installed) {
      location.hash = "#/extension"
      return
    }
    setDrafting(true)
    setDraftUrl("")
    setStatus("正在准备封面和配图…")
    try {
      const res = await saveArticleToXDraft(item, (msg) => setStatus(msg))
      setDraftUrl(res.draftUrl)
      setStatus("")
      act("draft")
      toast("已存进你的 X Articles 草稿箱！", 6000)
    } catch (e) {
      setStatus("")
      toast(`存草稿失败：${(e as Error).message}`, 7000)
    } finally {
      setDrafting(false)
    }
  }

  const pick = (i: number) => {
    setPosts(versions[i].posts)
    setViewing(i)
  }

  const saveHooks = async () => {
    setSavingVersion(true)
    const r = await postJson(`/api/items/${item.id}/versions`, { posts: posts.map((p) => p.trim()) })
    setSavingVersion(false)
    if (!r.ok) return toast(`保存失败：${r.status}`, 5000)
    const { versions: next } = await r.json()
    setHistory((h) => ({ ...h, versions: next }))
    setPosts(next[next.length - 1].posts)
    setViewing(-1)
    toast(`已保存为 v${next.length}`)
    onChange()
  }

  const hasHooks = posts.some((p) => p.trim() && p.trim() !== item.title.trim())

  return (
    <div className="max-w-3xl">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-mono text-meta text-accent">X ARTICLE · 长文</span>
        {ext.installed ? (
          <span className="font-mono text-meta text-success">✓ 存草稿扩展 v{ext.version} 已连接</span>
        ) : (
          <a href="#/extension" className="font-mono text-meta text-accent hover:underline">
            安装扩展开启一键存草稿 →
          </a>
        )}
      </div>

      <h1 className="mt-1 text-display font-semibold">{item.title}</h1>
      {article.subtitle && <p className="mt-1.5 text-title text-muted">{article.subtitle}</p>}
      <p className="mt-1.5 mb-2 font-mono text-meta text-subtle">
        {[
          `${media.length + (item.cover ? 1 : 0)} 张图`,
          media.length > 0 && fmtSize(media.reduce((sum, m) => sum + m.size, 0)),
          item.created && `创建 ${fmtTime(item.created)}`,
          item.updated && `更新 ${fmtTime(item.updated)}`,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <SendStatus sends={item.sends} me={me} />

      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-md border border-line bg-surface p-3.5">
        <button type="button" className={primaryBtn} disabled={drafting} onClick={onSaveToXDraft}>
          {drafting ? status || "正在写入 X 草稿…" : ext.installed ? "一键存到 X 草稿" : "安装扩展 · 一键存 X 草稿"}
        </button>
        {!ext.installed && (
          <button type="button" className={actionBtn} onClick={copyRichFallback}>
            复制富文本 + 打开 X
          </button>
        )}
        <button type="button" className={linkBtn} onClick={downloadImages}>
          下载全部配图
        </button>
        <button
          type="button"
          className={linkBtn}
          onClick={async () => {
            const ok = await copy(article.markdown)
            if (ok) act("copy")
            toast(ok ? "已复制 Markdown 全文" : "复制失败")
          }}
        >
          复制 Markdown
        </button>
        {draftUrl && (
          <a
            href={draftUrl}
            target="_blank"
            rel="noreferrer"
            className="ml-auto font-mono text-meta font-semibold text-success hover:underline"
          >
            打开刚存的 X 草稿 ↗
          </a>
        )}
      </div>

      <article className="mt-6 space-y-5 rounded-md border border-line bg-surface p-5 sm:p-7">
        {item.cover && (
          <div className="overflow-hidden rounded-md border border-line bg-inset">
            <img className="aspect-[5/2] w-full object-cover" src={vurl(item.cover)} alt="Cover" />
          </div>
        )}
        {article.blocks.map((b, idx) => {
          if (b.kind === "image") {
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: article blocks preserve authored order
              <figure key={`${b.key}-${idx}`} className="my-5">
                <a href={vurl(b.key)} target="_blank" rel="noreferrer" className="block">
                  <img
                    className="w-full rounded-md border border-line bg-inset"
                    src={vurl(b.key)}
                    alt={b.caption || ""}
                    loading="lazy"
                  />
                </a>
                {b.caption && <figcaption className="mt-2 text-center text-meta text-subtle">{b.caption}</figcaption>}
              </figure>
            )
          }
          if (b.kind === "code") {
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: article blocks preserve authored order
              <div key={`code-${idx}`} className="overflow-hidden rounded-md border border-line bg-inset">
                <div className="flex items-center justify-between border-b border-line px-3 py-1.5 font-mono text-meta text-subtle">
                  <span>{b.lang}</span>
                  <button
                    type="button"
                    className={linkBtn}
                    onClick={async () => toast((await copy(b.code)) ? "已复制代码" : "复制失败")}
                  >
                    复制
                  </button>
                </div>
                <pre className="overflow-x-auto p-3.5 font-mono text-meta leading-relaxed text-ink">
                  <code>{b.code}</code>
                </pre>
              </div>
            )
          }
          return (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: article blocks preserve authored order
              key={`html-${idx}`}
              className="space-y-3 text-title leading-relaxed text-ink [&_a]:text-accent [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-accent [&_blockquote]:pl-3.5 [&_blockquote]:text-muted [&_code]:rounded-xs [&_code]:bg-inset [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-meta [&_h2]:pt-3 [&_h2]:text-display [&_h2]:font-semibold [&_ol]:list-decimal [&_ol]:space-y-2 [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5"
              // biome-ignore lint/security/noDangerouslySetInnerHtml: authored HTML generated by article-md behind Access
              dangerouslySetInnerHTML={{ __html: b.html }}
            />
          )
        })}
      </article>

      {hasHooks && (
        <section className="mt-6 rounded-md border border-line bg-surface p-4">
          <h2 className="mb-3 font-mono text-meta font-semibold text-subtle">配发引流主帖 Hook</h2>
          <div className="space-y-3">
            {posts.map((p, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: launch hooks preserve order
              <div key={i} className="rounded-sm border border-line bg-paper p-3">
                <textarea
                  value={p}
                  rows={Math.max(3, p.split("\n").length)}
                  onChange={(e) => setPosts((ps) => ps.map((x, j) => (j === i ? e.target.value : x)))}
                  aria-label={`引流主帖 ${i + 1}`}
                  className="block w-full resize-y bg-transparent text-title leading-relaxed text-ink outline-none"
                />
                <div className="mt-2 flex justify-end gap-3">
                  <button
                    type="button"
                    className={linkBtn}
                    onClick={async () => {
                      if (await copy(p.trim())) {
                        act("copy", i)
                        toast(`引流主帖 ${i + 1} 已复制`)
                      }
                    }}
                  >
                    复制主帖
                  </button>
                  <button
                    type="button"
                    className={linkBtn}
                    onClick={() => {
                      act("send", i)
                      window.open(
                        `https://x.com/intent/post?text=${encodeURIComponent(p.trim())}`,
                        "_blank",
                        "noopener",
                      )
                    }}
                  >
                    打开发帖框 ↗
                  </button>
                </div>
              </div>
            ))}
          </div>
          {dirty && (
            <div className="mt-3 flex items-center justify-end gap-3 border-t border-line pt-3 text-meta">
              <button type="button" className={actionBtn} disabled={savingVersion} onClick={saveHooks}>
                保存为 v{versions.length + 1}
              </button>
              <button type="button" className={linkBtn} onClick={() => pick(versions.length - 1)}>
                放弃
              </button>
            </div>
          )}
        </section>
      )}

      <div className="mt-8 grid gap-6 border-t border-line pt-5 sm:grid-cols-2">
        <Versions versions={versions} viewing={shown} me={me} onPick={pick} />
        <Activity events={history.events} me={me} />
      </div>
    </div>
  )
}
