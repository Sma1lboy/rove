import { loadFont } from "@remotion/google-fonts/JetBrainsMono"
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion"
import { monoStack } from "../colors"

loadFont("normal", { weights: ["400", "700"] })
import { DEFAULT_TERMINAL_THEME, normalizeTerminalLine, renderTextPresentation, terminalThemeFrom, type TerminalLine } from "./ansi"
import capture from "./frames.json"
import replaySpecJson from "./quicklook.replay.json"
import { assertRenderableCapture, resolveReplaySpec, type Region } from "./replay-spec"


assertRenderableCapture(capture)
const replaySpec = resolveReplaySpec(replaySpecJson, capture)
const VIEW_W = replaySpec.viewport.width
const VIEW_H = replaySpec.viewport.height
const CELL_W = VIEW_W / capture.cols
const LINE_H = VIEW_H / capture.rows
const captureTheme = terminalThemeFrom(
  (capture as { meta?: { theme?: unknown } }).meta?.theme,
  replaySpec.theme ?? DEFAULT_TERMINAL_THEME,
)

function frameAt(t: number) {
  let current = capture.frames[0]
  for (const f of capture.frames) {
    if (f.t <= t) current = f
    else break
  }
  return current
}

const terminalStack =
  '"JetBrains Mono", "JetBrainsMono Nerd Font", "Symbols Nerd Font", "Apple Color Emoji", ' + monoStack

type CaptureLine = string | TerminalLine

function positionedLine(line: CaptureLine | undefined): TerminalLine {
  return normalizeTerminalLine(line, capture.cols, captureTheme)
}

const rawLine = (line: CaptureLine | undefined): string => (typeof line === "string" ? line : line?.rawAnsi ?? "")

const Line: React.FC<{ line: TerminalLine }> = ({ line }) => {
  return (
    <div style={{ height: LINE_H, position: "relative" }}>
      {line.backgrounds.map((run, i) => (
        <span
          key={`bg-${i}`}
          style={{
            position: "absolute",
            left: run.c * CELL_W,
            top: 0,
            width: run.w * CELL_W,
            height: LINE_H,
            backgroundColor: run.bg,
          }}
        />
      ))}
      {line.runs.map((run, i) => (
        <span
          key={`fg-${i}-${run.c}`}
          style={{
            position: "absolute",
            left: run.c * CELL_W,
            top: 0,
            width: run.w * CELL_W,
            height: LINE_H,
            whiteSpace: "pre",
            overflow: "visible",
            color: run.fg ?? captureTheme.defaultFg,
            fontWeight: run.bold ? 700 : 400,
            opacity: run.dim ? 0.6 : 1,
            fontStyle: run.italic ? "italic" : undefined,
            textDecoration: run.underline ? "underline" : undefined,
          }}
        >
          {renderTextPresentation(run.text)}
        </span>
      ))}
    </div>
  )
}


