const GLYPH = { done: "✓", needs_input: "?", error: "✕" }

self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))

self.addEventListener("push", (event) => {
  let message = {}
  try {
    message = event.data ? event.data.json() : {}
  } catch {}
  const taskId = typeof message.taskId === "string" ? message.taskId : ""
  const kind = typeof message.kind === "string" ? message.kind : "done"
  const title = typeof message.title === "string" && message.title ? message.title : "Rove"
  event.waitUntil(
    self.registration.showNotification(`Rove — ${title}`, {
      body: GLYPH[kind] ?? "",
      tag: `task:${taskId}:${kind}`,
      icon: "icon-192.png",
      data: { taskId },
    }),
  )
})

async function openTask(taskId) {
  const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
  const page = pages.find((client) => new URL(client.url).origin === self.location.origin)
  if (page) {
    await page.focus().catch(() => undefined)
    page.postMessage({ type: "rove.openTask", taskId })
    return
  }
  const url = new URL(self.registration.scope)
  if (taskId) url.searchParams.set("task", taskId)
  await self.clients.openWindow(url.href)
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  event.waitUntil(openTask(event.notification.data?.taskId ?? ""))
})
