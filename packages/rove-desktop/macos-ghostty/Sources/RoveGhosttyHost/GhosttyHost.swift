@preconcurrency import AppKit
import CoreFoundation
import Foundation
import GhosttyKit
import IOSurface
import QuartzCore

public typealias RoveGhosttyEventCallback = @convention(c) (UnsafePointer<CChar>, UnsafeMutableRawPointer?) -> Void
public typealias RoveGhosttyFrameCallback = @convention(c) (
    UnsafePointer<CChar>,
    UnsafeMutableRawPointer,
    UInt32,
    UInt32,
    UnsafeMutableRawPointer?
) -> Void

private final class CallbackBus: @unchecked Sendable {
    private let lock = NSLock()
    private var eventCb: RoveGhosttyEventCallback?
    private var eventCtx: UnsafeMutableRawPointer?
    private var frameCb: RoveGhosttyFrameCallback?
    private var frameCtx: UnsafeMutableRawPointer?

    func setEvent(_ cb: RoveGhosttyEventCallback?, _ ctx: UnsafeMutableRawPointer?) {
        lock.lock()
        eventCb = cb
        eventCtx = ctx
        lock.unlock()
    }

    func setFrame(_ cb: RoveGhosttyFrameCallback?, _ ctx: UnsafeMutableRawPointer?) {
        lock.lock()
        frameCb = cb
        frameCtx = ctx
        lock.unlock()
    }

    func emitEvent(_ payload: [String: Any]) {
        guard JSONSerialization.isValidJSONObject(payload),
              let data = try? JSONSerialization.data(withJSONObject: payload),
              let json = String(data: data, encoding: .utf8)
        else { return }
        lock.lock()
        let cb = eventCb
        let ctx = eventCtx
        lock.unlock()
        guard let cb else { return }
        json.withCString { cstr in
            cb(cstr, ctx)
        }
    }

    func emitFrame(id: String, ioSurface: IOSurfaceRef, width: UInt32, height: UInt32) {
        lock.lock()
        let cb = frameCb
        let ctx = frameCtx
        lock.unlock()
        guard let cb else { return }
        let retained = Unmanaged.passRetained(ioSurface).toOpaque()
        id.withCString { cstr in
            cb(cstr, retained, width, height, ctx)
        }
    }
}

private let bus = CallbackBus()

/// Headless NSView whose sole purpose is giving libghostty a macOS CALayer host.
/// Ghostty's Metal renderer swaps `self.layer` to its internal `IOSurfaceLayer`
/// and assigns each rendered `IOSurfaceRef` to `layer.contents`. Observing both
/// `layer` replacement and `layer.contents` delivers every presented frame
/// zero-copy to Electron's `sharedTexture` pipeline without overlaying an NSView.
@MainActor
final class CaptureHostView: NSView {
    var onIOSurface: (@Sendable (IOSurfaceRef, UInt32, UInt32) -> Void)?
    private var contentsObservation: NSKeyValueObservation?
    private var sublayersObservation: NSKeyValueObservation?
    private var childObservations: [NSKeyValueObservation] = []
    private var lastSurfacePtr: UnsafeMutableRawPointer?

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        wantsLayer = true
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override var layer: CALayer? {
        didSet {
            installLayerObservers()
        }
    }

    func installLayerObservers() {
        contentsObservation?.invalidate()
        sublayersObservation?.invalidate()
        for obs in childObservations { obs.invalidate() }
        childObservations.removeAll()
        guard let root = super.layer else { return }
        observeLayerContents(root, isRoot: true)
        sublayersObservation = root.observe(\.sublayers, options: [.initial, .new]) { [weak self] _, _ in
            DispatchQueue.main.async {
                MainActor.assumeIsolated {
                    guard let self, let currentRoot = self.layer else { return }
                    self.observeSublayers(of: currentRoot)
                }
            }
        }
    }

    private func observeSublayers(of root: CALayer) {
        for obs in childObservations { obs.invalidate() }
        childObservations.removeAll()
        for sub in root.sublayers ?? [] {
            observeLayerContents(sub, isRoot: false)
        }
    }

    private func observeLayerContents(_ target: CALayer, isRoot: Bool) {
        let onSurface = onIOSurface
        let obs = target.observe(\.contents, options: [.initial, .new]) { layer, _ in
            guard let raw = layer.contents else { return }
            let cfObj = raw as AnyObject
            guard CFGetTypeID(cfObj) == IOSurfaceGetTypeID() else { return }
            let surface = cfObj as! IOSurfaceRef
            let w = UInt32(IOSurfaceGetWidth(surface))
            let h = UInt32(IOSurfaceGetHeight(surface))
            guard w > 0, h > 0 else { return }
            onSurface?(surface, w, h)
        }
        if isRoot {
            contentsObservation = obs
        } else {
            childObservations.append(obs)
        }
    }