const stripLine = (l: string) =>
  l.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)?/g, "").replace(/\x1b\[[0-9;]*m/g, "")

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const STAGES = replaySpec.stages

type Shot = { scale: number; cx: number; cy: number }
const WIDE: Shot = { scale: 1, cx: VIEW_W / 2, cy: VIEW_H / 2 }

function frameStage(from: number, to: number, region: Region): Shot {
  const heat: number[][] = Array.from({ length: capture.rows }, () => new Array(capture.cols).fill(0))
  let total = 0
  for (let i = 1; i < capture.frames.length; i++) {
    if (capture.frames[i].t < from || capture.frames[i].t >= to) continue
    const prev = capture.frames[i - 1].lines.map((line: CaptureLine) => stripLine(rawLine(line)))
    const cur = capture.frames[i].lines.map((line: CaptureLine) => stripLine(rawLine(line)))
    for (let r = region.r0; r <= Math.min(region.r1, cur.length - 1); r++) {
      const a = prev[r] ?? ""
      const b = cur[r]
      if (a === b) continue
      for (let c = region.c0; c <= region.c1; c++) {
        if ((a[c] ?? " ") !== (b[c] ?? " ") && heat[r][c] === 0) {
          heat[r][c] = 1
          total++
        }
      }
    }
  }
  if (total < replaySpec.camera.minChangedCells) return WIDE
  const rowW = heat.map((row) => row.reduce((a, b) => a + b, 0))
  type Band = { w: number; r0: number; r1: number }
  let best: Band | null = null
  let band: Band | null = null
  for (let r = region.r0; r <= region.r1; r++) {
    if (!rowW[r]) continue
    if (band && r - band.r1 <= replaySpec.camera.rowGap) {
      band.w += rowW[r]
      band.r1 = r
    } else {
      band = { w: rowW[r], r0: r, r1: r }
    }
    if (!best || band.w > best.w) best = band
  }
  if (!best) return WIDE
  const colW = new Array(capture.cols).fill(0)
  for (let r = best.r0; r <= best.r1; r++) for (let c = region.c0; c <= region.c1; c++) colW[c] += heat[r][c]
  const sum = colW.reduce((a: number, b: number) => a + b, 0)
  let acc = 0
  let c0 = region.c0
  let c1 = region.c1
  const [q0, q1] = replaySpec.camera.colQuantiles
  for (let c = region.c0; c <= region.c1; c++) {
    acc += colW[c]
    if (acc < sum * q0) c0 = c + 1
    if (acc <= sum * q1) c1 = c
  }
  c1 = Math.max(c0, c1)
  const w = (c1 - c0 + 1) * CELL_W
  const h = (best.r1 - best.r0 + 1) * LINE_H
  const scale = clamp(
    Math.min((VIEW_W * replaySpec.camera.fit) / w, (VIEW_H * replaySpec.camera.fit) / h),
    replaySpec.camera.minScale,
    replaySpec.camera.maxScale,
  )
  return { scale, cx: ((c0 + c1 + 1) / 2) * CELL_W, cy: ((best.r0 + best.r1 + 1) / 2) * LINE_H }
}

const SHOTS: Shot[] = STAGES.map((s) => (s.region ? frameStage(s.from, s.to, s.region) : WIDE))

const easeInOut = (p: number) => p * p * (3 - 2 * p)
const TRANSITION = replaySpec.camera.transitionSeconds

function cameraAt(t: number, speed: number): Shot {
  let i = STAGES.length - 1
  for (let s = 0; s < STAGES.length; s++) {
    if (t >= STAGES[s].from && t < STAGES[s].to) {
      i = s
      break
    }
  }
  const shot = SHOTS[i]
  if (i === 0) return shot
  const stageOut = (STAGES[i].to - STAGES[i].from) / speed
  const transition = Math.min(TRANSITION, stageOut * 0.5)
  const into = (t - STAGES[i].from) / speed
  if (into >= transition) return shot
  const prev = SHOTS[i - 1]
  const p = easeInOut(into / transition)
  return {
    scale: prev.scale + (shot.scale - prev.scale) * p,
    cx: prev.cx + (shot.cx - prev.cx) * p,
    cy: prev.cy + (shot.cy - prev.cy) * p,
  }
}

export const QuickLookReplay: React.FC<{ speed?: number }> = ({ speed = 1 }) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const t = (frame / fps) * speed

  const snapshot = frameAt(t)
  const lines = Array.from({ length: capture.rows }, (_, i) => positionedLine(snapshot.lines[i] as CaptureLine | undefined))

  const cam = cameraAt(t, speed)
  const tx = clamp(VIEW_W / 2 - cam.cx * cam.scale, VIEW_W * (1 - cam.scale), 0)
  const ty = clamp(VIEW_H / 2 - cam.cy * cam.scale, VIEW_H * (1 - cam.scale), 0)

  return (
    <AbsoluteFill style={{ backgroundColor: captureTheme.defaultBg, fontFamily: terminalStack }}>
      <div
        style={{
          width: VIEW_W,
          height: VIEW_H,
          fontSize: CELL_W / 0.6,
          lineHeight: `${LINE_H}px`,
          fontVariantLigatures: "none",
          fontKerning: "none",
          transform: `translate(${tx}px, ${ty}px) scale(${cam.scale})`,
          transformOrigin: "0 0",
        }}
      >
        {lines.map((line, i) => (
          <Line key={i} line={line} />
        ))}
      </div>
    </AbsoluteFill>
  )
}
