import type { RenderColor } from "@gespenst/core/headless"
import type { RendererBackend } from "./protocol.ts"
import { type BackgroundPainter, type BgRect, alpha, buildVertices, colorCss } from "./renderer-bg.ts"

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
  readonly lost: Promise<unknown>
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

function asError(err: unknown, message: string): Error {
  return err instanceof Error ? err : new Error(message)
}

async function requestGpuDevice(): Promise<GpuDeviceLike> {
  const gpu = (globalThis.navigator as unknown as { readonly gpu?: GpuLike } | undefined)?.gpu
  if (!gpu) throw new Error("WebGPU unavailable")
  const adapter = await gpu.requestAdapter({ powerPreference: "high-performance" })
  if (!adapter) throw new Error("No WebGPU adapter")
  return adapter.requestDevice()
}

function createGpuPipeline(device: GpuDeviceLike, format: string): unknown {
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
  return device.createRenderPipeline({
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
}

class WebGpuPainter implements BackgroundPainter {
  readonly backend = "webgpu" as const
  private buffer: GpuBufferLike | null = null
  private capacity = 0
  private failureHandler: ((err: Error) => void) | null = null
  private lost = false
  private disposed = false

  private constructor(
    private readonly canvas: OffscreenCanvas,
    private device: GpuDeviceLike,
    private readonly ctx: GpuCanvasContextLike,
    private pipeline: unknown,
    private readonly format: string,
  ) {
    this.watchDevice(device)
  }

  static async create(canvas: OffscreenCanvas): Promise<WebGpuPainter> {
    const device = await requestGpuDevice()
    try {
      const ctx = canvas.getContext("webgpu" as unknown as "2d") as unknown as GpuCanvasContextLike | null
      if (!ctx) throw new Error("No WebGPU context")
      const format = (globalThis.navigator as unknown as { readonly gpu: GpuLike }).gpu.getPreferredCanvasFormat()
      ctx.configure({ device, format, alphaMode: "opaque" })
      return new WebGpuPainter(canvas, device, ctx, createGpuPipeline(device, format), format)
    } catch (err) {
      device.destroy()
      throw err
    }
  }

  resize(width: number, height: number): void {
    this.canvas.width = width
    this.canvas.height = height
    if (!this.lost) this.ctx.configure({ device: this.device, format: this.format, alphaMode: "opaque" })
  }

  clear(bg: RenderColor): void {
    this.render(bg, [], Math.max(1, this.canvas.width), Math.max(1, this.canvas.height))
  }

  render(bg: RenderColor, rects: readonly BgRect[], width: number, height: number): void {
    if (this.lost) return
    const data = buildVertices(rects, width, height)
    try {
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
    } catch (err) {
      this.fail(asError(err, "WebGPU rendering failed"))
    }
  }

  onFailure(handler: (err: Error) => void): void {
    this.failureHandler = handler
  }

  async recover(): Promise<void> {
    if (this.disposed) throw new Error("WebGPU painter is disposed")
    const device = await requestGpuDevice()
    if (this.disposed) {
      device.destroy()
      throw new Error("WebGPU painter was disposed during recovery")
    }
    try {
      const pipeline = createGpuPipeline(device, this.format)
      this.ctx.configure({ device, format: this.format, alphaMode: "opaque" })
      this.buffer?.destroy()
      this.device.destroy()
      this.buffer = null
      this.capacity = 0
      this.device = device
      this.pipeline = pipeline
      this.lost = false
      this.watchDevice(device)
    } catch (err) {
      device.destroy()
      throw err
    }
  }

  dispose(): void {
    this.disposed = true
    this.failureHandler = null
    this.buffer?.destroy()
    this.device.destroy()
    this.canvas.width = 1
    this.canvas.height = 1
  }

  private fail(err: Error): void {
    if (this.disposed || this.lost) return
    this.lost = true
    this.failureHandler?.(err)
  }

  private watchDevice(device: GpuDeviceLike): void {
    void device.lost.then(() => {
      if (this.device === device) this.fail(new Error("The WebGPU device was lost"))
    })
  }
}

const WEBGL_RESTORE_MS = 1000

class WebGl2Painter implements BackgroundPainter {
  readonly backend = "webgl2" as const
  private program: WebGLProgram | null = null
  private buffer: WebGLBuffer | null = null
  private failureHandler: ((err: Error) => void) | null = null
  private lost = false
  private disposed = false
  private recovery: { resolve(): void; reject(err: Error): void; timer: ReturnType<typeof setTimeout> } | null = null
  private recovering: Promise<void> | null = null

  private readonly contextLost = (e: Event) => {
    e.preventDefault()
    this.fail(new Error("The WebGL2 context was lost"))
  }

  private readonly contextRestored = () => {
    if (this.disposed) return
    try {
      this.initialize()
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height)
      this.lost = false
      this.settle()
    } catch (err) {
      this.settle(asError(err, "WebGL2 restoration failed"))
    }
  }

  constructor(
    private readonly canvas: OffscreenCanvas,
    private readonly gl: WebGL2RenderingContext,
  ) {
    this.initialize()
    canvas.addEventListener("webglcontextlost", this.contextLost)
    canvas.addEventListener("webglcontextrestored", this.contextRestored)
  }

  private initialize(): void {
    const gl = this.gl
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
    if (this.lost || !this.program || !this.buffer) return
    const data = buildVertices(rects, width, height)
    try {
      gl.clearColor(bg.r / 255, bg.g / 255, bg.b / 255, alpha(bg))
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.useProgram(this.program)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW)
      gl.drawArrays(gl.TRIANGLES, 0, data.length / 6)
    } catch (err) {
      this.fail(asError(err, "WebGL2 rendering failed"))
    }
  }

  onFailure(handler: (err: Error) => void): void {
    this.failureHandler = handler
  }

  recover(): Promise<void> {
    if (!this.lost) return Promise.resolve()
    if (this.disposed) return Promise.reject(new Error("WebGL2 painter is disposed"))
    if (this.recovering) return this.recovering
    this.recovering = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => this.settle(new Error("WebGL2 context restoration timed out")), WEBGL_RESTORE_MS)
      this.recovery = { resolve, reject, timer }
    })
    return this.recovering
  }

  dispose(): void {
    this.disposed = true
    this.failureHandler = null
    this.settle(new Error("WebGL2 painter was disposed during recovery"))
    this.canvas.removeEventListener("webglcontextlost", this.contextLost)
    this.canvas.removeEventListener("webglcontextrestored", this.contextRestored)
    if (this.buffer) this.gl.deleteBuffer(this.buffer)
    if (this.program) this.gl.deleteProgram(this.program)
    this.buffer = null
    this.program = null
    this.canvas.width = 1
    this.canvas.height = 1
  }

  private fail(err: Error): void {
    if (this.disposed || this.lost) return
    this.lost = true
    this.failureHandler?.(err)
  }

  private settle(err?: Error): void {
    const pending = this.recovery
    if (!pending) return
    this.recovery = null
    this.recovering = null
    clearTimeout(pending.timer)
    if (err) pending.reject(err)
    else pending.resolve()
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

  onFailure(): void {}

  recover(): Promise<void> {
    return Promise.reject(new Error("Canvas 2D has no fallback"))
  }

  dispose(): void {
    this.canvas.width = 1
    this.canvas.height = 1
  }
}