    private func handleLayerContents(_ raw: Any?) {
        guard let obj = raw else { return }
        let cfObj = obj as AnyObject
        guard CFGetTypeID(cfObj) == IOSurfaceGetTypeID() else { return }
        let surface = cfObj as! IOSurfaceRef
        let ptr = Unmanaged.passUnretained(surface).toOpaque()
        if let last = lastSurfacePtr, last == ptr { return }
        lastSurfacePtr = ptr
        let w = UInt32(IOSurfaceGetWidth(surface))
        let h = UInt32(IOSurfaceGetHeight(surface))
        guard w > 0, h > 0 else { return }
        onIOSurface?(surface, w, h)
    }

    func resetLastSurface() {
        lastSurfacePtr = nil
    }

    func teardown() {
        contentsObservation?.invalidate()
        contentsObservation = nil
        sublayersObservation?.invalidate()
        sublayersObservation = nil
        for obs in childObservations { obs.invalidate() }
        childObservations.removeAll()
        onIOSurface = nil
        lastSurfacePtr = nil
    }
}

final class SurfaceContext: @unchecked Sendable {
    let id: String
    init(id: String) {
        self.id = id
    }
}

@MainActor
final class HeadlessSurface {
    let id: String
    let view: CaptureHostView
    let ctx: SurfaceContext
    let ctxPtr: UnsafeMutableRawPointer
    var surface: ghostty_surface_t?
    var cols: UInt16 = 0
    var rows: UInt16 = 0
    var scale: Double = 2.0
    var selected = false
    var interactiveDrawPending = false

    init(id: String, cssWidth: Double, cssHeight: Double, scale: Double) {
        self.id = id
        self.scale = max(1.0, scale)
        self.view = CaptureHostView(frame: NSRect(x: 0, y: 0, width: max(1, cssWidth), height: max(1, cssHeight)))
        self.ctx = SurfaceContext(id: id)
        self.ctxPtr = Unmanaged.passRetained(ctx).toOpaque()
        self.view.onIOSurface = { [id] ioSurface, w, h in
            bus.emitFrame(id: id, ioSurface: ioSurface, width: w, height: h)
        }
    }

    func readViewportText() -> String {
        guard let s = surface else { return "" }
        let size = ghostty_surface_size(s)
        guard size.columns > 0, size.rows > 0 else { return "" }
        var lines: [String] = []
        lines.reserveCapacity(Int(size.rows))
        for row in 0 ..< UInt32(size.rows) {
            let sel = ghostty_selection_s(
                top_left: ghostty_point_s(tag: GHOSTTY_POINT_VIEWPORT, coord: GHOSTTY_POINT_COORD_EXACT, x: 0, y: row),
                bottom_right: ghostty_point_s(
                    tag: GHOSTTY_POINT_VIEWPORT,
                    coord: GHOSTTY_POINT_COORD_EXACT,
                    x: UInt32(size.columns) - 1,
                    y: row
                ),
                rectangle: false
            )
            var out = ghostty_text_s()
            guard ghostty_surface_read_text(s, sel, &out) else {
                lines.append("")
                continue
            }
            defer { ghostty_surface_free_text(s, &out) }
            if let ptr = out.text, out.text_len > 0 {
                let bytes = UnsafeBufferPointer(start: ptr, count: Int(out.text_len)).map { UInt8(bitPattern: $0) }
                lines.append(String(decoding: bytes, as: UTF8.self))
            } else {
                lines.append("")
            }
        }
        return lines.joined(separator: "\n")
    }

    func readSelectionText() -> String {
        guard let s = surface, ghostty_surface_has_selection(s) else { return "" }
        var out = ghostty_text_s()
        guard ghostty_surface_read_selection(s, &out) else { return "" }
        defer { ghostty_surface_free_text(s, &out) }
        guard let ptr = out.text, out.text_len > 0 else { return "" }
        let bytes = UnsafeBufferPointer(start: ptr, count: Int(out.text_len)).map { UInt8(bitPattern: $0) }
        return String(decoding: bytes, as: UTF8.self)
    }

    func destroy() {
        view.teardown()
        if let s = surface {
            ghostty_surface_free(s)
            surface = nil
        }
        Unmanaged<SurfaceContext>.fromOpaque(ctxPtr).release()
    }
}

private final class WakeupFlag: @unchecked Sendable {
    private let lock = NSLock()
    private var scheduled = false

    func trySchedule() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        if scheduled { return false }
        scheduled = true
        return true
    }

    func clear() {
        lock.lock()
        scheduled = false
        lock.unlock()
    }
}

private let wakeupFlag = WakeupFlag()

