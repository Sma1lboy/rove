(() => {
  const PER = 20
  const API = `https://api.github.com/repos/Sma1lboy/rove/releases?per_page=${PER}`
  const RELEASES_URL = "https://github.com/Sma1lboy/rove/releases"
  const parser = globalThis.RoveChangelogParse

  const body = document.getElementById("revBody")
  const statusRow = document.getElementById("loading")
  const statusMsg = document.getElementById("revStatusMsg")
  const totalLine = document.getElementById("revTotal")
  if (!parser || !body || !statusRow || !statusMsg || !totalLine) return
  const SEEDED = body.querySelectorAll(".rel").length

  let LANG = "en"
  try {
    const fromUrl = new URLSearchParams(location.search).get("lang")
    const stored = localStorage.getItem("rove_lang")
    const nav = (navigator.language || "").toLowerCase().indexOf("zh") === 0 ? "zh" : "en"
    LANG = fromUrl === "zh" || fromUrl === "en" ? fromUrl : stored === "zh" || stored === "en" ? stored : nav
  } catch {
    LANG = "en"
  }

  const STATIC = {
    "meta.title": { en: "Rove: changelog", zh: "Rove：更新日志" },
    "meta.desc": {
      en: "Every published release of Rove, newest first: version, date and the changes that shipped under it.",
      zh: "Rove 的每一个已发布版本，最新在上：版本号、日期，以及随该版本发出的改动。",
    },
    skip: { en: "Skip to content", zh: "跳到正文" },
    "nav.docs": { en: "Docs", zh: "文档" },
    "nav.bots": { en: "Bots", zh: "Bots" },
    "nav.plugins": { en: "Plugins", zh: "插件" },
    "nav.themes": { en: "Themes", zh: "主题" },
    "nav.changelog": { en: "Changelog", zh: "更新日志" },

    h1: { en: "Changelog", zh: "更新日志" },
    lede: {
      en: "Every published release of Rove, newest first. Each entry is a version tag, and each line under it is one change that shipped with that tag.",
      zh: "Rove 的每一个已发布版本，最新在上。每个条目是一个版本 tag，其下每一行是随该 tag 发出的一处改动。",
    },
    "upd.hint": { en: "Click to copy", zh: "点击复制" },
    "upd.alts": { en: "or pin one", zh: "或指定一个" },
    platform: {
      en: "Takes the newest build on your channel. A bare version pins one, and a channel name switches lines.",
      zh: "取你所在通道的最新构建。直接写版本号则钉住某一版，写通道名则切换发布线。",
    },

    "rel.h": { en: "Releases", zh: "版本" },
    "rel.p1": {
      en: "Fetched live from the repository's releases. Entries are never edited after the fact: a mistake in a shipped release is corrected by the next one. Changes are grouped into sections by client (Web, TUI, Phone & iPhone app, Android app, Command line, Background service); where a release separates patch changes from minor ones, those stay under separate headings too.",
      zh: "实时取自仓库的 releases。条目事后不再改写：已发布版本里的错误由下一个版本更正。改动按端分节展示（网页端、终端 TUI、手机与 iPhone 应用、Android 应用、命令行、后台服务）；同一次发布若区分了 patch 和 minor 改动，两者也分列在不同标题下。",
    },

    "n1.t": { en: "How a change becomes a release", zh: "一处改动怎么变成一次发布" },
    "st.th1": { en: "Stage", zh: "阶段" },
    "st.th2": { en: "Result", zh: "产物" },
    "st.th3": { en: "When", zh: "时机" },
    "f1.changeset": { en: "Changeset", zh: "Changeset" },
    "f1.s1": { en: "Written with the PR", zh: "随 PR 一起写" },
    "f1.bump": { en: "Bump", zh: "提升版本" },
    "f1.s2": { en: "Consumed on merge", zh: "合并时消费掉" },
    "f1.tag": { en: "Tag", zh: "Tag" },
    "f1.s3": { en: "Pushed to main", zh: "推到 main" },
    "f1.publish": { en: "Publish", zh: "发布" },
    "f1.s4": { en: "Installable once the test gates pass", zh: "测试门禁通过后即可安装" },
    "f1.update": { en: "Update", zh: "更新" },
    "f1.machine": { en: "On your machine", zh: "在你机器上" },
    "n1.p0": {
      en: "Every build passes the same test gates between the tag and the publish.",
      zh: "每个构建在 tag 与发布之间都要过同一套测试门禁。",
    },
    "n1.p1": {
      en: 'Each change brings its own release note. The pull request adds a Markdown file under <span class="mono">.changeset/</span>. Merging consumes those files, writes the new version and appends their text to <span class="mono">CHANGELOG.md</span>.',
      zh: '改动自带发布说明。PR 在 <span class="mono">.changeset/</span> 下加一个 Markdown 文件。合并时消费掉这些文件，写出新版本号，并把它们的正文追加进 <span class="mono">CHANGELOG.md</span>。',
    },
    "n1.p2": {
      en: 'The tag is pushed from <span class="mono">main</span>, the publish happens in CI, and the GitHub release body is that changelog entry verbatim, so this list is fetched, not written.',
      zh: 'tag 从 <span class="mono">main</span> 推出，发布在 CI 里完成，GitHub 上的 release 正文就是那条 changelog 原文，所以这份列表是抓来的，不是写的。',
    },

    "n4.t": { en: "Two channels", zh: "两条通道" },
    "n4.latest": {
      en: "The stable line: batched, reviewed releases. This is what a plain install gives you, and what the list above shows.",
      zh: "稳定线：成批、经过审阅的版本。直接安装拿到的是它，上面的列表显示的也是它。",
    },
    "n4.nightly": {
      en: 'An automated daily cut from <span class="mono">main</span>. Same test gates, but its contents have not been reviewed as a set.',
      zh: '从 <span class="mono">main</span> 每天自动切一版。测试门禁相同，但内容没有作为一整组被审阅过。',
    },
    "n4.p1": {
      en: 'You do not configure a channel. The build you are running is the channel. Update checks follow whichever one you installed from, and <span class="mono">rove update</span> with no arguments never moves you between them.',
      zh: '通道不用配置，你正在跑的那个构建就是通道。更新检查跟着你当初装的那一条走，不带参数的 <span class="mono">rove update</span> 永远不会把你换到另一条上。',
    },
    "n4.p2": {
      en: '<span class="mono">rove update list</span> browses recent versions and <span class="mono">rove update dry-run</span> prints the command without running it. Updates go through whichever package manager owns the <span class="mono">rove</span> on your <span class="mono">PATH</span>, so a new version cannot land in a shadowed prefix.',
      zh: '<span class="mono">rove update list</span> 翻最近的版本，<span class="mono">rove update dry-run</span> 只打印命令而不执行。更新走的是拥有你 <span class="mono">PATH</span> 上那个 <span class="mono">rove</span> 的包管理器，所以新版本不会装进一个被遮住的前缀里。',
    },

    "footer.allReleases": { en: "All releases", zh: "全部版本" },
    "footer.bots": { en: "Bots", zh: "Bots" },
    "footer.plugins": { en: "Plugins", zh: "插件" },
    "footer.themesLink": { en: "Themes", zh: "主题" },
    "footer.docs": { en: "docs.rove.run", zh: "docs.rove.run" },
    "footer.keybindings": { en: "Keybindings", zh: "快捷键" },
    "footer.colophon": { en: "© 2026 Sma1lboy. MIT license.", zh: "© 2026 Sma1lboy。MIT 许可证。" },
  }

  function applyStatic() {
    document.documentElement.lang = LANG === "zh" ? "zh-CN" : "en"
    document.title = STATIC["meta.title"][LANG]
    const desc = document.querySelector('meta[name="description"]')
    if (desc) desc.setAttribute("content", STATIC["meta.desc"][LANG])
    document.querySelectorAll("[data-s]").forEach((el) => {
      const v = STATIC[el.getAttribute("data-s")]
      if (v) el.innerHTML = v[LANG]
    })
  }

  const KNOWN = { "patch changes": "补丁更新", "minor changes": "功能更新", "major changes": "重大更新" }
  function hash(s) {
    let h = 5381
    let i = s.length
    while (i) h = (h * 33) ^ s.charCodeAt(--i)
    return (h >>> 0).toString(36)
  }
  function cacheGet(t) {
    try {
      return localStorage.getItem(`trzh:${hash(t)}`)
    } catch {
      return null
    }
  }
  function cacheSet(t, v) {
    try {
      localStorage.setItem(`trzh:${hash(t)}`, v)
    } catch {
      return
    }
  }
  function translate(text) {
    const trimmed = text.trim()
    if (!trimmed) return Promise.resolve("")
    const known = KNOWN[trimmed.toLowerCase()]
    if (known) return Promise.resolve(known)
    const hit = cacheGet(trimmed)
    if (hit !== null) return Promise.resolve(hit)
    const q = encodeURIComponent(trimmed)
    return fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=${q}`)
      .then((r) => {
        if (!r.ok) throw new Error("gtx")
        return r.json()
      })
      .then((d) => {
        const t = (d[0] || []).map((s) => s[0]).join("")
        if (!t) throw new Error("empty")
        cacheSet(trimmed, t)
        return t
      })
      .catch(() =>
        fetch(`https://api.mymemory.translated.net/get?langpair=en|zh-CN&q=${q}`)
          .then((r) => r.json())
          .then((d) => {
            const t = d?.responseData?.translatedText
            if (t) cacheSet(trimmed, t)
            return t || null
          })
          .catch(() => null),
      )
  }

  function translateRow(tr) {
    if (LANG !== "zh" || tr.dataset.trDone === "1") return
    tr.dataset.trDone = "1"
    const nodes = [].slice.call(tr.querySelectorAll("[data-src]"))
    let idx = 0
    function next() {
      if (LANG !== "zh") return
      const node = nodes[idx++]
      if (!node) return
      node.classList.add("tr-loading")
      translate(node.getAttribute("data-src")).then((t) => {
        if (LANG === "zh" && t) node.textContent = t
        node.classList.remove("tr-loading")
        next()
      })
    }
    next()
    next()
  }

  function enRow(tr) {
    tr.dataset.trDone = ""
    ;[].slice.call(tr.querySelectorAll("[data-src]")).forEach((n) => {
      n.classList.remove("tr-loading")
      n.innerHTML = n.getAttribute("data-en")
    })
  }

  const io =
    typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(
          (ents) => {
            ents.forEach((e) => {
              if (e.isIntersecting) translateRow(e.target)
            })
          },
          { rootMargin: "200px 0px" },
        )
      : null

  const LINK = `<a href="${RELEASES_URL}">github.com/Sma1lboy/rove/releases</a>`
  const REST = {
    en: ` Older releases are in the <a href="${RELEASES_URL}">releases list</a> and in <span class="mono">packages/rove/CHANGELOG.md</span>.`,
    zh: ` 更早的版本在 <a href="${RELEASES_URL}">releases 列表</a>和 <span class="mono">packages/rove/CHANGELOG.md</span> 里。`,
  }
  let view = { kind: "seed", n: SEEDED, floor: 0 }

  function renderStatus() {
    const v = view
    let label
    let msg
    let total
    const saved = {
      en: `Showing the ${v.n} newest releases saved in this page.${REST.en}`,
      zh: `显示本页自带的最新 ${v.n} 个版本。${REST.zh}`,
    }
    if (v.kind === "loaded") {
      label = { en: "Loaded", zh: "已加载" }
      msg = { en: "Fetched from api.github.com, newest first", zh: "取自 api.github.com，最新在上" }
      total = {
        en: `Showing ${v.n} releases${v.floor ? ` of more than ${v.floor} on record` : ""}.${REST.en}`,
        zh: `显示 ${v.n} 个版本${v.floor ? `，存档中另有超过 ${v.floor} 个` : ""}。${REST.zh}`,
      }
    } else if (v.kind === "seed") {
      label = { en: "Loading", zh: "加载中" }
      msg = { en: "Fetching the full list from api.github.com", zh: "正在从 api.github.com 取完整列表" }
      total = saved
    } else if (v.kind === "rate") {
      label = { en: "Rate limited", zh: "已达速率上限" }
      msg = {
        en: `The unauthenticated GitHub API allows 60 requests an hour from one address, and this one is used up. The ${v.n} releases below are saved in this page. The full list is at ${LINK}.`,
        zh: `未认证的 GitHub API 每个地址每小时只允许 60 次请求，这个地址已经用完。下面这 ${v.n} 个版本是本页自带的，完整列表在 ${LINK}。`,
      }
      total = saved
    } else {
      label = { en: "Offline", zh: "无法连接" }
      msg = {
        en: `The releases API could not be reached from this browser. The ${v.n} releases below are saved in this page. The full list is at ${LINK}.`,
        zh: `这个浏览器连不上 releases API。下面这 ${v.n} 个版本是本页自带的，完整列表在 ${LINK}。`,
      }
      total = saved
    }
    statusRow.querySelector(".sl").textContent = label[LANG]
    statusMsg.innerHTML = msg[LANG]
    totalLine.innerHTML = total[LANG]
  }

  function applyLang() {
    document.documentElement.setAttribute("data-lang", LANG)
    const toggle = document.getElementById("langToggle")
    if (toggle) toggle.textContent = LANG === "zh" ? "EN" : "中文"
    applyStatic()
    renderStatus()
    try {
      localStorage.setItem("rove_lang", LANG)
    } catch {
      void 0
    }
    ;[].slice.call(document.querySelectorAll(".ent .tag")).forEach((tg) => {
      tg.textContent = parser.typeLabel(tg.getAttribute("data-type"), LANG)
    })
    ;[].slice.call(document.querySelectorAll(".scope-t[data-scope]")).forEach((el) => {
      const lbl = parser.SCOPE_LABELS[el.getAttribute("data-scope")]
      if (lbl) el.textContent = lbl[LANG]
    })
    ;[].slice.call(document.querySelectorAll(".grp[data-bump]")).forEach((el) => {
      const lbl = parser.BUMP_LABELS[el.getAttribute("data-bump")]
      if (lbl) el.textContent = lbl[LANG]
    })
    const rels = [].slice.call(document.querySelectorAll(".rel"))
    if (LANG === "en") rels.forEach(enRow)
    else
      rels.forEach((r) => {
        if (io) io.observe(r)
        else translateRow(r)
      })
  }

  applyLang()

  const langBtn = document.getElementById("langToggle")
  if (langBtn)
    langBtn.addEventListener("click", () => {
      LANG = LANG === "zh" ? "en" : "zh"
      applyLang()
    })

  fetch(API, { headers: { Accept: "application/vnd.github+json" } })
    .then((res) => {
      if (res.status === 403 || res.status === 429) {
        const left = res.headers.get("x-ratelimit-remaining")
        const err = new Error("rate")
        err.rate = left === "0" || left === null
        throw err
      }
      if (!res.ok) throw new Error(`http ${res.status}`)
      const link = res.headers.get("link") || ""
      const last = link.match(/[?&]page=(\d+)>;\s*rel="last"/)
      return res.json().then((data) => ({ data, last: last ? +last[1] : 0 }))
    })
    .then((out) => {
      const rels = (out.data || []).filter((r) => !r.draft && !r.prerelease)
      if (!rels.length) throw new Error("empty")

      body.innerHTML = rels.map((rel) => parser.renderRelease(rel, LANG)).join("")

      view = { kind: "loaded", n: rels.length, floor: out.last > 1 ? (out.last - 1) * PER : 0 }
      applyLang()
    })
    .catch((e) => {
      view = { kind: e?.rate ? "rate" : "offline", n: SEEDED, floor: 0 }
      renderStatus()
    })
})()
