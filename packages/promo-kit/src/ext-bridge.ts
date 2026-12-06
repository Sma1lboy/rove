import { useEffect, useState } from "react"
import { type Item, mimeOf, vurl } from "./lib.ts"

export type ImageAsset = { dataUrl: string; name: string; mime: string }

export function useDraftExtension() {
  const [version, setVersion] = useState(() => document.documentElement.dataset.kitXDraftExt ?? "")

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source === window && e.data?.type === "KIT_X_DRAFT_READY" && typeof e.data.version === "string") {
        setVersion(e.data.version)
      }
    }
    window.addEventListener("message", onMsg)
    window.postMessage({ type: "KIT_X_DRAFT_PING" }, "*")
    const t = setTimeout(() => window.postMessage({ type: "KIT_X_DRAFT_PING" }, "*"), 600)
    return () => {
      clearTimeout(t)
      window.removeEventListener("message", onMsg)
    }
  }, [])

  return { installed: Boolean(version), version }
}

async function fetchAsDataUrl(key: string): Promise<ImageAsset> {
  const r = await fetch(vurl(key))
  if (!r.ok) throw new Error(`拉取图片失败：${key} (${r.status})`)
  const blob = await r.blob()
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error(`读取图片失败：${key}`))
    reader.readAsDataURL(blob)
  })
  const name = key.split("/").pop() || "image.jpg"
  const mime = blob.type || mimeOf(key)
  return { dataUrl, name, mime }
}

export async function saveArticleToXDraft(
  item: Item,
  onProgress: (msg: string) => void,
): Promise<{ draftUrl: string }> {
  const article = item.article
  if (!article) throw new Error("该素材不是长文")

  onProgress("正在准备封面和配图…")
  const cover = item.cover ? await fetchAsDataUrl(item.cover) : null
  const imageKeys = [...new Set(article.blocks.filter((b) => b.kind === "image").map((b) => b.key))]
  const images: Record<string, ImageAsset> = {}
  for (let i = 0; i < imageKeys.length; i++) {
    onProgress(`正在准备配图（${i + 1}/${imageKeys.length}）…`)
    images[imageKeys[i]] = await fetchAsDataUrl(imageKeys[i])
  }

  const requestId = `kit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      window.removeEventListener("message", onEvent)
      reject(new Error("等待扩展响应超时，请确认扩展已启用并重试"))
    }, 180000)

    const onEvent = (e: MessageEvent) => {
      if (e.source !== window || e.data?.type !== "KIT_SAVE_X_DRAFT_EVENT" || e.data.requestId !== requestId) return
      if (e.data.stage === "progress" && e.data.message) {
        onProgress(e.data.message)
      } else if (e.data.stage === "done") {
        clearTimeout(timer)
        window.removeEventListener("message", onEvent)
        resolve({ draftUrl: e.data.draftUrl || "https://x.com/compose/articles" })
      } else if (e.data.stage === "error") {
        clearTimeout(timer)
        window.removeEventListener("message", onEvent)
        reject(new Error(e.data.error || "写入 X 草稿失败"))
      }
    }

    window.addEventListener("message", onEvent)
    onProgress("正在唤醒扩展并打开 X Articles…")
    window.postMessage(
      {
        type: "KIT_SAVE_X_DRAFT",
        requestId,
        payload: {
          title: item.title,
          cover,
          blocks: article.blocks,
          images,
        },
      },
      "*",
    )
  })
}