private func makeGhosttyConfig(
    fgHex: String?,
    bgHex: String?,
    fontFamily: String?,
    fontSize: Double,
    scrollbackRows: Int,
    paletteJson: String?
) -> ghostty_config_t? {
    guard let cfg = ghostty_config_new() else { return nil }
    var lines: [String] = []
    let clampedSize = max(8.0, min(48.0, fontSize > 0 ? fontSize : 15.0))
    lines.append("font-size = \(clampedSize)")
    if let fam = fontFamily, !fam.isEmpty {
        lines.append("font-family = \(fam)")
    }
    if let fg = fgHex, fg.count == 7, fg.first == "#" {
        lines.append("foreground = \(fg)")
    }
    if let bg = bgHex, bg.count == 7, bg.first == "#" {
        lines.append("background = \(bg)")
    }
    let isHex = { (hex: String?) -> Bool in hex?.count == 7 && hex?.first == "#" }
    // The palette slot carries either the 16 ANSI colors or an object with them and the cursor look.
    let parsed = paletteJson.flatMap { $0.data(using: .utf8) }.flatMap { try? JSONSerialization.jsonObject(with: $0) }
    let look = parsed as? [String: Any] ?? [:]
    for (idx, hex) in ((parsed as? [String]) ?? (look["palette"] as? [String]) ?? []).prefix(16).enumerated()
        where isHex(hex)
    {
        lines.append("palette = \(idx)=\(hex)")
    }
    if let cursor = look["cursor"] as? String, isHex(cursor) {
        lines.append("cursor-color = \(cursor)")
    }
    if let selection = look["selection"] as? String, isHex(selection) {
        lines.append("selection-background = \(selection)")
    }
    let cursorStyle = look["cursorStyle"] as? String ?? "bar"
    lines.append("cursor-style = \(["block", "bar", "underline"].contains(cursorStyle) ? cursorStyle : "bar")")
    lines.append("cursor-style-blink = \((look["cursorBlink"] as? Bool) ?? true)")
    let limitBytes = max(10_000_000, min(200_000_000, max(scrollbackRows, 1000) * 1024))
    lines.append("scrollback-limit = \(limitBytes)")
    lines.append("clipboard-read = deny")
    lines.append("clipboard-write = allow")
    lines.append("clipboard-paste-protection = false")
    lines.append("window-padding-x = 6")
    lines.append("window-padding-y = 4")
    lines.append("macos-option-as-alt = true")

    let tmpPath = NSTemporaryDirectory() + "rove-ghostty-\(ProcessInfo.processInfo.processIdentifier).conf"
    if let content = (lines.joined(separator: "\n") + "\n").data(using: .utf8) {
        try? content.write(to: URL(fileURLWithPath: tmpPath))
        tmpPath.withCString { cPath in
            ghostty_config_load_file(cfg, cPath)
        }
        try? FileManager.default.removeItem(atPath: tmpPath)
    }
    ghostty_config_finalize(cfg)
    return cfg
}

private let ghosttyWakeupCb: ghostty_runtime_wakeup_cb = { _ in
    guard wakeupFlag.trySchedule() else { return }
    DispatchQueue.main.async {
        wakeupFlag.clear()
        MainActor.assumeIsolated {
            GhosttyHost.shared.tick()
        }
    }
}

private let ghosttyReadClipboardCb: ghostty_runtime_read_clipboard_cb = { _, _, _, _, _, _ in
    GHOSTTY_CLIPBOARD_READ_UNSUPPORTED
}

private let ghosttyConfirmClipboardCb: ghostty_runtime_confirm_read_clipboard_cb = { _, _, _, _ in }

private let ghosttyWriteClipboardCb: ghostty_runtime_write_clipboard_cb = { userdata, _, contents, len, _ in
    guard len > 0 else { return }
    let first = contents.pointee
    guard first.len > 0 else { return }
    let bytes = UnsafeBufferPointer(start: first.data, count: first.len).map { UInt8(bitPattern: $0) }
    let text = String(decoding: bytes, as: UTF8.self)
    var id = ""
    if let userdata {
        id = Unmanaged<SurfaceContext>.fromOpaque(userdata).takeUnretainedValue().id
    }
    bus.emitEvent(["id": id, "action": "clipboardWrite", "text": text])
}

private let ghosttyCloseSurfaceCb: ghostty_runtime_close_surface_cb = { userdata, _ in
    guard let userdata else { return }
    let id = Unmanaged<SurfaceContext>.fromOpaque(userdata).takeUnretainedValue().id
    bus.emitEvent(["id": id, "action": "close"])
}

private let ghosttyActionCb: ghostty_runtime_action_cb = { _, target, action in
    var surfaceId = ""
    if target.tag == GHOSTTY_TARGET_SURFACE, let s = target.target.surface,
       let ud = ghostty_surface_userdata(s)
    {
        surfaceId = Unmanaged<SurfaceContext>.fromOpaque(ud).takeUnretainedValue().id
    }
    switch action.tag {
    case GHOSTTY_ACTION_SCROLLBAR:
        let sb = action.action.scrollbar
        bus.emitEvent([
            "id": surfaceId,
            "action": "scrollbar",
            "total": sb.total,
            "offset": sb.offset,
            "len": sb.len,
        ])
        return true
    case GHOSTTY_ACTION_SELECTION_CHANGED:
        // libghostty raises this while it holds the surface lock that has_selection takes: ask after it returns.
        let id = surfaceId
        DispatchQueue.main.async {
            MainActor.assumeIsolated {
                GhosttyHost.shared.reportSelection(id: id)
            }
        }
        return true
    case GHOSTTY_ACTION_MOUSE_SHAPE:
        let shape: String
        switch action.action.mouse_shape {
        case GHOSTTY_MOUSE_SHAPE_TEXT: shape = "text"
        case GHOSTTY_MOUSE_SHAPE_POINTER: shape = "pointer"
        case GHOSTTY_MOUSE_SHAPE_GRAB: shape = "grab"
        case GHOSTTY_MOUSE_SHAPE_GRABBING: shape = "grabbing"
        case GHOSTTY_MOUSE_SHAPE_EW_RESIZE: shape = "ew-resize"
        case GHOSTTY_MOUSE_SHAPE_NS_RESIZE: shape = "ns-resize"
        default: shape = "default"
        }
        bus.emitEvent(["id": surfaceId, "action": "cursor", "cursor": shape])
        return true
    case GHOSTTY_ACTION_OPEN_URL:
        let u = action.action.open_url
        if u.len > 0 {
            let bytes = UnsafeBufferPointer(start: u.url, count: Int(u.len)).map { UInt8(bitPattern: $0) }
            let url = String(decoding: bytes, as: UTF8.self)
            bus.emitEvent(["id": surfaceId, "action": "openUrl", "url": url])
        }
        return true
    case GHOSTTY_ACTION_RING_BELL:
        bus.emitEvent(["id": surfaceId, "action": "bell"])
        return true
    case GHOSTTY_ACTION_SET_TITLE:
        bus.emitEvent(["id": surfaceId, "action": "title", "title": String(cString: action.action.set_title.title)])
        return true
    default:
        return false
    }
}

