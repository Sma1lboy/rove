import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { BUILTIN_EYE_SPECS, BUILT_EYE_SPEC } from "../src/bot-avatar-art.tsx"
import { BotAvatar } from "../src/bot-avatar.tsx"
import { EYE_GAZE_CONFIG, computeEyeOffset, computeEyePairGaze } from "../src/bot-eye-gaze.ts"

const look = { hair: "pony", color: "#e9e9ee", acc: ["scarf"] }

test("a built face layers eyes under hair and shows laptop, waiting and done artwork", () => {
  const idle = renderToStaticMarkup(
    <BotAvatar task={{ repo: "b1" }} action="idle" className="size-16" face={{ images: {}, look }} />,
  )
  expect(idle).toContain('data-tp-part="bot-eyes"')
  expect(idle.indexOf('data-tp-part="bot-eyes"')).toBeLessThan(idle.indexOf("mask-image"))

  const working = renderToStaticMarkup(
    <BotAvatar task={{ repo: "b1" }} action="working" className="size-16" face={{ images: {}, look }} />,
  )
  expect(working).toContain('data-tp-part="bot-laptop"')
  expect(working).toContain('data-tp-part="bot-laptop-lid"')
  expect(working).toContain('data-tp-part="bot-working"')
  expect(working).toContain('data-tp-part="bot-eyes"')
  expect(working.indexOf('data-tp-part="bot-laptop"')).toBeLessThan(working.indexOf('data-tp-part="bot-laptop-lid"'))
  expect(working).toContain("animate-bot-tick")

  const waiting = renderToStaticMarkup(
    <BotAvatar task={{ repo: "b1" }} action="waiting" className="size-16" face={{ images: {}, look }} />,
  )
  expect(waiting).toContain('data-tp-part="bot-waiting"')
  expect(waiting).toContain('data-tp-part="bot-eyes-waiting"')

  const done = renderToStaticMarkup(
    <BotAvatar task={{ repo: "b1" }} action="done" className="size-16" face={{ images: {}, look }} />,
  )
  expect(done).toContain('data-tp-part="bot-done"')
  expect(done).toContain('data-tp-part="bot-eyes-done"')
})

test("a built-in character overlays trackable eyes only when idle with followEyes enabled", () => {
  const idlePlain = renderToStaticMarkup(
    <BotAvatar task={{ repo: "/tmp/bots/other" }} action="idle" className="size-16" />,
  )
  expect(idlePlain).not.toContain('data-tp-part="bot-builtin-eyes"')

  const idleFollow = renderToStaticMarkup(
    <BotAvatar task={{ repo: "/tmp/bots/other" }} action="idle" className="size-16" followEyes />,
  )
  expect(idleFollow).toContain('data-tp-part="bot-builtin-eyes"')

  const workFollow = renderToStaticMarkup(
    <BotAvatar task={{ repo: "/tmp/bots/other" }} action="working" className="size-16" followEyes />,
  )
  expect(workFollow).not.toContain('data-tp-part="bot-builtin-eyes"')
})

test("a single-image face keeps its own picture without built-face overlays", () => {
  const html = renderToStaticMarkup(
    <BotAvatar task={{ repo: "b1" }} action="working" className="size-16" face={{ images: { idle: "/own.png" } }} />,
  )
  expect(html).toContain("/own.png")
  expect(html).not.toContain('data-tp-part="bot-laptop"')
  expect(html).not.toContain('data-tp-part="bot-eyes"')
})

test("an unloaded non-Rove bot shows the loading placeholder instead of a borrowed face", () => {
  const html = renderToStaticMarkup(
    <BotAvatar task={{ id: "unloaded-bot", repo: "/tmp/bots/other" }} action="idle" className="size-16" followEyes />,
  )
  expect(html).toContain("animate-pulse")
  expect(html).not.toContain("<img")
  expect(html).not.toContain('data-tp-part="bot-builtin-eyes"')
})

