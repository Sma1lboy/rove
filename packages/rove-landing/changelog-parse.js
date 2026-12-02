(() => {
  const NOTE_CLIENTS = ["web", "tui", "ios", "android", "cli", "daemon"]
  const SCOPE_ORDER = ["web", "tui", "ios", "android", "cli", "daemon", "other"]
  const SCOPE_LABELS = {
    web: { en: "Web", zh: "网页端" },
    tui: { en: "Terminal (TUI)", zh: "终端 (TUI)" },
    ios: { en: "Phone & iPhone app", zh: "手机与 iPhone 应用" },
    android: { en: "Android app", zh: "Android 应用" },
    cli: { en: "Command line", zh: "命令行" },
    daemon: { en: "Background service", zh: "后台服务" },
    other: { en: "Other", zh: "其他" },
  }
  const BUMP_LABELS = {
    major: { en: "Major changes", zh: "重大更新" },
    minor: { en: "Minor changes", zh: "功能更新" },
    patch: { en: "Patch changes", zh: "补丁更新" },
  }
  const TYPE_LABEL = {
    feat: { en: "Feature", zh: "新功能" },
    fix: { en: "Fix", zh: "修复" },
    perf: { en: "Performance", zh: "性能" },
    refactor: { en: "Refactor", zh: "重构" },
    chore: { en: "Chore", zh: "杂项" },
    test: { en: "Test", zh: "测试" },
    ci: { en: "CI", zh: "CI" },
    docs: { en: "Docs", zh: "文档" },
    style: { en: "Style", zh: "样式" },
    build: { en: "Build", zh: "构建" },
    revert: { en: "Revert", zh: "回退" },
  }
  const CONVENTIONAL_SCOPE_MAP = {
    web: "web",
    "rove-web": "web",
    bridge: "web",
    "rove-bridge": "web",
    ios: "ios",
    "rove-ios": "ios",
    iphone: "ios",
    phone: "ios",
    mobile: "ios",
    android: "android",
    "rove-android": "android",
    tui: "tui",
    "tui-react": "tui",
    terminal: "tui",
    cli: "cli",
    api: "cli",
    daemon: "daemon",
    "rove-daemon": "daemon",
    pty: "daemon",
    "pty-host": "daemon",
    orchestrator: "daemon",
  }
  const BOLD_CLIENT_TAG = /^\*\*([a-z]+(?: · [a-z]+)*)\*\*([ \t]+|$)/
  const CONVENTIONAL_SCOPE =
    /^(?:feat|fix|refactor|perf|chore|docs|style|test|build|ci|revert)\(([a-z0-9_/-]+(?:\s*,\s*[a-z0-9_/-]+)*)\)!?:\s/

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
  }

  function inline(s) {
    return esc(s)
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/`([^`]+)`/g, '<span class="mono">$1</span>')
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
  }

  function plain(s) {
    return String(s)
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .trim()
  }

  function firstSentence(s) {
    let t = s.trim()
    const m = t.match(/^[\s\S]*?[.!?](?=\s|$)/)
    if (m) t = m[0]
    if (t.length > 230) t = `${t.slice(0, 210).replace(/\s+\S*$/, "")}…`
    return t
  }

  function classifyHeading(heading) {
    const norm = heading.trim().toLowerCase()
    if (norm === "major changes" || norm === "重大更新") return "major"
    if (norm === "minor changes" || norm === "功能更新") return "minor"
    if (norm === "patch changes" || norm === "补丁更新") return "patch"
    return norm ? "custom" : ""
  }

  function sections(bodyText) {
    const out = []
    let cur = { title: "", kind: "", raw: [] }
    bodyText
      .replace(/\r/g, "")
      .split("\n")
      .forEach((line) => {
        const h = line.match(/^#{1,6}\s+(.*)$/)
        if (h) {
          if (cur.raw.length) out.push(cur)
          const title = h[1].trim()
          cur = { title, kind: classifyHeading(title), raw: [] }
        } else cur.raw.push(line)
      })
    if (cur.raw.length) out.push(cur)
    return out.filter((s) => s.raw.join("").trim())
  }

  function bullets(raw) {
    const out = []
    let b = null
    let mode = null
    raw.forEach((line) => {
      let m = line.match(/^[-*] (.*)$/)
      if (m) {
        b = { lead: m[1], subs: [] }
        out.push(b)
        mode = "lead"
      } else if (b && (m = line.match(/^\s+[-*] (.*)$/))) {
        b.subs.push(m[1])
        mode = "sub"
      } else if (b && line.trim()) {
        if (mode === "sub") b.subs[b.subs.length - 1] += ` ${line.trim()}`
        else b.lead += ` ${line.trim()}`
      }
    })
    return out
  }

  function typeLabel(ty, lang) {
    return TYPE_LABEL[ty][lang] + (lang === "zh" ? "：" : ":")
  }

  function splitType(text) {
    const t = text.replace(/^[0-9a-f]{7,40}:\s*/i, "")
    const m = t.match(/^(\w+)(?:\([^)]*\))?!?:\s*([\s\S]+)$/)
    if (m && TYPE_LABEL[m[1].toLowerCase()]) return { type: m[1].toLowerCase(), text: m[2].trim() }
    return { type: "", text: t }
  }

  function extractScope(text) {
    const bold = BOLD_CLIENT_TAG.exec(text)
    if (bold) {
      const names = bold[1].split(" · ")
      if (names.length > 0 && names.every((n) => NOTE_CLIENTS.indexOf(n) !== -1)) {
        const primary = SCOPE_ORDER.find((c) => names.indexOf(c) !== -1) || names[0]
        return { scope: primary, text: text.slice(bold[0].length) }
      }
    }
    const stripped = text.replace(/^[0-9a-f]{7,40}:\s*/i, "")
    const conv = CONVENTIONAL_SCOPE.exec(stripped)
    if (conv?.[1]) {
      const matched = []
      conv[1].split(/[,/]/).forEach((token) => {
        const mapped = CONVENTIONAL_SCOPE_MAP[token.trim().toLowerCase()]
        if (mapped && matched.indexOf(mapped) === -1) matched.push(mapped)
      })
      if (matched.length > 0) {
        const primary = SCOPE_ORDER.find((c) => matched.indexOf(c) !== -1) || matched[0]
        return { scope: primary, text }
      }
    }
    return { scope: "other", text }
  }

  function groupByScope(entries) {
    const buckets = {}
    entries.forEach((entry) => {
      if (!buckets[entry.scope]) buckets[entry.scope] = []
      buckets[entry.scope].push(entry)
    })
    const out = []
    SCOPE_ORDER.forEach((scope) => {
      if (buckets[scope]?.length) out.push({ scope, entries: buckets[scope] })
    })
    return out
  }

  function parse(bodyText) {
    const authors = {}
    const rawGroups = []
    sections(bodyText).forEach((sec) => {
      const entries = bullets(sec.raw).map((b) => {
        const pr = b.lead.match(/\[#(\d+)\]\(([^)]+)\)/)
        const who = `${b.lead} ${b.subs.join(" ")}`.match(/\[@([\w.-]+)\]/g)
        if (who)
          who.forEach((w) => {
            authors[w.slice(2, -1)] = 1
          })
        const cleaned = b.lead
          .replace(/\[#\d+\]\([^)]*\)\s*/, "")
          .replace(/\[`[^`]*`\]\([^)]*\)\s*/, "")
          .replace(/\s*[—-]\s*\[@[\w.-]+\]\([^)]*\)\s*$/, "")
        const scoped = extractScope(cleaned)
        const split = splitType(scoped.text)
        return {
          scope: scoped.scope,
          pr: pr ? { n: pr[1], url: pr[2] } : null,
          type: split.type,
          text: firstSentence(split.text),
          subs: b.subs.map(firstSentence),
        }
      })
      if (entries.length) rawGroups.push({ title: sec.title, kind: sec.kind, entries })
    })

    const hasSignificantBump = rawGroups.some((g) => g.title && g.kind !== "patch")
    const groups = []
    if (hasSignificantBump) {
      rawGroups.forEach((g) => {
        groups.push({ title: g.title, kind: g.kind, sections: groupByScope(g.entries) })
      })
    } else {
      const all = []
      rawGroups.forEach((g) => {
        g.entries.forEach((e) => all.push(e))
      })
      if (all.length) groups.push({ title: "", kind: "", sections: groupByScope(all) })
    }
    const hasScopedEntries = groups.some((g) => g.sections.some((s) => s.scope !== "other"))
    return { groups, authors: Object.keys(authors), hasScopedEntries }
  }

  function trNode(tag, cls, src) {
    return `<${tag}${cls ? ` class="${cls}"` : ""} data-src="${esc(plain(src))}" data-en="${esc(inline(src))}">${inline(src)}</${tag}>`
  }

  function item(e, lang) {
    const pr = e.pr ? `<a class="pr" href="${esc(e.pr.url)}">#${esc(e.pr.n)}</a>` : '<span class="pr"></span>'
    const tag = e.type ? `<span class="tag" data-type="${esc(e.type)}">${esc(typeLabel(e.type, lang))}</span> ` : ""
    const subs = e.subs.length
      ? `<div class="sub">${e.subs.map((s) => trNode("div", "", s)).join("")}</div>`
      : ""
    return `<li class="ent">${pr}<div class="ent-b">${tag}${trNode("span", "", e.text)}${subs}</div></li>`
  }

  function bumpHeading(g, lang) {
    if (!g.title) return ""
    if (BUMP_LABELS[g.kind]) {
      return `<p class="grp" data-bump="${esc(g.kind)}">${esc(BUMP_LABELS[g.kind][lang])}</p>`
    }
    return trNode("p", "grp", g.title)
  }

  function renderScope(sec, showHeading, lang) {
    const head = showHeading
      ? `<p class="scope-h"><span class="scope-t" data-scope="${esc(sec.scope)}">${esc(SCOPE_LABELS[sec.scope][lang])}</span><span class="scope-c">${sec.entries.length}</span></p>`
      : ""
    return `<div class="scope">${head}<ul class="ents">${sec.entries.map((e) => item(e, lang)).join("")}</ul></div>`
  }

  function describe(parsed, lang) {
    return parsed.groups
      .map((g) => {
        const inner = g.sections.map((s) => renderScope(s, parsed.hasScopedEntries, lang)).join("")
        const head = bumpHeading(g, lang)
        return head ? `<div class="bump">${head}${inner}</div>` : inner
      })
      .join("")
  }

  function renderRelease(rel, lang) {
    const ver = (rel.tag_name || "").replace(/^v/, "") || "?"
    const parsed = parse(rel.body || "")
    const by = parsed.authors.length ? parsed.authors.join(", ") : (rel.author && rel.author.login) || "CI"
    const desc =
      describe(parsed, lang) ||
      `<ul class="ents"><li class="ent"><span class="pr"></span><div class="ent-b">${trNode("span", "", "No changeset text published under this tag.")}</div></li></ul>`
    return `<article class="rel"><h3 class="rel-v mono">${esc(ver)}</h3><p class="rel-m"><span>${esc((rel.published_at || "").slice(0, 10))}</span><span>${esc(by)}</span></p><div class="rel-b">${desc}</div></article>`
  }

  globalThis.RoveChangelogParse = {
    SCOPE_LABELS,
    BUMP_LABELS,
    typeLabel,
    parse,
    describe,
    renderRelease,
  }
})()