private let ghosttyReceiveBufferCb: ghostty_surface_receive_buffer_cb = { userdata, ptr, len in
    guard let userdata, len > 0 else { return }
    let id = Unmanaged<SurfaceContext>.fromOpaque(userdata).takeUnretainedValue().id
    let data = Data(bytes: ptr, count: len)
    bus.emitEvent(["id": id, "action": "input", "dataBase64": data.base64EncodedString()])
}

private let ghosttyReceiveResizeCb: ghostty_surface_receive_resize_cb = { userdata, cols, rows, widthPx, heightPx in
    guard let userdata else { return }
    let id = Unmanaged<SurfaceContext>.fromOpaque(userdata).takeUnretainedValue().id
    bus.emitEvent([
        "id": id,
        "action": "size",
        "cols": Int(cols),
        "rows": Int(rows),
        "widthPx": Int(widthPx),
        "heightPx": Int(heightPx),
    ])
}

@MainActor
final class GhosttyHost {
    static let shared = GhosttyHost()
    private var initialized = false
    private var app: ghostty_app_t?
    private var surfaces: [String: HeadlessSurface] = [:]

    private func ensureApp(
        fgHex: String?,
        bgHex: String?,
        fontFamily: String?,
        fontSize: Double,
        scrollbackRows: Int,
        paletteJson: String?
    ) -> Bool {
        if !initialized {
            var emptyArg: UnsafeMutablePointer<CChar>? = nil
            let rc = ghostty_init(0, &emptyArg)
            if rc != GHOSTTY_SUCCESS { return false }
            initialized = true
        }
        if app != nil { return true }
        guard let cfg = makeGhosttyConfig(
            fgHex: fgHex,
            bgHex: bgHex,
            fontFamily: fontFamily,
            fontSize: fontSize,
            scrollbackRows: scrollbackRows,
            paletteJson: paletteJson
        ) else { return false }
        defer { ghostty_config_free(cfg) }
        var runtime = ghostty_runtime_config_s(
            userdata: nil,
            supports_selection_clipboard: false,
            wakeup_cb: ghosttyWakeupCb,
            action_cb: ghosttyActionCb,
            read_clipboard_cb: ghosttyReadClipboardCb,
            confirm_read_clipboard_cb: ghosttyConfirmClipboardCb,
            write_clipboard_cb: ghosttyWriteClipboardCb,
            close_surface_cb: ghosttyCloseSurfaceCb
        )
        guard let created = ghostty_app_new(&runtime, cfg) else { return false }
        app = created
        return true
    }

    func tick() {
        if let app {
            ghostty_app_tick(app)
        }
    }