const BACKGROUND_ORDER: readonly RendererBackend[] = ["webgpu", "webgl2", "canvas2d"]

async function createPainterAt(surface: OffscreenCanvas, backend: RendererBackend): Promise<BackgroundPainter> {
  if (backend === "webgpu") return WebGpuPainter.create(surface)
  if (backend === "canvas2d") return new Canvas2DPainter(surface)
  const gl = surface.getContext("webgl2", {
    alpha: false,
    premultipliedAlpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    desynchronized: true,
    preserveDrawingBuffer: false,
  })
  if (!gl) throw new Error("No WebGL2 context")
  return new WebGl2Painter(surface, gl)
}

function firstBackground(ua = globalThis.navigator?.userAgent ?? ""): number {
  const webkitGpuGoesBlackSilently = /AppleWebKit\//.test(ua) && !/Chrome\/|Chromium\//.test(ua)
  return webkitGpuGoesBlackSilently ? BACKGROUND_ORDER.indexOf("canvas2d") : 0
}

export async function createBackgroundPainter(
  surfaces: readonly OffscreenCanvas[],
  from = firstBackground(),
): Promise<{ readonly painter: BackgroundPainter; readonly order: number; readonly surfaceIndex: number }> {
  for (let i = from; i < BACKGROUND_ORDER.length; i++) {
    const backend = BACKGROUND_ORDER[i]
    const surfaceIndex = Math.min(i, surfaces.length - 1)
    const surface = surfaces[surfaceIndex]
    if (!backend || !surface) continue
    try {
      return { painter: await createPainterAt(surface, backend), order: i, surfaceIndex }
    } catch {}
  }
  throw new Error("Unable to initialize any background renderer")
}
