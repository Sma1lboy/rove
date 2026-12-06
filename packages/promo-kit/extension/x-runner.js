;(() => {
  if (window.__roveKitXRunner) return
  window.__roveKitXRunner = true

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const report = (stage, extra = {}) => {
    try {
      chrome.runtime.sendMessage({ type: "X_DRAFT_PROGRESS", stage, ...extra })
    } catch {}
  }

  async function waitFor(fn, timeoutMs = 30000, stepMs = 350) {
    const end = Date.now() + timeoutMs
    while (Date.now() < end) {
      const val = fn()
      if (val) return val
      await sleep(stepMs)
    }
    return null
  }

  function dataUrlToFile(dataUrl, name, mime) {
    const [, b64] = dataUrl.split(",")
    const bin = atob(b64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new File([bytes], name, { type: mime || "image/jpeg" })
  }

  function setNativeValue(el, value) {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set
    if (setter) setter.call(el, value)
    else el.value = value
    el.dispatchEvent(new Event("input", { bubbles: true }))
    el.dispatchEvent(new Event("change", { bubbles: true }))
  }

  function focusLastBlock() {
    const c = document.querySelector('[data-testid="composer"]')
    if (!c) throw new Error("找不到 X Articles 正文编辑器")
    const blocks = [...c.querySelectorAll('[data-block="true"]')]
    const last = blocks[blocks.length - 1]
    if (!last) throw new Error("编辑器内没有可写入段落")
    last.scrollIntoView({ block: "center", behavior: "instant" })
    c.focus()
    const sel = window.getSelection()
    const range = document.createRange()
    range.selectNodeContents(last)
    range.collapse(false)
    sel.removeAllRanges()
    sel.addRange(range)
    document.dispatchEvent(new Event("selectionchange"))
    return { composer: c, last, count: blocks.length }
  }

  async function pasteHtml(html, check) {
    const plain =
      html
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim() || " "
    for (let attempt = 0; attempt < 4; attempt++) {
      const { composer } = focusLastBlock()
      await sleep(180)
      const dt = new DataTransfer()
      dt.setData("text/html", html)
      dt.setData("text/plain", plain)
      composer.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }))
      await sleep(750)
      if (!check || composer.innerText.includes(check)) return
      await sleep(400)
    }
    throw new Error(`正文段落写入未确认：${check}`)
  }

  async function ensureEmptyBlock() {
    const { last } = focusLastBlock()
    if (last.innerText.trim().length > 0) {
      document.execCommand("insertParagraph")
      await sleep(250)
      focusLastBlock()
    }
  }

  async function pasteImage(imgAsset) {
    const before = document.querySelectorAll('[data-testid="composer"] img').length
    await ensureEmptyBlock()
    const { composer } = focusLastBlock()
    await sleep(200)
    const file = dataUrlToFile(imgAsset.dataUrl, imgAsset.name, imgAsset.mime)
    const dt = new DataTransfer()
    dt.items.add(file)
    composer.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }))
    const ok = await waitFor(
      () => {
        const imgs = [...document.querySelectorAll('[data-testid="composer"] img')]
        return imgs.length > before && imgs.every((i) => i.complete && i.naturalWidth > 0)
      },
      25000,
      400,
    )
    if (!ok) throw new Error(`图片上传超时：${imgAsset.name}`)
    await sleep(500)
  }

  async function insertCodeBlock(lang, code) {
    await ensureEmptyBlock()
    focusLastBlock()
    await sleep(200)
    const addBtn = document.querySelector('button[aria-label="Add Media"]')
    if (!addBtn) throw new Error("找不到 Insert 工具栏按钮")
    addBtn.click()
    const codeItem = await waitFor(
      () =>
        [...document.querySelectorAll('[role="menuitem"], #layers button, #layers [role="button"]')].find(
          (e) => (e.innerText || "").trim() === "Code",
        ),
      8000,
      200,
    )
    if (!codeItem) throw new Error("找不到 Insert -> Code 菜单项")
    codeItem.click()
    const ta = await waitFor(() => document.querySelector("#layers textarea"), 8000, 200)
    if (!ta) throw new Error("代码块输入框未打开")
    const inp = document.querySelector("#layers input")
    if (inp && lang) {
      inp.focus()
      setNativeValue(inp, lang)
      await sleep(300)
      const opt = [...document.querySelectorAll('#layers [role="option"], #layers [role="menuitem"], #layers li')].find(
        (e) => (e.innerText || "").trim().toLowerCase() === lang.toLowerCase(),
      )
      if (opt) opt.click()
    }
    ta.focus()
    setNativeValue(ta, code)
    await sleep(350)
    const insertBtn = await waitFor(
      () =>
        [...document.querySelectorAll("#layers button")].find(
          (b) => (b.innerText || "").trim() === "Insert" && !b.disabled,
        ),
      5000,
      200,
    )
    if (!insertBtn) throw new Error("代码块 Insert 按钮不可点击")
    insertBtn.click()
    const closed = await waitFor(() => !document.querySelector("#layers textarea"), 8000, 250)
    if (!closed) throw new Error("代码块弹窗未能关闭")
    await sleep(600)
  }

  async function run(payload) {
    try {
      report("progress", { message: "正在新建 X Article 草稿…" })
      const createBtn = await waitFor(
        () =>
          document.querySelector('[data-testid="empty_state_button_text"]') ||
          document.querySelector('button[aria-label="create"]') ||
          [...document.querySelectorAll("a, button")].find((e) => (e.innerText || "").trim() === "Write"),
        20000,
        350,
      )
      if (!createBtn) throw new Error("未检测到 X Articles 入口，请确认当前 Chrome 已登录支持 Articles 的 X 账号")
      createBtn.click()

      report("progress", { message: "等待 X Articles 编辑器加载…" })
      const ready = await waitFor(
        () =>
          document.querySelector('textarea[placeholder="Add a title"]') &&
          document.querySelector('[data-testid="composer"]') &&
          document.querySelector('input[data-testid="fileInput"]'),
        30000,
        400,
      )
      if (!ready) throw new Error("X Articles 编辑器加载超时")

      report("progress", { message: "正在写入标题…" })
      const titleEl = document.querySelector('textarea[placeholder="Add a title"]')
      titleEl.focus()
      setNativeValue(titleEl, payload.title)
      await sleep(400)

      if (payload.cover) {
        report("progress", { message: "正在上传封面图…" })
        const fileInput = document.querySelector('input[data-testid="fileInput"]')
        const coverFile = dataUrlToFile(payload.cover.dataUrl, payload.cover.name, payload.cover.mime)
        const dt = new DataTransfer()
        dt.items.add(coverFile)
        fileInput.files = dt.files
        fileInput.dispatchEvent(new Event("change", { bubbles: true }))
        const applyBtn = await waitFor(() => document.querySelector('[data-testid="applyButton"]'), 15000, 350)
        if (applyBtn) {
          applyBtn.click()
          await waitFor(() => !document.querySelector('[data-testid="applyButton"]'), 10000, 300)
          await sleep(1000)
        }
      }

      const total = payload.blocks.length
      for (let i = 0; i < total; i++) {
        const b = payload.blocks[i]
        report("progress", { message: `正在写入正文与配图（${i + 1}/${total}）…` })
        if (b.kind === "html") {
          await pasteHtml(b.html, b.check)
        } else if (b.kind === "image") {
          const asset = payload.images?.[b.key]
          if (asset) await pasteImage(asset)
        } else if (b.kind === "code") {
          await insertCodeBlock(b.lang || "Bash", b.code)
        }
      }

      report("progress", { message: "等待 X 自动保存草稿…" })
      await sleep(2500)
      await waitFor(
        () => {
          const sec = document.querySelector('section[aria-label="Section details"]')
          return sec && /Last saved/.test(sec.innerText) && sec.querySelectorAll('[role="progressbar"]').length === 0
        },
        15000,
        500,
      )

      document.querySelector('textarea[placeholder="Add a title"]')?.scrollIntoView({ block: "center" })
      report("done", { draftUrl: location.href })
    } catch (err) {
      report("error", { error: String(err?.message || err) })
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "RUN_X_DRAFT") {
      sendResponse({ ok: true })
      run(msg.payload)
    }
  })
})()