    func create(
        id: String,
        cssWidth: Double,
        cssHeight: Double,
        scale: Double,
        dark: Bool,
        fgHex: String?,
        bgHex: String?,
        fontFamily: String?,
        fontSize: Double,
        scrollbackRows: Int,
        paletteJson: String?
    ) -> Bool {
        if let old = surfaces.removeValue(forKey: id) {
            old.destroy()
        }
        guard ensureApp(
            fgHex: fgHex,
            bgHex: bgHex,
            fontFamily: fontFamily,
            fontSize: fontSize,
            scrollbackRows: scrollbackRows,
            paletteJson: paletteJson
        ), let app else { return false }

        let entry = HeadlessSurface(id: id, cssWidth: cssWidth, cssHeight: cssHeight, scale: scale)
        var cfg = ghostty_surface_config_new()
        cfg.platform_tag = GHOSTTY_PLATFORM_MACOS
        cfg.platform = ghostty_platform_u(
            macos: ghostty_platform_macos_s(nsview: Unmanaged.passUnretained(entry.view).toOpaque())
        )
        cfg.userdata = entry.ctxPtr
        cfg.backend = GHOSTTY_SURFACE_IO_BACKEND_HOST_MANAGED
        cfg.receive_userdata = entry.ctxPtr
        cfg.receive_buffer = ghosttyReceiveBufferCb
        cfg.receive_resize = ghosttyReceiveResizeCb
        cfg.scale_factor = entry.scale
        cfg.font_size = Float(max(8.0, min(48.0, fontSize > 0 ? fontSize : 15.0)))
        cfg.wait_after_command = false
        cfg.context = GHOSTTY_SURFACE_CONTEXT_SPLIT

        guard let surf = ghostty_surface_new(app, &cfg) else {
            entry.destroy()
            return false
        }
        entry.surface = surf
        surfaces[id] = entry

        // Ensure layer KVO is hooked onto whatever IOSurfaceLayer Ghostty just attached
        entry.view.installLayerObservers()

        let wPx = UInt32(max(16, Int((cssWidth * entry.scale).rounded())))
        let hPx = UInt32(max(16, Int((cssHeight * entry.scale).rounded())))
        ghostty_surface_set_display_id(surf, CGMainDisplayID())
        ghostty_surface_set_color_scheme(surf, dark ? GHOSTTY_COLOR_SCHEME_DARK : GHOSTTY_COLOR_SCHEME_LIGHT)
        ghostty_surface_set_content_scale(surf, entry.scale, entry.scale)
        ghostty_surface_set_size(surf, wPx, hPx)
        ghostty_surface_set_occlusion(surf, true)
        ghostty_surface_set_focus(surf, true)
        ghostty_surface_draw(surf)
        ghostty_app_tick(app)

        let sz = ghostty_surface_size(surf)
        entry.cols = sz.columns
        entry.rows = sz.rows
        if sz.columns > 0, sz.rows > 0 {
            bus.emitEvent([
                "id": id,
                "action": "size",
                "cols": Int(sz.columns),
                "rows": Int(sz.rows),
                "widthPx": Int(sz.width_px),
                "heightPx": Int(sz.height_px),
            ])
        }
        return true
    }

    func resize(id: String, cssWidth: Double, cssHeight: Double, scale: Double) {
        guard let entry = surfaces[id], let surf = entry.surface else { return }
        let s = max(1.0, scale)
        entry.scale = s
        entry.view.frame = NSRect(x: 0, y: 0, width: max(1, cssWidth), height: max(1, cssHeight))
        entry.view.resetLastSurface()
        let wPx = UInt32(max(16, Int((cssWidth * s).rounded())))
        let hPx = UInt32(max(16, Int((cssHeight * s).rounded())))
        ghostty_surface_set_content_scale(surf, s, s)
        ghostty_surface_set_size(surf, wPx, hPx)
        ghostty_surface_refresh(surf)
        ghostty_surface_draw(surf)
        tick()
    }

    func setAppearance(
        id: String,
        dark: Bool,
        fgHex: String?,
        bgHex: String?,
        fontFamily: String?,
        fontSize: Double,
        scrollbackRows: Int,
        paletteJson: String?
    ) {
        guard let entry = surfaces[id], let surf = entry.surface else { return }
        if let cfg = makeGhosttyConfig(
            fgHex: fgHex,
            bgHex: bgHex,
            fontFamily: fontFamily,
            fontSize: fontSize,
            scrollbackRows: scrollbackRows,
            paletteJson: paletteJson
        ) {
            ghostty_surface_update_config(surf, cfg)
            ghostty_config_free(cfg)
        }
        ghostty_surface_set_color_scheme(surf, dark ? GHOSTTY_COLOR_SCHEME_DARK : GHOSTTY_COLOR_SCHEME_LIGHT)
        ghostty_surface_refresh(surf)
        ghostty_surface_draw(surf)
        tick()
    }

    func setFocus(id: String, focused: Bool) {
        guard let surf = surfaces[id]?.surface else { return }
        ghostty_surface_set_focus(surf, focused)
        ghostty_surface_draw(surf)
        tick()
    }

    func setVisible(id: String, visible: Bool) {
        guard let surf = surfaces[id]?.surface else { return }
        ghostty_surface_set_occlusion(surf, visible)
        if visible {
            ghostty_surface_refresh(surf)
            ghostty_surface_draw(surf)
            tick()
        }
    }

