import type { IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { reducedMotion } from "@sma1lboy/rove-ui/motion.tsx"

const RUN_MS = 460
const REST = "translateY(0) rotate(0deg) scale(1)"

interface Layer {
  readonly paths?: readonly number[]
  readonly draw?: string
  readonly keys?: Keyframe[]
  readonly origin?: string
  readonly clip?: string
  readonly kids?: readonly Layer[]
}

const written = (from: number, to: number): Keyframe[] => [
  { transform: "scaleX(0)" },
  { transform: "scaleX(0)", offset: from, easing: "ease-out" },
  { transform: "scaleX(1)", offset: to },
  { transform: "scaleX(1)" },
]

const popped = (turn: number): Keyframe[] => [
  { transform: "scale(1)" },
  { transform: "scale(1)", offset: turn * 0.15, easing: "ease-out" },
  { transform: "scale(0.6)", offset: turn * 0.15 + 0.17, easing: "ease-out" },
  { transform: "scale(1.2)", offset: turn * 0.15 + 0.38, easing: "ease-in-out" },
  { transform: "scale(1)", offset: turn * 0.15 + 0.54 },
  { transform: "scale(1)" },
]

const PLAYS: Partial<Record<IconName, Layer>> = {
  message: {
    origin: "40% 85%",
    keys: [
      { transform: "scale(1)", easing: "ease-out" },
      { transform: "scale(1.16)", offset: 0.3, easing: "ease-in-out" },
      { transform: "scale(0.97)", offset: 0.65, easing: "ease-in-out" },
      { transform: "scale(1)" },
    ],
    kids: [
      { paths: [2] },
      { paths: [0], origin: "31% 50%", keys: written(0.15, 0.5) },
      { paths: [1], origin: "31% 50%", keys: written(0.5, 0.85) },
    ],
  },
  ghost: {
    origin: "50% 80%",
    keys: [
      { transform: REST, easing: "ease-out" },
      { transform: "translateY(-5px) rotate(-9deg) scale(1)", offset: 0.3, easing: "ease-in-out" },
      { transform: "translateY(-5px) rotate(8deg) scale(1)", offset: 0.62, easing: "ease-in-out" },
      { transform: REST },
    ],
    kids: [
      { paths: [2, 3] },
      {
        paths: [0, 1],
        origin: "50% 37.5%",
        keys: [
          { transform: "scaleY(1)" },
          { transform: "scaleY(1)", offset: 0.34 },
          { transform: "scaleY(0.1)", offset: 0.44 },
          { transform: "scaleY(0.1)", offset: 0.54 },
          { transform: "scaleY(1)", offset: 0.64 },
          { transform: "scaleY(1)" },
        ],
      },
    ],
  },
  add: {
    paths: [0, 1],
    keys: [
      { transform: "rotate(0deg)", easing: "ease-out" },
      { transform: "rotate(112deg)", offset: 0.55, easing: "ease-in-out" },
      { transform: "rotate(84deg)", offset: 0.8, easing: "ease-in-out" },
      { transform: "rotate(90deg)" },
    ],
  },
  inbox: {
    kids: [
      { paths: [0] },
      {
        keys: [
          { transform: "translateY(0) scaleX(1)", easing: "ease-out" },
          { transform: "translateY(2px) scaleX(0.94)", offset: 0.25 },
          { transform: "translateY(2px) scaleX(0.94)", offset: 0.7, easing: "ease-in" },
          { transform: "translateY(0) scaleX(1)" },
        ],
        kids: [
          {
            clip: "polygon(0 -60%, 100% -60%, 100% 54%, 71% 54%, 58% 67%, 42% 67%, 29% 54%, 0 54%)",
            kids: [
              {
                draw: "M7 18v-10a1 1 0 0 1 1 -1h8a1 1 0 0 1 1 1v10M10 10.5h4M10 13.5h2.5",
                keys: [
                  { transform: "translateY(45%)", opacity: 0 },
                  { transform: "translateY(45%)", opacity: 1, offset: 0.12, easing: "ease-out" },
                  { transform: "translateY(-30%)", offset: 0.48 },
                  { transform: "translateY(-30%)", offset: 0.62, easing: "ease-in" },
                  { transform: "translateY(45%)", opacity: 1, offset: 0.92 },
                  { transform: "translateY(45%)", opacity: 0 },
                ],
              },
            ],
          },
          { paths: [1] },
        ],
      },
    ],
  },
  apps: {
    kids: [
      { paths: [0], origin: "29% 29%", keys: popped(0) },
      { paths: [3, 4], origin: "71% 29%", keys: popped(1) },
      { paths: [2], origin: "71% 71%", keys: popped(2) },
      { paths: [1], origin: "29% 71%", keys: popped(3) },
    ],
  },
}

function build(icon: SVGSVGElement, layer: Layer): HTMLElement {
  const box = document.createElement("span")
  box.className = "pointer-events-none absolute inset-0"
  if (layer.origin) box.style.transformOrigin = layer.origin
  if (layer.clip) box.style.clipPath = layer.clip
  if (layer.paths || layer.draw) {
    const svg = box.appendChild(icon.cloneNode() as SVGSVGElement)
    svg.style.cssText = "display:block;overflow:visible"
    for (const at of layer.paths ?? []) if (icon.children[at]) svg.append(icon.children[at].cloneNode())
    if (layer.draw) {
      const path = svg.appendChild(icon.children[0].cloneNode() as Element)
      path.setAttribute("d", layer.draw)
      path.setAttribute("fill", "var(--color-background)")
    }
  }
  if (layer.keys) box.animate(layer.keys, { duration: RUN_MS, fill: "forwards" })
  box.append(...(layer.kids ?? []).map((kid) => build(icon, kid)))
  return box
}

const playing = new WeakMap<SVGSVGElement, HTMLElement>()

export function playTabIcon(icon: SVGSVGElement | null, name: IconName): void {
  const play = PLAYS[name]
  if (!icon || !play || reducedMotion()) return
  playing.get(icon)?.remove()
  const copy = build(icon, play)
  copy.dataset.tabPlay = name
  copy.setAttribute("aria-hidden", "true")
  playing.set(icon, copy)
  icon.style.visibility = "hidden"
  icon.after(copy)
  copy.animate([], RUN_MS).onfinish = () => {
    if (playing.get(icon) !== copy) return
    playing.delete(icon)
    copy.remove()
    icon.style.visibility = ""
  }
}