test("computeEyeOffset scales smoothly with distance, stays centered on hover, and never exceeds bounds", () => {
  const eye = { x: 400, y: 300 }
  const bounds = EYE_GAZE_CONFIG.maxOffset.built
  const k = EYE_GAZE_CONFIG.saturationDistance

  const hover = computeEyeOffset(eye, eye, bounds, k)
  expect(hover).toEqual({ x: 0, y: 0 })

  const distances = [15, 70, 240, 800, 10_000]
  const horizontal = distances.map((d) => computeEyeOffset(eye, { x: eye.x + d, y: eye.y }, bounds, k))
  for (let i = 1; i < horizontal.length; i++) {
    expect(horizontal[i]!.x).toBeGreaterThan(horizontal[i - 1]!.x)
  }
  expect(horizontal[0]!.x).toBeLessThan(bounds.maxX * 0.1)
  expect(horizontal[horizontal.length - 1]!.x).toBeGreaterThan(bounds.maxX * 0.99)
  expect(horizontal[horizontal.length - 1]!.x).toBeLessThanOrEqual(bounds.maxX)

  const diagonal = distances.map((d) => {
    const step = d / Math.SQRT2
    return computeEyeOffset(eye, { x: eye.x - step, y: eye.y + step }, bounds, k)
  })
  const norm = (o: { x: number; y: number }) => Math.hypot(o.x / bounds.maxX, o.y / bounds.maxY)
  for (let i = 0; i < diagonal.length; i++) {
    expect(diagonal[i]!.x).toBeLessThan(0)
    expect(diagonal[i]!.y).toBeGreaterThan(0)
    expect(norm(diagonal[i]!)).toBeLessThan(1)
    if (i > 0) expect(norm(diagonal[i]!)).toBeGreaterThan(norm(diagonal[i - 1]!))
  }
})

test("computeEyePairGaze converges subtly up close and aligns in parallel at a distance", () => {
  const rect = { left: 500, top: 200, width: 112, height: 112 }
  const sx = rect.width / BUILT_EYE_SPEC.viewBoxSize
  const sy = rect.height / BUILT_EYE_SPEC.viewBoxSize
  const mid = {
    x: rect.left + ((BUILT_EYE_SPEC.eyes[0].cx + BUILT_EYE_SPEC.eyes[1].cx) / 2) * sx,
    y: rect.top + ((BUILT_EYE_SPEC.eyes[0].cy + BUILT_EYE_SPEC.eyes[1].cy) / 2) * sy,
  }

  const [hoverL, hoverR] = computeEyePairGaze(rect, BUILT_EYE_SPEC, mid)
  expect(hoverL.x).toBeGreaterThan(0)
  expect(hoverR.x).toBeLessThan(0)
  expect(Math.abs(hoverL.x)).toBeLessThan(BUILT_EYE_SPEC.bounds.maxX * 0.1)
  expect(Math.abs(hoverR.x)).toBeLessThan(BUILT_EYE_SPEC.bounds.maxX * 0.1)

  const [nearL, nearR] = computeEyePairGaze(rect, BUILT_EYE_SPEC, { x: mid.x + 80, y: mid.y })
  const [farL, farR] = computeEyePairGaze(rect, BUILT_EYE_SPEC, { x: mid.x + 2000, y: mid.y })
  expect(nearL.x).toBeGreaterThan(nearR.x)
  expect(Math.abs(farL.x - farR.x)).toBeLessThan(Math.abs(nearL.x - nearR.x))
  expect(Math.abs(farL.x - farR.x)).toBeLessThan(0.05)

  const [parL, parR] = computeEyePairGaze(
    rect,
    BUILTIN_EYE_SPECS[0],
    { x: mid.x + 80, y: mid.y },
    {
      saturationDistance: EYE_GAZE_CONFIG.saturationDistance,
      convergence: 0,
    },
  )
  expect(parL).toEqual(parR)
})

test("both built-in characters and built faces render per-eye tracking elements", () => {
  const builtin0 = renderToStaticMarkup(<BotAvatar task={{ repo: "b" }} action="idle" className="size-16" followEyes />)
  const builtin1 = renderToStaticMarkup(<BotAvatar task={{ repo: "a" }} action="idle" className="size-16" followEyes />)
  const built = renderToStaticMarkup(
    <BotAvatar task={{ repo: "b1" }} action="idle" className="size-16" face={{ images: {}, look }} followEyes />,
  )
  for (const html of [builtin0, builtin1, built]) {
    expect(html).toContain('data-tp-part="bot-eye-left"')
    expect(html).toContain('data-tp-part="bot-eye-right"')
  }
})