    func feed(id: String, bytes: UnsafePointer<UInt8>?, len: Int, isReplay: Bool) {
        guard let entry = surfaces[id], let surf = entry.surface else { return }
        if isReplay {
            var reset = Data([0x1b, 0x63])
            if let bytes, len > 0 {
                reset.append(bytes, count: len)
            }
            reset.withUnsafeBytes { raw in
                if let ptr = raw.baseAddress?.assumingMemoryBound(to: UInt8.self) {
                    ghostty_surface_write_buffer_replay(surf, ptr, UInt(reset.count))
                }
            }
        } else if let bytes, len > 0 {
            ghostty_surface_write_buffer(surf, bytes, UInt(len))
            // Interactive small writes (keystroke echo, prompt redraw): nudge Metal draw after 1ms
            // so headless surfaces do not wait for a cold CVDisplayLink wakeup tick.
            if len <= 4096, !entry.interactiveDrawPending {
                entry.interactiveDrawPending = true
                DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(1)) { [weak entry] in
                    MainActor.assumeIsolated {
                        guard let entry, let s = entry.surface else { return }
                        entry.interactiveDrawPending = false
                        ghostty_surface_draw(s)
                    }
                }
            }
        }
    }

    func sendKey(
        id: String,
        action: Int32,
        keycode: UInt32,
        mods: UInt32,
        consumedMods: UInt32,
        text: String?,
        unshiftedCodepoint: UInt32,
        composing: Bool
    ) -> Bool {
        guard let surf = surfaces[id]?.surface else { return false }
        let act: ghostty_input_action_e
        switch action {
        case 0: act = GHOSTTY_ACTION_RELEASE
        case 2: act = GHOSTTY_ACTION_REPEAT
        default: act = GHOSTTY_ACTION_PRESS
        }
        let result: Bool
        if let text, !text.isEmpty {
            result = text.withCString { cstr in
                let ev = ghostty_input_key_s(
                    action: act,
                    mods: ghostty_input_mods_e(rawValue: mods),
                    consumed_mods: ghostty_input_mods_e(rawValue: consumedMods),
                    keycode: keycode,
                    text: cstr,
                    unshifted_codepoint: unshiftedCodepoint,
                    composing: composing
                )
                return ghostty_surface_key(surf, ev)
            }
        } else {
            let ev = ghostty_input_key_s(
                action: act,
                mods: ghostty_input_mods_e(rawValue: mods),
                consumed_mods: ghostty_input_mods_e(rawValue: consumedMods),
                keycode: keycode,
                text: nil,
                unshifted_codepoint: unshiftedCodepoint,
                composing: composing
            )
            result = ghostty_surface_key(surf, ev)
        }
        return result
    }

    func sendText(id: String, text: String) {
        guard let surf = surfaces[id]?.surface, !text.isEmpty else { return }
        text.withCString { cstr in
            ghostty_surface_text(surf, cstr, UInt(text.utf8.count))
        }
    }

    func sendPreedit(id: String, text: String?) {
        guard let surf = surfaces[id]?.surface else { return }
        if let text, !text.isEmpty {
            text.withCString { cstr in
                ghostty_surface_preedit(surf, cstr, UInt(text.utf8.count))
            }
        } else {
            ghostty_surface_preedit(surf, nil, 0)
        }
    }

    func sendPaste(id: String, text: String) {
        guard let surf = surfaces[id]?.surface, !text.isEmpty else { return }
        text.withCString { cstr in
            ghostty_surface_paste_text(surf, cstr, UInt(text.utf8.count))
        }
    }

    func sendMousePos(id: String, x: Double, y: Double, mods: UInt32) {
        guard let surf = surfaces[id]?.surface else { return }
        ghostty_surface_mouse_pos(surf, x, y, ghostty_input_mods_e(rawValue: mods))
    }

    func sendMouseButton(id: String, pressed: Bool, button: Int32, mods: UInt32) -> Bool {
        guard let surf = surfaces[id]?.surface else { return false }
        let state: ghostty_input_mouse_state_e = pressed ? GHOSTTY_MOUSE_PRESS : GHOSTTY_MOUSE_RELEASE
        let btn = ghostty_input_mouse_button_e(rawValue: UInt32(max(0, button)))
        return ghostty_surface_mouse_button(surf, state, btn, ghostty_input_mods_e(rawValue: mods))
    }

    func sendMouseScroll(id: String, dx: Double, dy: Double, precision: Bool, momentum: Int32) {
        guard let surf = surfaces[id]?.surface else { return }
        let scrollMods: ghostty_input_scroll_mods_t = (precision ? 1 : 0) | ((momentum & 0x7) << 1)
        ghostty_surface_mouse_scroll(surf, dx, dy, scrollMods)
    }

    func performAction(id: String, action: String) -> Bool {
        guard let surf = surfaces[id]?.surface else { return false }
        return action.withCString { cstr in
            ghostty_surface_binding_action(surf, cstr, UInt(action.utf8.count))
        }
    }

    func reportSelection(id: String) {
        guard let surf = surfaces[id]?.surface else { return }
        bus.emitEvent(["id": id, "action": "selection", "selected": ghostty_surface_has_selection(surf)])
    }

    func getSelection(id: String) -> String {
        surfaces[id]?.readSelectionText() ?? ""
    }

    func hasSelection(id: String) -> Bool {
        guard let surf = surfaces[id]?.surface else { return false }
        return ghostty_surface_has_selection(surf)
    }

    func getImePoint(id: String) -> String {
        guard let surf = surfaces[id]?.surface else { return "{\"x\":0,\"y\":0,\"width\":0,\"height\":0}" }
        var x: Double = 0
        var y: Double = 0
        var w: Double = 0
        var h: Double = 0
        ghostty_surface_ime_point(surf, &x, &y, &w, &h)
        return "{\"x\":\(x),\"y\":\(y),\"width\":\(w),\"height\":\(h)}"
    }

    func readViewport(id: String) -> String {
        surfaces[id]?.readViewportText() ?? ""
    }

    func destroy(id: String) {
        if let entry = surfaces.removeValue(forKey: id) {
            entry.destroy()
        }
    }
}

