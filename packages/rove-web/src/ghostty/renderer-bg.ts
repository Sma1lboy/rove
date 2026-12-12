import type { RenderColor, RenderRow, ViewportSnapshot } from "@gespenst/core/headless"
import type { RenderMetrics, RendererBackend } from "./protocol.ts"

export interface BgRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly color: RenderColor
}

export interface BackgroundPainter {
  readonly backend: RendererBackend
  resize(width: number, height: number): void
  clear(bg: RenderColor): void
  render(bg: RenderColor, rects: readonly BgRect[], width: number, height: number): void
  dispose(): void
}

function alpha(c: RenderColor): number {
  return c.a ?? 1
}

export function colorCss(c: RenderColor): string {
  const a = alpha(c)
  return a === 1 ? `rgb(${c.r} ${c.g} ${c.b})` : `rgba(${c.r}, ${c.g}, ${c.b}, ${a})`
}

function buildVertices(rects: readonly BgRect[], width: number, height: number): Float32Array {
  const out = new Float32Array(rects.length * 36)
  let o = 0
  const v = (x: number, y: number, c: RenderColor) => {
    out[o++] = (x / width) * 2 - 1
    out[o++] = 1 - (y / height) * 2
    out[o++] = c.r / 255
    out[o++] = c.g / 255
    out[o++] = c.b / 255
    out[o++] = alpha(c)
  }
  for (const r of rects) {
    const x0 = r.x
    const y0 = r.y
    const x1 = r.x + r.width
    const y1 = r.y + r.height
    v(x0, y0, r.color)
    v(x1, y0, r.color)
    v(x0, y1, r.color)
    v(x0, y1, r.color)
    v(x1, y0, r.color)
    v(x1, y1, r.color)
  }
  return out
}

export function collectBgRects(
  frame: ViewportSnapshot,
  metrics: RenderMetrics,
  blinkVisible: boolean,
  focused: boolean,
  offsetY = 0,
  edgeRow: RenderRow | null = null,
): BgRect[] {
  const out: BgRect[] = []
  const cw = metrics.cellWidth
  const ch = metrics.cellHeight
  const pushRow = (row: RenderRow) => {
    const y = row.y * ch + offsetY
    let tail = -1
    for (const cell of row.cells) {
      if (cell.width === "spacer-tail" && cell.x === tail) continue
      const wide = cell.width === "wide"
      if (wide) tail = cell.x + 1
      const selected = Boolean(
        row.selection && cell.x + (wide ? 1 : 0) >= row.selection.start && cell.x < row.selection.end,
      )
      const bg = cell.style.inverse
        ? (cell.foreground ?? frame.colors.foreground)
        : (cell.background ?? frame.colors.background)
      if (cell.background || cell.style.inverse || selected) {
        const color = selected
          ? focused
            ? (frame.colors.selectionBackground ?? frame.colors.foreground)
            : (frame.colors.selectionInactiveBackground ?? frame.colors.selectionBackground ?? frame.colors.foreground)
          : bg
        const x = cell.x * cw
        const width = wide ? 2 * cw : cw
        const prev = out.at(-1)
        if (
          prev &&
          prev.y === y &&
          prev.x + prev.width === x &&
          prev.color.r === color.r &&
          prev.color.g === color.g &&
          prev.color.b === color.b &&
          alpha(prev.color) === alpha(color)
        ) {
          out[out.length - 1] = { ...prev, width: prev.width + width }
        } else out.push({ x, y, width, height: ch, color })
      }
    }
  }
  for (const row of frame.viewportRows) pushRow(row)
  if (edgeRow) pushRow(edgeRow)
  if (
    frame.cursor.visible &&
    (!frame.cursor.blinking || blinkVisible || !focused) &&
    frame.cursor.x !== null &&
    frame.cursor.y !== null
  ) {
    const x = frame.cursor.x * cw
    const y = frame.cursor.y * ch + offsetY
    const color = frame.colors.cursor ?? frame.colors.foreground
    const line = Math.max(1, Math.round(metrics.devicePixelRatio))
    const style = !focused && frame.cursor.style === "block" ? "block-hollow" : frame.cursor.style
    if (style === "bar") {
      out.push({ x, y, width: line, height: ch, color })
    } else if (style === "underline") {
      out.push({ x, y: y + ch - line, width: cw, height: line, color })
    } else if (style === "block-hollow") {
      out.push(
        { x, y, width: cw, height: line, color },
        { x, y: y + ch - line, width: cw, height: line, color },
        { x, y, width: line, height: ch, color },
        { x: x + cw - line, y, width: line, height: ch, color },
      )
    } else {
      out.push({ x, y, width: cw, height: ch, color })
    }
  }
  return out
}

interface GpuBufferLike {
  destroy(): void
}