test("the robot wears the selected colour and extras while typing, unless a supplied action image takes over", () => {
  const look = { hair: "helmet", color: "#c9714f", acc: ["headphones"] }
  const show = (images: Record<string, string>) =>
    renderToStaticMarkup(
      <BotAvatar task={{ repo: "helper" }} className="size-16" followEyes action="working" face={{ look, images }} />,
    )
  const typing = show({})
  expect(typing).toContain("#c9714f")
  expect(typing).toContain("acc-headphones.webp")
  expect(typing).toContain('data-tp-part="bot-laptop"')
  expect(typing).not.toContain("hair-helmet.webp")
  const supplied = show({ working: "/busy.png" })
  expect(supplied).toContain("/busy.png")
  expect(supplied).not.toContain("bot-laptop")
})

test("compact built-ins use still portraits, and only the large working portrait offers animated typing", () => {
  const task = { repo: "helper" }
  const small = renderToStaticMarkup(<BotAvatar task={task} className="size-8" action="working" />)
  expect(small).toContain("-typing.webp")
  expect(small).not.toContain("-working.webp")
  const large = renderToStaticMarkup(<BotAvatar task={task} className="size-16" action="working" followEyes />)
  expect(large).toContain("-typing.webp")
  expect(large).toContain("-working.webp")
  expect(large).toContain("(prefers-reduced-motion: no-preference)")
})

test("the Rove welcome, sidebar and session share the messenger unless a saved face takes precedence", () => {
  for (const repo of ["rove", "/tmp/bots/rove", "C:\\bots\\rove"]) {
    const task = { repo }
    for (const action of ["idle", "working", "waiting", "done"] as const) {
      const html = renderToStaticMarkup(<BotAvatar task={task} action={action} className="size-16" followEyes />)
      expect(html).toContain('data-tp-part="rove-messenger"')
      if (action === "idle") expect(html).toContain('data-tp-part="bot-eye-left"')
    }
  }
  const task = { repo: "/tmp/bots/rove", id: "T" }
  expect(renderToStaticMarkup(<BotAvatar task={task} className="size-8" />)).toContain("rove-messenger")
  expect(renderToStaticMarkup(<BotAvatar task={task} className="size-8" face={{ look, images: {} }} />)).toContain(
    "hair-pony.webp",
  )
  const own = renderToStaticMarkup(
    <BotAvatar task={task} className="size-8" face={{ images: { working: "/own.png" } }} action="working" />,
  )
  expect(own).toContain("/own.png")
  expect(own).not.toContain("bot-laptop")
})

test("each bot keeps one laptop across compact and full portraits and changes of look", () => {
  const laptops = new Set<string>()
  for (let i = 0; i < 16; i++) {
    const task = { id: `session-${i}`, repo: "/tmp/bots/rove" }
    const show = (repo: string, followEyes: boolean, face = { images: {} }) => {
      const html = renderToStaticMarkup(
        <BotAvatar
          task={{ ...task, repo }}
          action="working"
          className={followEyes ? "size-16" : "size-8"}
          face={face}
          followEyes={followEyes}
        />,
      )
      const marks = html.match(/data-tp-part="bot-laptop-(mac|windows)"/g)
      expect(marks).toHaveLength(1)
      return marks![0]!
    }
    const laptop = show(task.repo, true)
    laptops.add(laptop)
    expect(show(task.repo, false)).toBe(laptop)
    expect(show("other", true)).toBe(laptop)
    const custom = { images: {}, look }
    expect(show("other", false, custom)).toBe(laptop)
  }
  expect(laptops.size).toBe(2)
})

test("unknown parts fall back to the bare head and keep recognized extras", () => {
  const saved = { hair: "future", acc: ["missing", "pins", "pins"] }
  const html = renderToStaticMarkup(
    <BotAvatar task={{ repo: "b1" }} className="size-8" face={{ images: {}, look: saved }} />,
  )
  expect(html).toContain("/base.webp")
  expect(html).not.toContain("future")
  expect(html).not.toContain("missing")
  expect(html.match(/<img [^>]*acc-pins.webp/g)).toHaveLength(1)
})