private func onMainSync<T: Sendable>(_ work: @MainActor () -> T) -> T {
    if Thread.isMainThread {
        return MainActor.assumeIsolated(work)
    }
    return DispatchQueue.main.sync {
        MainActor.assumeIsolated(work)
    }
}

@_cdecl("rove_ghostty_set_event_callback")
public func rove_ghostty_set_event_callback(_ cb: RoveGhosttyEventCallback?, _ ctx: UnsafeMutableRawPointer?) {
    bus.setEvent(cb, ctx)
}

@_cdecl("rove_ghostty_set_frame_callback")
public func rove_ghostty_set_frame_callback(_ cb: RoveGhosttyFrameCallback?, _ ctx: UnsafeMutableRawPointer?) {
    bus.setFrame(cb, ctx)
}

@_cdecl("rove_ghostty_release_iosurface")
public func rove_ghostty_release_iosurface(_ ptr: UnsafeMutableRawPointer?) {
    guard let ptr else { return }
    Unmanaged<AnyObject>.fromOpaque(ptr).release()
}

@_cdecl("rove_ghostty_create")
public func rove_ghostty_create(
    _ idPtr: UnsafePointer<CChar>,
    _ cssWidth: Double,
    _ cssHeight: Double,
    _ scale: Double,
    _ dark: Bool,
    _ fgPtr: UnsafePointer<CChar>?,
    _ bgPtr: UnsafePointer<CChar>?,
    _ fontFamilyPtr: UnsafePointer<CChar>?,
    _ fontSize: Double,
    _ scrollbackRows: Int32,
    _ palettePtr: UnsafePointer<CChar>?
) -> Bool {
    let id = String(cString: idPtr)
    let fg = fgPtr.map { String(cString: $0) }
    let bg = bgPtr.map { String(cString: $0) }
    let fontFamily = fontFamilyPtr.map { String(cString: $0) }
    let palette = palettePtr.map { String(cString: $0) }
    return onMainSync {
        GhosttyHost.shared.create(
            id: id,
            cssWidth: cssWidth,
            cssHeight: cssHeight,
            scale: scale,
            dark: dark,
            fgHex: fg,
            bgHex: bg,
            fontFamily: fontFamily,
            fontSize: fontSize,
            scrollbackRows: Int(scrollbackRows),
            paletteJson: palette
        )
    }
}

@_cdecl("rove_ghostty_resize")
public func rove_ghostty_resize(
    _ idPtr: UnsafePointer<CChar>,
    _ cssWidth: Double,
    _ cssHeight: Double,
    _ scale: Double
) {
    let id = String(cString: idPtr)
    onMainSync {
        GhosttyHost.shared.resize(id: id, cssWidth: cssWidth, cssHeight: cssHeight, scale: scale)
    }
}

@_cdecl("rove_ghostty_set_appearance")
public func rove_ghostty_set_appearance(
    _ idPtr: UnsafePointer<CChar>,
    _ dark: Bool,
    _ fgPtr: UnsafePointer<CChar>?,
    _ bgPtr: UnsafePointer<CChar>?,
    _ fontFamilyPtr: UnsafePointer<CChar>?,
    _ fontSize: Double,
    _ scrollbackRows: Int32,
    _ palettePtr: UnsafePointer<CChar>?
) {
    let id = String(cString: idPtr)
    let fg = fgPtr.map { String(cString: $0) }
    let bg = bgPtr.map { String(cString: $0) }
    let fontFamily = fontFamilyPtr.map { String(cString: $0) }
    let palette = palettePtr.map { String(cString: $0) }
    onMainSync {
        GhosttyHost.shared.setAppearance(
            id: id,
            dark: dark,
            fgHex: fg,
            bgHex: bg,
            fontFamily: fontFamily,
            fontSize: fontSize,
            scrollbackRows: Int(scrollbackRows),
            paletteJson: palette
        )
    }
}

@_cdecl("rove_ghostty_set_focus")
public func rove_ghostty_set_focus(_ idPtr: UnsafePointer<CChar>, _ focused: Bool) {
    let id = String(cString: idPtr)
    onMainSync {
        GhosttyHost.shared.setFocus(id: id, focused: focused)
    }
}

@_cdecl("rove_ghostty_set_visible")
public func rove_ghostty_set_visible(_ idPtr: UnsafePointer<CChar>, _ visible: Bool) {
    let id = String(cString: idPtr)
    onMainSync {
        GhosttyHost.shared.setVisible(id: id, visible: visible)
    }
}

@_cdecl("rove_ghostty_feed")
public func rove_ghostty_feed(
    _ idPtr: UnsafePointer<CChar>,
    _ bytesPtr: UnsafePointer<UInt8>?,
    _ len: Int32,
    _ isReplay: Bool
) {
    let id = String(cString: idPtr)
    nonisolated(unsafe) let ptr = bytesPtr
    let count = Int(max(0, len))
    onMainSync {
        GhosttyHost.shared.feed(id: id, bytes: ptr, len: count, isReplay: isReplay)
    }
}

