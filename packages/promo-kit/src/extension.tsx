import { useEffect } from "react"
import { useDraftExtension } from "./ext-bridge.ts"
import { actionBtn, copy, primaryBtn, toast } from "./lib.ts"

export function ExtensionPage() {
  const ext = useDraftExtension()

  useEffect(() => {
    document.title = "一键存草稿扩展 · Rove 宣发包"
  }, [])

  return (
    <div className="max-w-2xl">
      <a href="#/" className="text-meta text-muted hover:underline">
        ← 全部素材
      </a>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <h1 className="text-display font-semibold">一键存到 X 草稿扩展</h1>
        {ext.installed ? (
          <span className="rounded-xs border border-line bg-surface px-2 py-0.5 font-mono text-meta text-success">
            ✓ 已连接 v{ext.version}
          </span>
        ) : (
          <span className="rounded-xs border border-line bg-surface px-2 py-0.5 font-mono text-meta text-subtle">
            ○ 未检测到扩展
          </span>
        )}
      </div>
      <p className="mt-1.5 text-meta text-muted">
        专门给 Rove 宣发包做的轻量 Chrome 扩展：点一下「一键存到 X 草稿」，自动用你本机 Chrome 的 X
        登录态把长文封面、标题、排版、代码块和配图填进 X Articles 草稿箱。只存草稿，绝不自动发布。
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <a
          href="/promo-kit-x-draft-extension.zip"
          download="promo-kit-x-draft-extension.zip"
          className={`${primaryBtn} inline-block hover:no-underline`}
        >
          下载 Chrome 扩展 (.zip)
        </a>
        <button
          type="button"
          className={actionBtn}
          onClick={async () =>
            toast((await copy("chrome://extensions")) ? "已复制 chrome://extensions，贴到地址栏打开" : "复制失败")
          }
        >
          复制 chrome://extensions
        </button>
      </div>

      <ol className="mt-6 space-y-3 rounded-md border border-line bg-surface p-5 text-title leading-relaxed text-ink">
        <li>
          <span className="font-mono text-meta text-accent">01 ·</span> 点上面按钮下载{" "}
          <code className="rounded-xs bg-inset px-1.5 py-0.5 font-mono text-meta">promo-kit-x-draft-extension.zip</code>{" "}
          并双击解压成一个文件夹。
        </li>
        <li>
          <span className="font-mono text-meta text-accent">02 ·</span> 新开 Chrome 标签页打开{" "}
          <code className="rounded-xs bg-inset px-1.5 py-0.5 font-mono text-meta">chrome://extensions</code>
          ，打开右上角「开发者模式」。
        </li>
        <li>
          <span className="font-mono text-meta text-accent">03 ·</span>{" "}
          点左上角「加载已解压的扩展程序」，选中刚解压出来的文件夹。回来刷新一下页面，顶部就会显示「✓ 已连接」。
        </li>
      </ol>

      <p className="mt-4 text-meta text-subtle">
        权限说明：扩展仅在 <code className="font-mono">kit.sma1lboy.me</code>（含本地调试）和{" "}
        <code className="font-mono">x.com</code> 上生效，不接触 X API，不上传任何 Cookie。
      </p>
    </div>
  )
}