interface GpuPassLike {
  setPipeline(pipeline: unknown): void
  setVertexBuffer(slot: number, buffer: GpuBufferLike): void
  draw(vertexCount: number): void
  end(): void
}

interface GpuDeviceLike {
  createShaderModule(desc: { code: string }): unknown
  createRenderPipeline(desc: unknown): unknown
  createBuffer(desc: { size: number; usage: number }): GpuBufferLike
  createCommandEncoder(): {
    beginRenderPass(desc: unknown): GpuPassLike
    finish(): unknown
  }
  readonly queue: {
    writeBuffer(buffer: GpuBufferLike, offset: number, data: Float32Array): void
    submit(commands: unknown[]): void
  }
  destroy(): void
}

interface GpuCanvasContextLike {
  configure(desc: { device: GpuDeviceLike; format: string; alphaMode: string }): void
  getCurrentTexture(): { createView(): unknown }
}

interface GpuLike {
  requestAdapter(opts: { powerPreference: string }): Promise<{ requestDevice(): Promise<GpuDeviceLike> } | null>
  getPreferredCanvasFormat(): string
}

class WebGpuPainter implements BackgroundPainter {
  readonly backend = "webgpu" as const
  private buffer: GpuBufferLike | null = null
  private capacity = 0

  private constructor(
    private readonly canvas: OffscreenCanvas,
    private readonly device: GpuDeviceLike,
    private readonly ctx: GpuCanvasContextLike,
    private readonly pipeline: unknown,
    private readonly format: string,
  ) {}

  static async create(canvas: OffscreenCanvas): Promise<WebGpuPainter> {
    const gpu = (globalThis.navigator as unknown as { readonly gpu?: GpuLike } | undefined)?.gpu
    if (!gpu) throw new Error("WebGPU unavailable")
    const adapter = await gpu.requestAdapter({ powerPreference: "high-performance" })
    if (!adapter) throw new Error("No WebGPU adapter")
    const device = await adapter.requestDevice()
    try {
      const ctx = canvas.getContext("webgpu" as unknown as "2d") as unknown as GpuCanvasContextLike | null
      if (!ctx) throw new Error("No WebGPU context")
      const format = gpu.getPreferredCanvasFormat()
      ctx.configure({ device, format, alphaMode: "opaque" })
      const shader = device.createShaderModule({
        code: `
          struct Out { @builtin(position) pos: vec4f, @location(0) col: vec4f }
          @vertex fn vs(@location(0) pos: vec2f, @location(1) col: vec4f) -> Out {
            return Out(vec4f(pos, 0.0, 1.0), col);
          }
          @fragment fn fs(in: Out) -> @location(0) vec4f {
            return vec4f(in.col.rgb * in.col.a, in.col.a);
          }
        `,
      })
      const pipeline = device.createRenderPipeline({
        layout: "auto",
        vertex: {
          module: shader,
          entryPoint: "vs",
          buffers: [
            {
              arrayStride: 24,
              attributes: [
                { shaderLocation: 0, offset: 0, format: "float32x2" },
                { shaderLocation: 1, offset: 8, format: "float32x4" },
              ],
            },
          ],
        },
        fragment: {
          module: shader,
          entryPoint: "fs",
          targets: [
            {
              format,
              blend: {
                color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
                alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
              },
            },
          ],
        },
        primitive: { topology: "triangle-list" },
      })
      return new WebGpuPainter(canvas, device, ctx, pipeline, format)
    } catch (err) {
      device.destroy()
      throw err
    }
  }

  resize(width: number, height: number): void {
    this.canvas.width = width
    this.canvas.height = height
    this.ctx.configure({ device: this.device, format: this.format, alphaMode: "opaque" })
  }

  clear(bg: RenderColor): void {
    this.render(bg, [], Math.max(1, this.canvas.width), Math.max(1, this.canvas.height))
  }