@_cdecl("rove_ghostty_send_key")
public func rove_ghostty_send_key(
    _ idPtr: UnsafePointer<CChar>,
    _ action: Int32,
    _ keycode: UInt32,
    _ mods: UInt32,
    _ consumedMods: UInt32,
    _ textPtr: UnsafePointer<CChar>?,
    _ unshiftedCodepoint: UInt32,
    _ composing: Bool
) -> Bool {
    let id = String(cString: idPtr)
    let text = textPtr.map { String(cString: $0) }
    return onMainSync {
        GhosttyHost.shared.sendKey(
            id: id,
            action: action,
            keycode: keycode,
            mods: mods,
            consumedMods: consumedMods,
            text: text,
            unshiftedCodepoint: unshiftedCodepoint,
            composing: composing
        )
    }
}

@_cdecl("rove_ghostty_send_text")
public func rove_ghostty_send_text(_ idPtr: UnsafePointer<CChar>, _ textPtr: UnsafePointer<CChar>) {
    let id = String(cString: idPtr)
    let text = String(cString: textPtr)
    onMainSync {
        GhosttyHost.shared.sendText(id: id, text: text)
    }
}

@_cdecl("rove_ghostty_send_preedit")
public func rove_ghostty_send_preedit(_ idPtr: UnsafePointer<CChar>, _ textPtr: UnsafePointer<CChar>?) {
    let id = String(cString: idPtr)
    let text = textPtr.map { String(cString: $0) }
    onMainSync {
        GhosttyHost.shared.sendPreedit(id: id, text: text)
    }
}

@_cdecl("rove_ghostty_send_paste")
public func rove_ghostty_send_paste(_ idPtr: UnsafePointer<CChar>, _ textPtr: UnsafePointer<CChar>) {
    let id = String(cString: idPtr)
    let text = String(cString: textPtr)
    onMainSync {
        GhosttyHost.shared.sendPaste(id: id, text: text)
    }
}

@_cdecl("rove_ghostty_mouse_pos")
public func rove_ghostty_mouse_pos(_ idPtr: UnsafePointer<CChar>, _ x: Double, _ y: Double, _ mods: UInt32) {
    let id = String(cString: idPtr)
    onMainSync {
        GhosttyHost.shared.sendMousePos(id: id, x: x, y: y, mods: mods)
    }
}

@_cdecl("rove_ghostty_mouse_button")
public func rove_ghostty_mouse_button(
    _ idPtr: UnsafePointer<CChar>,
    _ pressed: Bool,
    _ button: Int32,
    _ mods: UInt32
) -> Bool {
    let id = String(cString: idPtr)
    return onMainSync {
        GhosttyHost.shared.sendMouseButton(id: id, pressed: pressed, button: button, mods: mods)
    }
}

@_cdecl("rove_ghostty_mouse_scroll")
public func rove_ghostty_mouse_scroll(
    _ idPtr: UnsafePointer<CChar>,
    _ dx: Double,
    _ dy: Double,
    _ precision: Bool,
    _ momentum: Int32
) {
    let id = String(cString: idPtr)
    onMainSync {
        GhosttyHost.shared.sendMouseScroll(id: id, dx: dx, dy: dy, precision: precision, momentum: momentum)
    }
}

@_cdecl("rove_ghostty_action")
public func rove_ghostty_action(_ idPtr: UnsafePointer<CChar>, _ actionPtr: UnsafePointer<CChar>) -> Bool {
    let id = String(cString: idPtr)
    let action = String(cString: actionPtr)
    return onMainSync {
        GhosttyHost.shared.performAction(id: id, action: action)
    }
}

@_cdecl("rove_ghostty_has_selection")
public func rove_ghostty_has_selection(_ idPtr: UnsafePointer<CChar>) -> Bool {
    let id = String(cString: idPtr)
    return onMainSync {
        GhosttyHost.shared.hasSelection(id: id)
    }
}

@_cdecl("rove_ghostty_get_selection")
public func rove_ghostty_get_selection(_ idPtr: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar>? {
    let id = String(cString: idPtr)
    let text = onMainSync {
        GhosttyHost.shared.getSelection(id: id)
    }
    return strdup(text)
}

@_cdecl("rove_ghostty_get_ime_point")
public func rove_ghostty_get_ime_point(_ idPtr: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar>? {
    let id = String(cString: idPtr)
    let json = onMainSync {
        GhosttyHost.shared.getImePoint(id: id)
    }
    return strdup(json)
}

@_cdecl("rove_ghostty_read_viewport")
public func rove_ghostty_read_viewport(_ idPtr: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar>? {
    let id = String(cString: idPtr)
    let text = onMainSync {
        GhosttyHost.shared.readViewport(id: id)
    }
    return strdup(text)
}

@_cdecl("rove_ghostty_free_string")
public func rove_ghostty_free_string(_ ptr: UnsafeMutablePointer<CChar>?) {
    free(ptr)
}

@_cdecl("rove_ghostty_destroy")
public func rove_ghostty_destroy(_ idPtr: UnsafePointer<CChar>) {
    let id = String(cString: idPtr)
    onMainSync {
        GhosttyHost.shared.destroy(id: id)
    }
}
