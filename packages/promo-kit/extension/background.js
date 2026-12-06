function waitTabComplete(tabId, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(onUpdated)
      reject(new Error("打开 X Articles 页面超时"))
    }, timeoutMs)
    const onUpdated = (id, info) => {
      if (id === tabId && info.status === "complete") {
        clearTimeout(timer)
        chrome.tabs.onUpdated.removeListener(onUpdated)
        resolve()
      }
    }
    chrome.tabs.onUpdated.addListener(onUpdated)
    chrome.tabs.get(tabId, (tab) => {
      if (tab?.status === "complete") {
        clearTimeout(timer)
        chrome.tabs.onUpdated.removeListener(onUpdated)
        resolve()
      }
    })
  })
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "kit-x-draft") return
  let alive = true
  port.onDisconnect.addListener(() => {
    alive = false
  })
  const emit = (msg) => {
    if (!alive) return
    try {
      port.postMessage(msg)
    } catch {
      alive = false
    }
  }

  port.onMessage.addListener(async (msg) => {
    if (msg?.type !== "START_DRAFT") return
    let tabId = null
    const onRunnerMsg = (m, sender) => {
      if (sender.tab?.id !== tabId || m?.type !== "X_DRAFT_PROGRESS") return
      emit({ stage: m.stage, message: m.message, draftUrl: m.draftUrl, error: m.error })
      if (m.stage === "done" || m.stage === "error") {
        chrome.runtime.onMessage.removeListener(onRunnerMsg)
      }
    }
    chrome.runtime.onMessage.addListener(onRunnerMsg)

    try {
      emit({ stage: "progress", message: "正在打开 X Articles…" })
      const tab = await chrome.tabs.create({ url: "https://x.com/compose/articles", active: true })
      tabId = tab.id
      await waitTabComplete(tabId)
      emit({ stage: "progress", message: "正在注入草稿写入脚本…" })
      await chrome.scripting.executeScript({ target: { tabId }, files: ["x-runner.js"] })
      await chrome.tabs.sendMessage(tabId, { type: "RUN_X_DRAFT", payload: msg.payload })
    } catch (err) {
      chrome.runtime.onMessage.removeListener(onRunnerMsg)
      emit({ stage: "error", error: String(err?.message || err) })
    }
  })
})