  render(bg: RenderColor, rects: readonly BgRect[], width: number, height: number): void {
    const data = buildVertices(rects, width, height)
    if (data.byteLength > this.capacity) {
      this.buffer?.destroy()
      this.capacity = Math.max(256, 2 ** Math.ceil(Math.log2(data.byteLength)))
      this.buffer = this.device.createBuffer({ size: this.capacity, usage: 0x20 | 0x08 })
    }
    if (data.byteLength > 0 && this.buffer) this.device.queue.writeBuffer(this.buffer, 0, data)
    const enc = this.device.createCommandEncoder()
    const a = alpha(bg)
    const pass = enc.beginRenderPass({
      colorAttachments: [
        {
          view: this.ctx.getCurrentTexture().createView(),
          clearValue: { r: (bg.r / 255) * a, g: (bg.g / 255) * a, b: (bg.b / 255) * a, a },
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    })
    pass.setPipeline(this.pipeline)
    if (data.length > 0 && this.buffer) {
      pass.setVertexBuffer(0, this.buffer)
      pass.draw(data.length / 6)
    }
    pass.end()
    this.device.queue.submit([enc.finish()])
  }

  dispose(): void {
    this.buffer?.destroy()
    this.device.destroy()
    this.canvas.width = 1
    this.canvas.height = 1
  }
}

class WebGl2Painter implements BackgroundPainter {
  readonly backend = "webgl2" as const
  private readonly program: WebGLProgram
  private readonly buffer: WebGLBuffer

  constructor(
    private readonly canvas: OffscreenCanvas,
    private readonly gl: WebGL2RenderingContext,
  ) {
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)
      if (!s) throw new Error("shader")
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader")
      return s
    }
    const vs = compile(
      gl.VERTEX_SHADER,
      "#version 300 es\nin vec2 pos;\nin vec4 col;\nout vec4 vCol;\nvoid main(){vCol=col;gl_Position=vec4(pos,0.0,1.0);}",
    )
    const fs = compile(
      gl.FRAGMENT_SHADER,
      "#version 300 es\nprecision mediump float;\nin vec4 vCol;\nout vec4 oCol;\nvoid main(){oCol=vCol;}",
    )
    const p = gl.createProgram()
    if (!p) throw new Error("program")
    gl.attachShader(p, vs)
    gl.attachShader(p, fs)
    gl.bindAttribLocation(p, 0, "pos")
    gl.bindAttribLocation(p, 1, "col")
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link")
    const buf = gl.createBuffer()
    if (!buf) throw new Error("buffer")
    this.program = p
    this.buffer = buf
    gl.useProgram(p)
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 24, 0)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 24, 8)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
  }

  resize(width: number, height: number): void {
    this.canvas.width = width
    this.canvas.height = height
    this.gl.viewport(0, 0, width, height)
  }

  clear(bg: RenderColor): void {
    this.render(bg, [], Math.max(1, this.canvas.width), Math.max(1, this.canvas.height))
  }

  render(bg: RenderColor, rects: readonly BgRect[], width: number, height: number): void {
    const gl = this.gl
    const data = buildVertices(rects, width, height)
    gl.clearColor(bg.r / 255, bg.g / 255, bg.b / 255, alpha(bg))
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(this.program)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW)
    gl.drawArrays(gl.TRIANGLES, 0, data.length / 6)
  }

  dispose(): void {
    this.gl.deleteBuffer(this.buffer)
    this.gl.deleteProgram(this.program)
    this.canvas.width = 1
    this.canvas.height = 1
  }
}

class Canvas2DPainter implements BackgroundPainter {
  readonly backend = "canvas2d" as const
  private readonly ctx: OffscreenCanvasRenderingContext2D

  constructor(private readonly canvas: OffscreenCanvas) {
    const ctx = canvas.getContext("2d", { alpha: false })
    if (!ctx) throw new Error("No 2D context")
    this.ctx = ctx
  }

  resize(width: number, height: number): void {
    this.canvas.width = width
    this.canvas.height = height
  }

  clear(bg: RenderColor): void {
    this.ctx.fillStyle = colorCss(bg)
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height)
  }

  render(bg: RenderColor, rects: readonly BgRect[], width: number, height: number): void {
    this.ctx.fillStyle = colorCss(bg)
    this.ctx.fillRect(0, 0, width, height)
    for (const r of rects) {
      this.ctx.fillStyle = colorCss(r.color)
      this.ctx.fillRect(r.x, r.y, r.width, r.height)
    }
  }

  dispose(): void {
    this.canvas.width = 1
    this.canvas.height = 1
  }
}

export async function createBackgroundPainter(
  surfaces: readonly OffscreenCanvas[],
): Promise<{ readonly painter: BackgroundPainter; readonly surfaceIndex: number }> {
  const order: readonly RendererBackend[] = ["webgpu", "webgl2", "canvas2d"]
  for (let i = 0; i < order.length; i++) {
    const surface = surfaces[i] ?? surfaces[surfaces.length - 1]
    if (!surface) continue
    try {
      if (order[i] === "webgpu") return { painter: await WebGpuPainter.create(surface), surfaceIndex: i }
      if (order[i] === "webgl2") {
        const gl = surface.getContext("webgl2", {
          alpha: false,
          premultipliedAlpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          desynchronized: true,
          preserveDrawingBuffer: false,
        })
        if (gl) return { painter: new WebGl2Painter(surface, gl), surfaceIndex: i }
      } else {
        return { painter: new Canvas2DPainter(surface), surfaceIndex: i }
      }
    } catch {}
  }
  throw new Error("Unable to initialize any background renderer")
}
