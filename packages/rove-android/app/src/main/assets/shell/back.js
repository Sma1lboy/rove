;(() => {
  if (window.top !== window || window.__roveBack) return

  const BUTTONS = '[data-nav="back"],[data-nav="close"]'
  const LAYERS = 'dialog[open],[role="menu"],[role="listbox"],.yarl__portal'
  const TAB_AWAY = '[data-phone-tabs] [aria-current="page"]:not([data-tab="sessions"])'
  const FIRST_TAB = '[data-phone-tabs] [data-tab="sessions"]'
  const shown = (el) => el.getClientRects().length > 0 && !el.closest(".is-leaving,[inert]")
  const last = (selector, within = document) => [...within.querySelectorAll(selector)].filter(shown).pop()
  const topButton = (within = document) =>
    [...within.querySelectorAll(BUTTONS)].reverse().find((button) => {
      const r = button.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && button.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
    })
  const escape = (el) =>
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true }))

  const freshTouch = () => document.dispatchEvent(new PointerEvent("pointerdown"))
  const press = () => {
    freshTouch()
    const layer = last(LAYERS)
    const button = topButton(layer)
    if (button) button.click()
    else if (layer) escape(layer)
    else if (document.querySelector(TAB_AWAY)) last(FIRST_TAB)?.click()
    else return false
    return true
  }

  const COMPLETES_PX = 48
  const ALIVE_MS = 700
  const touch = (type, target, x) => {
    const at = new Touch({ identifier: 99, target, clientX: x, clientY: innerHeight / 2 })
    const down = type === "touchstart" || type === "touchmove" ? [at] : []
    const event = new TouchEvent(type, { touches: down, targetTouches: down, changedTouches: [at], bubbles: true, cancelable: true })
    if (type === "touchend") Object.defineProperty(event, "timeStamp", { value: 0 })
    target.dispatchEvent(event)
  }

  const page = (panel) => {
    let x = 0
    let alive = 0
    const to = (next) => {
      x = next
      touch("touchmove", panel, x)
    }
    touch("touchstart", panel, 0)
    alive = setInterval(() => to(x), ALIVE_MS)
    const follows = () => panel.style.getPropertyValue("--back-x") !== ""
    return {
      to,
      drop() {
        clearInterval(alive)
        touch("touchcancel", panel, x)
      },
      go() {
        clearInterval(alive)
        to(Math.max(x, COMPLETES_PX))
        const done = follows()
        touch(done ? "touchend" : "touchcancel", panel, x)
        return done || press()
      },
    }
  }

  const SHRINK_X = 48
  const SHRINK_Y = 24
  const sheet = (el, origin) => {
    const { width, height } = el.getBoundingClientRect()
    const smaller = (part) => `${1 - (SHRINK_X * part) / width} ${1 - (SHRINK_Y * part) / height}`
    const clear = () => {
      el.style.scale = ""
      el.style.transformOrigin = ""
    }
    el.style.transformOrigin = origin
    return {
      to: (x) => {
        el.style.scale = smaller(1 - (1 - Math.min(1, x / innerWidth)) ** 3)
      },
      drop() {
        const from = el.style.scale
        clear()
        if (from) el.animate({ scale: [from, "1 1"] }, { duration: 200, easing: "cubic-bezier(0.2, 0, 0, 1)" })
      },
      go() {
        const done = press()
        setTimeout(clear, 400)
        return done
      },
    }
  }

  let finger = null
  addEventListener("pointerdown", (e) => (finger = e.isTrusted && e.pointerType === "touch" ? e.pointerId : null), true)
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => (finger = null), true)
  addEventListener(
    "touchcancel",
    (e) => {
      if (!e.isTrusted || finger === null) return
      e.target.dispatchEvent(new PointerEvent("pointercancel", { pointerId: finger, pointerType: "touch", isPrimary: true, bubbles: true }))
    },
    true,
  )

  addEventListener(
    "pointercancel",
    (e) => {
      const picture = e.target instanceof Element && e.target.closest(".yarl__portal")?.querySelector(".yarl__slide_current img")
      if (!picture || picture === e.target) return
      e.stopImmediatePropagation()
      const { pointerId, pointerType, isPrimary, clientX, clientY } = e
      picture.dispatchEvent(new PointerEvent("pointercancel", { pointerId, pointerType, isPrimary, clientX, clientY, bubbles: true }))
    },
    true,
  )

  let moving = null
  for (const type of ["touchmove", "touchend", "touchcancel"]) {
    addEventListener(type, (e) => moving && e.isTrusted && e.stopImmediatePropagation(), true)
  }
  const start = () => {
    moving?.drop()
    const layer = last(LAYERS)
    const panel = layer?.matches("[data-back-panel]") ? (last("[data-back-panel]", layer) ?? layer) : last("[data-back-panel]", layer)
    if (panel) moving = page(panel)
    else if (layer) {
      const picture = layer.querySelector(".yarl__carousel")
      moving = picture ? sheet(picture, "50% 50%") : layer.matches("dialog") ? sheet(layer, "50% 100%") : null
    }
    else {
      const main = document.querySelector(".app > main")
      moving = main && main.contains(topButton() ?? null) && !document.querySelector(TAB_AWAY) ? page(main) : null
    }
  }
  window.__roveBack = {
    freshTouch,
    move(x) {
      if (moving === null) start()
      moving?.to(x)
    },
    cancel() {
      moving?.drop()
      moving = null
    },
    go() {
      const was = moving
      moving = null
      return was ? was.go() : press()
    },
  }
})()
