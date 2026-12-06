export type ArticleBlock =
  | { kind: "html"; html: string; check: string }
  | { kind: "image"; key: string; caption?: string }
  | { kind: "code"; lang: string; code: string }

export type Article = {
  subtitle?: string
  markdown: string
  blocks: ArticleBlock[]
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

export function inlineHtml(raw: string): string {
  const codeTokens: string[] = []
  let s = raw.replace(/`([^`]+)`/g, (_, code: string) => {
    const idx = codeTokens.push(`<code>${esc(code)}</code>`) - 1
    return `@@KITCODE${idx}@@`
  })
  s = esc(s)
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>')
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
  s = s.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>")
  return s.replace(/@@KITCODE(\d+)@@/g, (_, idx: string) => codeTokens[Number(idx)] ?? "")
}

const plainPhrase = (html: string) => {
  const text = html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim()
  const words = text.split(" ").filter(Boolean)
  return words.slice(-5).join(" ") || text.slice(0, 32)
}

export function parseArticleMarkdown(
  markdown: string,
  resolveImage: (src: string) => string | undefined,
  subtitle?: string,
): ArticleBlock[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n")
  const blocks: ArticleBlock[] = []
  let htmlParts: string[] = []

  const flushHtml = () => {
    if (!htmlParts.length) return
    const html = htmlParts.join("\n")
    blocks.push({ kind: "html", html, check: plainPhrase(html) })
    htmlParts = []
  }

  if (subtitle?.trim()) {
    htmlParts.push(`<p><em>${inlineHtml(subtitle.trim())}</em></p>`)
  }

  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed || /^---+$/.test(trimmed)) {
      i++
      continue
    }

    const fence = trimmed.match(/^```([\w-]*)$/)
    if (fence) {
      flushHtml()
      const lang = fence[1] || "Bash"
      const codeLines: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length) i++
      blocks.push({ kind: "code", lang, code: codeLines.join("\n") })
      continue
    }

    const img = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/)
    if (img) {
      const key = resolveImage(img[2].trim())
      if (key) {
        flushHtml()
        blocks.push({ kind: "image", key, caption: img[1].trim() || undefined })
      }
      i++
      continue
    }

    const heading = trimmed.match(/^#{2,3}\s+(.+)$/)
    if (heading) {
      htmlParts.push(`<h2>${inlineHtml(heading[1].trim())}</h2>`)
      i++
      continue
    }

    if (trimmed.startsWith("> ")) {
      const quoteLines: string[] = []
      while (i < lines.length && lines[i].trim().startsWith("> ")) {
        quoteLines.push(lines[i].trim().slice(2))
        i++
      }
      htmlParts.push(`<blockquote>${inlineHtml(quoteLines.join(" "))}</blockquote>`)
      continue
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(`<li>${inlineHtml(lines[i].trim().replace(/^[-*]\s+/, ""))}</li>`)
        i++
      }
      htmlParts.push(`<ul>\n${items.join("\n")}\n</ul>`)
      continue
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(`<li>${inlineHtml(lines[i].trim().replace(/^\d+\.\s+/, ""))}</li>`)
        i++
      }
      htmlParts.push(`<ol>\n${items.join("\n")}\n</ol>`)
      continue
    }

    const paraLines: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^---+$/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith("```") &&
      !/^!\[[^\]]*\]\([^)]+\)$/.test(lines[i].trim()) &&
      !/^#{2,3}\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith("> ") &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim())
      i++
    }
    if (paraLines.length) {
      htmlParts.push(`<p>${inlineHtml(paraLines.join(" "))}</p>`)
    }
  }

  flushHtml()
  return blocks
}

export function articleRichHtml(title: string, blocks: ArticleBlock[]): string {
  const parts = [`<h1>${esc(title)}</h1>`]
  for (const b of blocks) {
    if (b.kind === "html") parts.push(b.html)
    else if (b.kind === "code") parts.push(`<pre><code>${esc(b.code)}</code></pre>`)
  }
  return parts.join("\n")
}

export function articlePlainText(title: string, blocks: ArticleBlock[]): string {
  const parts = [title]
  for (const b of blocks) {
    if (b.kind === "html") {
      parts.push(
        b.html
          .replace(/<\/(p|h2|li|blockquote)>/g, "\n")
          .replace(/<[^>]+>/g, "")
          .replace(/&amp;/g, "&")
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&quot;/g, '"')
          .trim(),
      )
    } else if (b.kind === "code") {
      parts.push(b.code)
    }
  }
  return parts.filter(Boolean).join("\n\n")
}
